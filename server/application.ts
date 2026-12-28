import { instance } from './instance.js'
import http, { type IncomingMessage, type ServerResponse } from 'node:http'
import type { DataStore, Database } from './database.js'
import type { ApiResponse } from '../shared/contracts.js'
import { createSender, fail } from './http.js'
import { createAssets } from './assets.js'
import { createSync } from './sync.js'
import { integrationRoute, isIntegrationRoute } from './integration-routes.js'
import { journalRoute } from './journal-routes.js'
import { requestLimits } from './limits.js'
import { previewSheet } from './sheet-process.js'
import { readSheet } from './sheet.js'
import { mailService, relayClient } from './mail.js'
import { createAuth } from './auth.js'
import { loginSession } from './login-session.js'

type Config = { port: number; bridge?: string; origin?: string; mailSocket?: string } & (
  { db: Database; fixture?: never } | { fixture: DataStore; db?: never }
)
export function createApplication({ port, origin, bridge, db, fixture, mailSocket }: Config) {
  const remote = !!origin
  const mail = db && mailSocket ? mailService(db, relayClient(mailSocket)) : undefined
  const auth = db ? createAuth(origin ?? 'http://127.0.0.1:' + port, db, mail) : null
  const reserve = requestLimits()
  const hosts = new Set([`localhost:${port}`, `127.0.0.1:${port}`])
  const send = createSender(origin)
  const { serveIcon, serveFile } = createAssets(send, remote)
  const sync = createSync(bridge, remote)
  const inspectSheet = fixture ? readSheet : previewSheet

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
        (req.headers['x-medlog'] !== 'local' && req.headers['x-' + instance.namespace] !== 'local') ||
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
          } satisfies ApiResponse['account'])
        const request = { req, res, path: p, url, send, store, owner }
        if (isIntegrationRoute(p)) await integrationRoute(request, sync, viewer, remote, bridge)
        else await journalRoute(request, inspectSheet, sync.running())
        return
      } finally {
        release?.()
      }
    }
    if (req.method !== 'GET') throw fail('Метод не поддерживается', 405)
    serveFile(p, res, user)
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
  const viewer = remote && auth && bridge ? loginSession(app, bridge, auth.activeSession) : null
  return {
    app,
    stop: () => {
      sync.cancel()
      viewer?.stop()
      app.close()
      app.closeIdleConnections()
    },
  }
}
