import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import fs from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { authPage } from './auth-page.js'

const cookieName = '__Host-medlog'
const lifetime = 12 * 60 * 60
const idle = 60 * 60_000
const flags = 'Path=/; Secure; HttpOnly; SameSite=Strict'
const verifierPattern = /^scrypt-v1\$([A-Za-z0-9_-]{22})\$([A-Za-z0-9_-]{43})$/
function derive(password: string, salt: Buffer) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 32, { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 }, (err, key) =>
      err ? reject(err) : resolve(key),
    )
  })
}
function suitable(password: string) {
  const n = Array.from(password).length
  return n >= 15 && n <= 128 && !!password.trim()
}
export async function createVerifier(password: string) {
  if (!suitable(password)) throw Error('Пароль должен содержать от 15 до 128 символов.')
  const salt = randomBytes(16)
  const key = await derive(password, salt)
  return ['scrypt-v1', salt.toString('base64url'), key.toString('base64url')].join('$')
}
async function match(password: string, stored: string) {
  const m = verifierPattern.exec(stored)
  if (!m || Array.from(password).length > 128) return false
  return timingSafeEqual(
    await derive(password, Buffer.from(m[1], 'base64url')),
    Buffer.from(m[2], 'base64url'),
  )
}

async function parse(req: IncomingMessage) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/x-www-form-urlencoded') return null
  let size = 0
  const chunks: Buffer[] = []
  for await (const chunk of req) {
    size += chunk.length
    if (size > 8192) return null
    chunks.push(chunk)
  }
  const fields = new URLSearchParams(Buffer.concat(chunks).toString('utf8'))
  return fields
}
function sessionId(req: IncomingMessage) {
  return /(?:^|;\s*)__Host-medlog=([a-zA-Z0-9_-]{43})(?:;|$)/.exec(req.headers.cookie ?? '')?.[1] ?? ''
}
function deny(res: ServerResponse, status: number, error = 'Доступ закрыт') {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify({ error }))
  return false
}
function redirect(res: ServerResponse, target: string, token = '') {
  res.writeHead(303, {
    Location: target,
    'Set-Cookie': `${cookieName}=${token}; ${flags}; Max-Age=${token ? lifetime : 0}`,
  })
  res.end()
  return false
}
function page(
  res: ServerResponse,
  kind: 'login' | 'password',
  status = 200,
  message = '',
  signedOut = false,
) {
  const nonce = randomBytes(18).toString('base64')
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; img-src data:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`,
  })
  res.end(authPage(kind, message, nonce, signedOut))
  return false
}

export function createAuth(origin: string, passwordFile: string) {
  const base = new URL(origin)
  if (base.protocol !== 'https:' || base.origin !== origin)
    throw Error('Нужен канонический HTTPS-адрес журнала.')
  const st = fs.lstatSync(passwordFile)
  if (!st.isFile() || st.size > 256 || (process.platform !== 'win32' && (st.mode & 0o077) !== 0))
    throw Error('Проверьте права на файл доступа.')
  let verifier = fs.readFileSync(passwordFile, 'utf8').trim()
  if (!verifierPattern.test(verifier)) throw Error('Не настроен пароль.')
  const sessions = new Map<string, { until: number; last: number }>()
  const failures = new Map<string, { count: number; until: number }>()
  let busy = 0
  let total = 0
  let reset = 0
  function limited(res: ServerResponse, change: boolean) {
    res.setHeader('Retry-After', '900')
    return page(res, change ? 'password' : 'login', 429, 'Слишком много попыток. Попробуйте через 15 минут.')
  }
  function activeSession(req: IncomingMessage) {
    const key = sessionId(req)
    const s = sessions.get(key)
    const now = Date.now()
    if (
      !s ||
      s.until <= now ||
      now - s.last >= idle ||
      req.headers.host !== base.host ||
      req.headers.origin !== origin
    )
      return null
    return s
  }
  const authorize = async (req: IncomingMessage, res: ServerResponse) => {
    res.setHeader('Cache-Control', 'private, no-store, max-age=0')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('Referrer-Policy', 'same-origin')
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive')
    if (req.headers.host !== base.host || !req.url?.startsWith('/') || req.url.startsWith('//'))
      return deny(res, 403)
    const post = req.method === 'POST'
    if (req.method !== 'GET' && !post) return deny(res, 405)
    if ((post || req.headers.origin !== undefined) && req.headers.origin !== origin) return deny(res, 403)
    const url = new URL(req.url, origin)
    if (url.origin !== origin) return deny(res, 403)
    const path = url.pathname
    const id = sessionId(req)
    const now = Date.now()
    for (const [key, s] of sessions) if (s.until <= now || now - s.last >= idle) sessions.delete(key)
    const session = sessions.get(id)
    const change = path === '/auth/password'
    if (post && path === '/auth/logout') {
      sessions.delete(id)
      return redirect(res, '/?exit')
    }
    if (post && (path === '/auth/login' || change)) {
      if (change && !session) return deny(res, 401, 'Войдите снова.')
      // Единственный вход для удалённой версии — unix-сокет. Nginx перезаписывает X-Real-IP.
      const client = String(req.headers['x-real-ip'] ?? req.socket.remoteAddress ?? 'local')
      if (now >= reset) {
        total = 0
        reset = now + 15 * 60_000
      }
      for (const [key, f] of failures) if (f.until <= now) failures.delete(key)
      if ((failures.get(client)?.count ?? 0) >= 6 || total >= 48 || busy >= 2) return limited(res, change)
      const form = await parse(req)
      if (!form || !form.has('password')) return deny(res, 400, 'Проверьте поля формы.')
      if ((failures.get(client)?.count ?? 0) >= 6 || total >= 48 || busy >= 2) return limited(res, change)
      busy++
      const before = verifier
      try {
        const password = form.get('password')!
        const current = change ? (form.get('current') ?? '') : password
        if (!(await match(current, before)) || before !== verifier) {
          const f = failures.get(client) ?? { count: 0, until: now + 15 * 60_000 }
          f.count++
          failures.set(client, f)
          total++
          return page(
            res,
            change ? 'password' : 'login',
            401,
            change ? 'Текущий пароль не подходит.' : 'Пароль не подходит. Попробуйте ещё раз.',
          )
        }
        failures.delete(client)
        if (change) {
          if (password !== form.get('confirm')) return page(res, 'password', 400, 'Пароли не совпадают.')
          if (!suitable(password) || current === password)
            return page(res, 'password', 400, 'Выберите другой пароль длиной от 15 до 128 символов.')
          const updated = await createVerifier(password)
          if (before !== verifier || !sessions.has(id)) return deny(res, 401, 'Войдите снова.')
          const temp = passwordFile + '.' + randomBytes(12).toString('hex')
          try {
            fs.writeFileSync(temp, updated, { flag: 'wx', mode: 0o600, flush: true })
            fs.renameSync(temp, passwordFile)
          } finally {
            fs.rmSync(temp, { force: true })
          }
          verifier = updated
          sessions.clear()
          return redirect(res, '/?changed')
        }
        sessions.delete(id)
        if (sessions.size >= 16) sessions.delete(sessions.keys().next().value!)
        const key = randomBytes(32).toString('base64url')
        sessions.set(key, { until: now + lifetime * 1000, last: now })
        return redirect(res, '/', key)
      } finally {
        busy--
      }
    }
    if (!session) {
      if (!post && (path === '/' || path === '/auth/login' || path === '/index.html' || change)) {
        const changed = url.searchParams.has('changed')
        return page(
          res,
          'login',
          200,
          changed ? 'Пароль изменён. Войдите с новым паролем.' : '',
          changed || url.searchParams.has('exit'),
        )
      }
      return deny(res, 401, 'Войдите в журнал.')
    }
    if (path !== '/api/sync') session.last = now
    if (change) return page(res, 'password')
    if (path.startsWith('/auth/')) return deny(res, 404)
    return true
  }
  return Object.assign(authorize, { activeSession })
}
