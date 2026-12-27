import http, { type IncomingMessage, type ServerResponse } from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import { type Change, day } from '../shared/model.js'
import { today } from '../shared/dates.js'
import { qualityFacts } from '../shared/quality.js'
import { requestQwen } from './qwen.js'
import { validate, changeDb } from './store.js'
import { type DataStore, type Database } from './database.js'
import { digest } from './credentials.js'
import { requestLimits } from './limits.js'
import { previewSheet } from './sheet-process.js'
import { readSheet, applySheet } from './sheet.js'
import { bridgeReady, requestResults } from './bridge.js'
import { mapCabinet, mergeCabinet } from '../shared/labs.js'
import { mailService, relayClient } from './mail.js'
import { createAuth } from './auth.js'
import { loginSession } from './login-session.js'

type Config = { port: number; bridge?: string; origin?: string; mailSocket?: string } & (
  { db: Database; fixture?: never } | { fixture: DataStore; db?: never }
)
export function createApplication({ port, origin, bridge, db, fixture, mailSocket }: Config) {
  const root = path.resolve('dist')
  const remote = !!origin
  const mail = db && mailSocket ? mailService(db, relayClient(mailSocket)) : undefined
  const auth = db ? createAuth(origin ?? 'http://127.0.0.1:' + port, db, mail) : null
  const reserve = requestLimits()
  const cabinetDir = bridge
  const hosts = new Set([`localhost:${port}`, `127.0.0.1:${port}`])
  const types: Record<string, string> = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.mjs': 'application/javascript; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.woff2': 'font/woff2',
    '.txt': 'text/plain; charset=utf-8',
    '.png': 'image/png',
  }
  // Only these exact icon paths are public. Fonts, scripts and account data still need a session.
  const icons = new Map([
    ['/icon.svg', 'image/svg+xml'],
    ['/favicon.ico', 'image/x-icon'],
    ['/apple-touch-icon.png', 'image/png'],
  ])
  function serveIcon(pathname: string, res: ServerResponse) {
    const mime = icons.get(pathname)
    if (!mime) return false
    send(res, 200, fs.readFileSync(path.join(root, pathname)), mime)
    return true
  }
  function send(
    res: ServerResponse,
    status: number,
    value: unknown,
    mime = 'application/json; charset=utf-8',
  ) {
    const binary = Buffer.isBuffer(value) ? value : Buffer.from(JSON.stringify(value))
    res.writeHead(status, {
      'Content-Type': mime,
      'Content-Length': binary.length,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'X-Frame-Options': 'DENY',
      'Content-Security-Policy':
        "default-src 'self'; frame-ancestors 'none'; script-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' blob: data:; worker-src 'self' blob:; connect-src 'self'" +
        (origin ? ' ' + origin.replace('https://', 'wss://') : ''),
    })
    res.end(binary)
  }
  const fail = (msg: string, status = 400) => Object.assign(Error(msg), { status })
  async function read(req: IncomingMessage, max: number) {
    if (Number(req.headers['content-length'] ?? 0) > max) throw fail('Файл слишком большой', 413)
    const chunks: Buffer[] = []
    let size = 0
    for await (const chunk of req) {
      size += chunk.length
      if (size > max) throw fail('Файл слишком большой', 413)
      chunks.push(chunk)
    }
    return Buffer.concat(chunks)
  }
  async function json(req: IncomingMessage, max = 40 * 1024 * 1024) {
    if (req.headers['content-type']?.split(';')[0] !== 'application/json')
      throw fail('Нужны данные JSON', 415)
    const input = await read(req, max)
    try {
      return JSON.parse(input.toString('utf8'))
    } catch {
      throw fail('Неверный формат файла или запроса')
    }
  }
  type Job = {
    running: boolean
    message: string
    error: string
    result: null | ReturnType<typeof mergeCabinet>
  }
  const job: Job = { running: false, message: '', error: '', result: null }
  let control: AbortController | undefined
  async function sync(store: DataStore) {
    if (job.running || !cabinetDir) return
    control = new AbortController()
    Object.assign(job, { running: true, message: 'Открываю кабинет', error: '', result: null })
    try {
      const report = (msg: string) => {
        job.message = msg
      }
      const rows = mapCabinet(await requestResults(cabinetDir, report, control.signal))
      if (control.signal.aborted) throw Error('Загрузка отменена')
      await store.commit(
        null,
        (d) => {
          job.result = mergeCabinet(d, rows)
        },
        'sync',
      )
      job.message = 'Результаты обновлены'
    } catch (e) {
      job.error = control.signal.aborted
        ? 'Загрузка отменена'
        : e instanceof Error && !('code' in e) && e.name !== 'ZodError'
          ? e.message
          : 'Сбой при обработке результатов. Проверьте подключение или загрузите бланк.'
      job.result = null
      job.message = ''
    } finally {
      control = undefined
      job.running = false
    }
  }

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const host = req.headers.host ?? ''
    if (!remote && hosts.has(host) && req.method === 'GET' && req.url === '/health') {
      if (db) await db.ready()
      return send(res, 200, { app: 'medication-tracker' })
    }
    if (auth) {
      if (!(await auth(req, res, serveIcon))) return
    } else if (!hosts.has(host)) throw fail('Доступ только с этого компьютера', 403)
    const expectedOrigin = origin ?? `http://${host}`
    const url = new URL(req.url ?? '/', expectedOrigin)
    if (!auth && (req.method === 'GET' || req.method === 'HEAD') && serveIcon(url.pathname, res)) return
    const p = decodeURIComponent(url.pathname)
    const user = auth?.user(req)
    if (auth && !user) throw fail('Войдите в журнал.', 401)
    const owner = user?.owner ?? !!fixture
    if (p.startsWith('/api/')) {
      if (
        req.headers['x-medlog'] !== 'local' ||
        (req.headers.origin && req.headers.origin !== expectedOrigin) ||
        (req.headers['sec-fetch-site'] && !['same-origin', 'none'].includes(req.headers['sec-fetch-site']))
      )
        throw fail('Доступ закрыт', 403)
      if (user && req.headers['x-journal-context'] !== user.context)
        throw fail('Сеанс изменился. Откройте журнал заново.', 401)
      const release = user ? reserve(user.id, p, req.method === 'POST') : undefined
      try {
        const store = fixture ?? db!.forUser(user!)
        if (req.method === 'GET' && p === '/api/account' && user)
          return send(res, 200, {
            login: user.login,
            owner: user.owner,
            recovery: user.recovery,
            mailEnabled: !!mail,
            verifiedEmail: mail ? await db!.verifiedEmail(user.digest) : null,
          })
        if (req.method === 'GET' && p === '/api/data') return send(res, 200, await store.read())
        if (p === '/api/profile' || p === '/api/overview') {
          const kind = p === '/api/profile' ? 'profile' : 'overview'
          if (req.method === 'GET') return send(res, 200, await store.preference(kind))
          if (req.method !== 'POST') throw fail('Метод не поддерживается', 405)
          const revision = req.headers['x-revision']
          if (typeof revision !== 'string' || !/^\d+$/.test(revision))
            throw fail('Не указана версия настроек', 409)
          const input = await json(req, p === '/api/profile' ? 8192 : 1024 * 1024)
          return send(res, 200, await store.savePreference(kind, Number(revision), input))
        }
        if (req.method === 'GET' && p === '/api/sync') {
          const status = await store.status()
          return send(res, 200, {
            ...(owner ? job : { running: false, message: '', error: '', result: null }),
            ...status,
            docker: !!bridge && !remote,
            ready: owner && !!cabinetDir && bridgeReady(cabinetDir),
          })
        }
        if (
          !owner &&
          (p === '/api/sync' || p === '/api/cancel' || p === '/api/insights' || p.startsWith('/api/invitro/'))
        )
          throw fail('Это подключение недоступно для вашего аккаунта.', 403)
        if (req.method !== 'POST') throw fail('Метод не поддерживается', 405)
        if (remote && p === '/api/insights') throw fail('Эта функция доступна в локальном приложении.', 403)
        if (p === '/api/sync' && (!cabinetDir || (remote && !bridgeReady(cabinetDir))))
          throw fail('Браузер ИНВИТРО пока не готов. Повторите через минуту.', 503)
        if (p === '/api/sync' && viewer?.busy()) throw fail('Сначала завершите вход в ИНВИТРО.', 409)
        if (viewer && /^\/api\/invitro\/(open|status|close)$/.test(p))
          return send(res, 200, viewer.handle(req, p.split('/').at(-1)!, job.running))
        const rev = Number(req.headers['x-revision'])
        if (p === '/api/sync') {
          void sync(store)
          return send(res, 202, job)
        }
        if (p === '/api/cancel') {
          control?.abort()
          return send(res, 200, { ok: true })
        }
        if (!Number.isSafeInteger(rev) || rev < 0 || !/^\d+$/.test(String(req.headers['x-revision'])))
          throw fail('Данные уже изменились. Обновите страницу перед сохранением.', 409)
        if (p === '/api/insights') {
          const current = await store.read()
          if (rev !== current.rev) throw fail('Данные уже изменились. Обновите страницу.', 409)
          const input = z
            .strictObject({ day, imported: z.boolean(), morning: z.boolean() })
            .safeParse(await json(req))
          if (!input.success) throw fail('Выберите дату и параметры сравнения.')
          const facts = qualityFacts(current, input.data.day, today(), input.data)
          const focus = await requestQwen(bridge, facts)
          if (rev !== (await store.status()).rev)
            throw fail('Данные изменились во время анализа. Повторите разбор.', 409)
          return send(res, 200, { focus, facts })
        }
        if (p === '/api/change') {
          const command = (await json(req, (owner ? 40 : 3) * 1024 * 1024)) as Change
          return send(res, 200, await store.commit(rev, (d) => changeDb(d, command)))
        }
        if (p === '/api/restore') {
          if (owner && job.running) throw fail('Дождитесь загрузки анализов или отмените её')
          const imported = validate(await json(req, (owner ? 40 : 10) * 1024 * 1024))
          return send(res, 200, await store.commit(rev, (d) => Object.assign(d, imported), 'restore'))
        }
        if (p === '/api/sheet') {
          const buf = await read(req, 8 * 1024 * 1024)
          const current = await store.read()
          if (current.rev !== rev) throw fail('Данные уже изменились. Обновите страницу.', 409)
          const changes = await (fixture ? readSheet : previewSheet)(buf, current)
          if (url.searchParams.get('save') === 'yes') {
            return send(res, 200, await store.commit(rev, (d) => applySheet(d, changes), 'sheet'))
          }
          return send(res, 200, {
            drugs: changes.drugs.map((d) => d.name),
            entries: changes.entries.length,
            visits: changes.visits.length,
            skipped: changes.skipped,
            conflicts: changes.conflicts.slice(0, 100),
            unrecognized: changes.unrecognized.slice(0, 100),
            dates: changes.dates,
            samples: changes.entries.slice(-8).map((e) => ({
              date: e.date,
              name: [...changes.drugs, ...current.drugs].find((d) => d.id === e.drugId)?.name,
              source: e.source,
            })),
          })
        }
        throw fail('Не найдено', 404)
      } finally {
        release?.()
      }
    }
    if (req.method !== 'GET') throw fail('Метод не поддерживается', 405)
    const f = path.resolve(root, p === '/' ? 'index.html' : '.' + p)
    const mime = types[path.extname(f)]
    if (!f.startsWith(root + path.sep) || !mime || !fs.existsSync(f) || !fs.statSync(f).isFile())
      throw fail('Файл не найден', 404)
    if (user && f === path.join(root, 'index.html')) {
      const meta =
        (remote ? '<meta name="medlog-remote" content="1">' : '') +
        '<meta name="journal-context" content="' +
        user.context +
        '">' +
        '<meta name="journal-role" content="' +
        (owner ? 'owner' : 'member') +
        '">' +
        '<meta name="journal-scope" content="' +
        digest(user.id).slice(0, 20) +
        '">'
      const html = fs
        .readFileSync(f, 'utf8')
        .replace('<head>', '<head>' + meta)
        .replace('content="no-referrer"', 'content="same-origin"')
      return send(res, 200, Buffer.from(html), mime)
    }
    send(res, 200, fs.readFileSync(f), mime)
  }

  const app = http.createServer((req, res) => {
    handle(req, res).catch((e) => {
      const unexpected = e?.code || e instanceof TypeError || e instanceof URIError
      const code = unexpected ? 500 : Number(e.status || 400)
      if (!res.headersSent)
        send(res, code, {
          error: unexpected
            ? 'Не удалось обработать запрос. Попробуйте ещё раз.'
            : (e.message ?? 'Проверьте данные'),
        })
    })
  })
  app.requestTimeout = 30000
  app.headersTimeout = 15000
  const viewer = remote && auth && cabinetDir ? loginSession(app, cabinetDir, auth.activeSession) : null
  return {
    app,
    stop: () => {
      control?.abort()
      viewer?.stop()
      app.close()
      app.closeIdleConnections()
    },
  }
}
