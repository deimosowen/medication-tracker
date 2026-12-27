import http, { type IncomingMessage, type ServerResponse } from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { z } from 'zod'
import { type Change, day } from '../shared/model.js'
import { today } from '../shared/dates.js'
import { qualityFacts } from '../shared/quality.js'
import { requestQwen } from './qwen.js'
import { Store } from './store.js'
import { PreferenceFile } from './preferences.js'
import { blankProfile, defaultDashboard, profileSchema, dashboardSchema } from '../shared/preferences.js'
import { readSheet, applySheet } from './sheet.js'
import { collectCabinet } from './cabinet.js'
import { bridgeReady, requestResults } from './bridge.js'
import { mapCabinet, mergeCabinet } from '../shared/labs.js'
import { createAuth } from './auth.js'
import { loginSession } from './login-session.js'

const port = Number(process.env.PORT ?? 4318)
const root = path.resolve('dist')
const bridge = process.env.BRIDGE_DIR
const socket = process.env.MEDLOG_SOCKET
const origin = process.env.MEDLOG_ORIGIN
const passwordFile = process.env.MEDLOG_PASSWORD_FILE
const remote = [socket, origin, passwordFile].some((x) => x !== undefined)
const cabinetDir = remote ? process.env.INVITRO_BRIDGE : bridge
if (
  remote &&
  (!socket ||
    !origin ||
    !passwordFile ||
    !process.env.DATA_DIR ||
    bridge ||
    (cabinetDir && !path.isAbsolute(cabinetDir)) ||
    !path.isAbsolute(socket) ||
    !path.isAbsolute(passwordFile))
) {
  throw Error('Для публикации нужен отдельный сокет, HTTPS-адрес, файл пароля и папка данных.')
}
const auth = remote ? createAuth(origin!, passwordFile!) : null
const store = new Store(path.resolve(process.env.DATA_DIR ?? 'data/store'))
const profile = new PreferenceFile(store.dir, 'profile', profileSchema, blankProfile)
const overview = new PreferenceFile(store.dir, 'overview', dashboardSchema, defaultDashboard)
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
function send(res: ServerResponse, status: number, value: unknown, mime = 'application/json; charset=utf-8') {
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
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') throw fail('Нужны данные JSON', 415)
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
async function sync() {
  if (job.running) return
  control = new AbortController()
  Object.assign(job, { running: true, message: 'Открываю кабинет', error: '', result: null })
  try {
    const report = (msg: string) => {
      job.message = msg
    }
    const rows = mapCabinet(
      cabinetDir
        ? await requestResults(cabinetDir, report, control.signal)
        : await collectCabinet(path.dirname(store.dir), report, control.signal),
    )
    if (control.signal.aborted) throw Error('Загрузка отменена')
    store.commit(
      store.db.rev,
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
  if (auth) {
    if (!(await auth(req, res))) return
  } else if (!hosts.has(host)) throw fail('Доступ только с этого компьютера', 403)
  const expectedOrigin = origin ?? `http://${host}`
  const url = new URL(req.url ?? '/', expectedOrigin)
  const p = decodeURIComponent(url.pathname)
  if (p === '/health' && req.method === 'GET') return send(res, 200, { app: 'medication-tracker' })
  if (p.startsWith('/api/')) {
    if (
      req.headers['x-medlog'] !== 'local' ||
      (req.headers.origin && req.headers.origin !== expectedOrigin) ||
      (req.headers['sec-fetch-site'] && !['same-origin', 'none'].includes(req.headers['sec-fetch-site']))
    )
      throw fail('Доступ закрыт', 403)
    if (req.method === 'GET' && p === '/api/data') return send(res, 200, store.db)
    if (p === '/api/profile' || p === '/api/overview') {
      const file = p === '/api/profile' ? profile : overview
      if (req.method === 'GET') return send(res, 200, file.read())
      if (req.method !== 'POST') throw fail('Метод не поддерживается', 405)
      const revision = req.headers['x-revision']
      if (typeof revision !== 'string' || !/^\d+$/.test(revision))
        throw fail('Не указана версия настроек', 409)
      const input = await json(req, p === '/api/profile' ? 8192 : 1024 * 1024)
      return send(res, 200, file.write(Number(revision), input))
    }
    if (req.method === 'GET' && p === '/api/sync')
      return send(res, 200, {
        ...job,
        rev: store.db.rev,
        lastSync: store.db.lastSync,
        docker: !!bridge,
        ready: remote ? !!cabinetDir && bridgeReady(cabinetDir) : !bridge || bridgeReady(bridge),
      })
    if (req.method !== 'POST') throw fail('Метод не поддерживается', 405)
    if (remote && p === '/api/insights') throw fail('Эта функция доступна в локальном приложении.', 403)
    if (remote && p === '/api/sync' && (!cabinetDir || !bridgeReady(cabinetDir)))
      throw fail('Браузер ИНВИТРО пока не готов. Повторите через минуту.', 503)
    if (p === '/api/sync' && viewer?.busy()) throw fail('Сначала завершите вход в ИНВИТРО.', 409)
    if (viewer && /^\/api\/invitro\/(open|status|close)$/.test(p))
      return send(res, 200, viewer.handle(req, p.split('/').at(-1)!, job.running))
    const rev = Number(req.headers['x-revision'])
    if (p === '/api/sync') {
      void sync()
      return send(res, 202, job)
    }
    if (p === '/api/cancel') {
      control?.abort()
      return send(res, 200, { ok: true })
    }
    if (rev !== store.db.rev) throw fail('Данные уже изменились. Обновите страницу перед сохранением.', 409)
    if (p === '/api/insights') {
      const input = z
        .strictObject({ day, imported: z.boolean(), morning: z.boolean() })
        .safeParse(await json(req))
      if (!input.success) throw fail('Выберите дату и параметры сравнения.')
      const facts = qualityFacts(store.db, input.data.day, today(), input.data)
      const focus = await requestQwen(bridge, facts)
      if (rev !== store.db.rev) throw fail('Данные изменились во время анализа. Повторите разбор.', 409)
      return send(res, 200, { focus, facts })
    }
    if (p === '/api/change') return send(res, 200, store.change(rev, (await json(req)) as Change))
    if (p === '/api/restore') {
      if (job.running) throw fail('Дождитесь загрузки анализов или отмените её')
      return send(res, 200, store.restore(rev, await json(req)))
    }
    if (p === '/api/sheet') {
      const buf = await read(req, 8 * 1024 * 1024)
      const changes = await readSheet(buf, store.db)
      if (url.searchParams.get('save') === 'yes') {
        return send(
          res,
          200,
          store.commit(rev, (d) => applySheet(d, changes), 'sheet'),
        )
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
          name: [...changes.drugs, ...store.db.drugs].find((d) => d.id === e.drugId)?.name,
          source: e.source,
        })),
      })
    }
    throw fail('Не найдено', 404)
  }
  if (req.method !== 'GET') throw fail('Метод не поддерживается', 405)
  const f = path.resolve(root, p === '/' ? 'index.html' : '.' + p)
  const mime = types[path.extname(f)]
  if (!f.startsWith(root + path.sep) || !mime || !fs.existsSync(f) || !fs.statSync(f).isFile())
    throw fail('Файл не найден', 404)
  if (remote && f === path.join(root, 'index.html')) {
    const html = fs
      .readFileSync(f, 'utf8')
      .replace('<head>', '<head><meta name="medlog-remote" content="1">')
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
          ? 'Не удалось обработать запрос. Проверьте доступ к локальным файлам.'
          : (e.message ?? 'Проверьте данные'),
      })
  })
})
const viewer = auth && cabinetDir ? loginSession(app, cabinetDir, auth.activeSession) : null
const link = `http://127.0.0.1:${port}/`
function open() {
  if (process.platform === 'win32' && process.argv.includes('--open')) {
    spawn('explorer.exe', [link], { detached: true, windowsHide: true, stdio: 'ignore' }).unref()
  }
}
app.on('error', async (e) => {
  if (!remote && 'code' in e && e.code === 'EADDRINUSE') {
    try {
      const data = (await fetch(link + 'health', { signal: AbortSignal.timeout(1500) }).then((r) =>
        r.json(),
      )) as { app?: string }
      if (data.app === 'medication-tracker') {
        open()
        console.log('Приложение уже запущено')
        return
      }
    } catch {
      /* Другой сервер на порту. */
    }
  }
  console.error('Не удалось запустить приложение. Порт занят или недоступен.')
  process.exitCode = 1
})
if (socket) {
  process.umask(0o077)
  app.listen(socket, () => {
    fs.chmodSync(socket, 0o600)
    console.log('Защищённый журнал запущен')
  })
} else
  app.listen(port, bridge ? '0.0.0.0' : '127.0.0.1', () => {
    console.log('MedLog  ' + link)
    open()
  })
for (const event of ['SIGINT', 'SIGTERM'])
  process.on(event, () => {
    control?.abort()
    viewer?.stop()
    app.close()
    app.closeIdleConnections()
  })
