import { instance } from './instance.js'
import { randomBytes } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { isMailForm, mailPost, mailFinish } from './mail-forms.js'
import type { MailService } from './mail.js'
import { authPage, type FormKind, type PageOptions } from './auth-page.js'
import {
  createVerifier,
  digest,
  loginName,
  match,
  recoveryCode,
  recoveryDigest,
  suitable,
} from './credentials.js'
import type { Accounts, Principal } from './database.js'

export { createVerifier } from './credentials.js'
const lifetime = 12 * 60 * 60
const dummy =
  'scrypt-v1$' + randomBytes(16).toString('base64url') + '$' + randomBytes(32).toString('base64url')
const jsonError = (res: ServerResponse, status: number, error = 'Доступ закрыт') => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify({ error }))
  return false
}
async function parse(req: IncomingMessage) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/x-www-form-urlencoded') return null
  const chunks: Buffer[] = []
  let length = 0
  for await (const chunk of req) {
    length += chunk.length
    if (length > 8192) return null
    chunks.push(chunk)
  }
  const form = new URLSearchParams(Buffer.concat(chunks).toString('utf8'))
  if (new Set(form.keys()).size !== form.size) return null
  return form
}
type Limits = { until: number; attempts: number; registrations: number; pending: number; letters: number }
export function createAuth(origin: string, accounts: Accounts, mail?: MailService) {
  const base = new URL(origin)
  const local = base.protocol === 'http:' && base.hostname === '127.0.0.1'
  if ((!local && base.protocol !== 'https:') || origin !== base.origin)
    throw Error('Проверьте адрес журнала.')
  const cookieName = local ? 'journal-local-' + base.port : '__Host-' + instance.namespace
  const flags = 'Path=/; HttpOnly; SameSite=Strict' + (local ? '' : '; Secure')
  const ipLimits = new Map<string, Limits>()
  const requests = new WeakMap<IncomingMessage, Principal>()
  const viewers = new Map<string, Principal>()
  let busy = 0
  const cookie = (req: IncomingMessage) => {
    const values = (req.headers.cookie ?? '')
      .split(';')
      .map((x) => x.trim())
      .filter((x) => x.startsWith(cookieName + '='))
    const token = values.length === 1 ? values[0].slice(cookieName.length + 1) : ''
    return /^[a-zA-Z0-9_-]{43}$/.test(token) ? digest(token) : ''
  }
  const redirect = (res: ServerResponse, to: string, token?: string) => {
    const headers: Record<string, string> = { Location: to }
    if (token !== undefined)
      headers['Set-Cookie'] = `${cookieName}=${token}; ${flags}; Max-Age=${token ? lifetime : 0}`
    res.writeHead(303, headers)
    res.end()
    return false
  }
  const page = (res: ServerResponse, kind: FormKind, status = 200, options: Partial<PageOptions> = {}) => {
    const nonce = randomBytes(18).toString('base64')
    res.writeHead(status, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; img-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`,
    })
    res.end(authPage({ ...options, kind, nonce, local, mailEnabled: !!mail }))
    return false
  }
  const allowedHost = (host?: string) => host === base.host || (local && host === 'localhost:' + base.port)
  const activeSession = (req: IncomingMessage) => {
    if (local || req.headers.host !== base.host || req.headers.origin !== origin) return null
    const active = viewers.get(cookie(req))
    return active && active.expires > Date.now() ? active : null
  }
  function forget(id: string) {
    for (const [hash, who] of viewers) if (who.id === id) viewers.delete(hash)
  }
  async function authorize(
    req: IncomingMessage,
    res: ServerResponse,
    serveIcon?: (pathname: string, response: ServerResponse) => boolean,
  ) {
    res.setHeader('Cache-Control', 'private, no-store, max-age=0')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('Referrer-Policy', 'same-origin')
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive')
    if (!allowedHost(req.headers.host) || !req.url?.startsWith('/') || req.url.startsWith('//'))
      return jsonError(res, 403)
    const expected = local ? 'http://' + req.headers.host : origin
    const post = req.method === 'POST'
    if (req.method !== 'GET' && req.method !== 'HEAD' && !post) return jsonError(res, 405)
    if ((post || req.headers.origin !== undefined) && req.headers.origin !== expected)
      return jsonError(res, 403)
    const url = new URL(req.url, expected)
    if (url.origin !== expected) return jsonError(res, 403)
    const path = url.pathname
    if (!post && serveIcon?.(path, res)) return false
    if (req.method === 'HEAD') return jsonError(res, 405)
    const key = cookie(req)
    const now = Date.now()
    for (const [k, s] of viewers) if (s.expires <= now) viewers.delete(k)
    const authRoute = path.startsWith('/auth/')
    const identity = key
      ? await accounts.session(
          key,
          path !== '/api/sync' && !path.startsWith('/assets/') && !path.startsWith('/fonts/'),
        )
      : null
    const user = identity ? { ...identity, digest: key } : null
    if (!user && key) viewers.delete(key)
    if (post && path === '/auth/logout') {
      if (user && (await parse(req))?.get('context') !== user.context)
        return jsonError(res, 409, 'Сеанс изменился. Откройте журнал заново.')
      if (key) await accounts.end(key)
      viewers.delete(key)
      return redirect(res, '/?exit', '')
    }
    const route = authRoute ? path.slice(6) : ''
    const mailForm = mail && isMailForm(route) ? route : null
    const profileMail = mailForm === 'email' || mailForm === 'verify-email'
    const profileAction = route === 'password' || route === 'rename' || route === 'recovery' || profileMail
    const publicAction =
      route === 'login' || route === 'register' || route === 'recover' || (!!mailForm && !profileMail)
    if (authRoute && !profileAction && !publicAction) return jsonError(res, 404)
    if (publicAction && user) return redirect(res, '/')
    if (profileAction && !user) return post ? jsonError(res, 401, 'Войдите снова.') : redirect(res, '/')
    if (!post && mailForm && Object.hasOwn(mailFinish, mailForm)) {
      const dest = mailForm === 'verify' ? 'register' : mailForm === 'reset' ? 'forgot' : 'email'
      return redirect(res, '/auth/' + dest)
    }
    if (!post && publicAction) return page(res, route as FormKind)
    if (!post && profileAction)
      return page(res, route as FormKind, 200, {
        context: user!.context,
        login: route === 'rename' ? user!.login : '',
      })
    if (post && (publicAction || profileAction)) {
      const kind = route as FormKind
      const registering = mail ? route === 'verify' : route === 'register'
      const initialKind =
        mailForm && Object.hasOwn(mailFinish, mailForm)
          ? mailForm === 'verify'
            ? 'register'
            : mailForm === 'reset'
              ? 'forgot'
              : 'email'
          : kind
      const address = local
        ? (req.socket.remoteAddress ?? 'local')
        : String(req.headers['x-real-ip'] ?? 'proxy')
      for (const [k, lim] of ipLimits) if (lim.until <= now) ipLimits.delete(k)
      const limit = () => {
        res.setHeader('Retry-After', '900')
        return page(res, initialKind, 429, {
          message: 'Слишком много попыток. Попробуйте через 15 минут.',
          context: user?.context,
        })
      }
      const blocked = (v?: Limits) =>
        !!v && (v.attempts >= 6 || (registering && v.registrations + v.pending >= 5))
      if (blocked(ipLimits.get(address))) return limit()
      const form = await parse(req)
      if (!form) return jsonError(res, 400, 'Проверьте поля формы.')
      if (profileAction && form.get('context') !== user!.context)
        return jsonError(res, 409, 'Сеанс изменился. Откройте настройки заново.')
      const attempts = ipLimits.get(address) ?? {
        attempts: 0,
        registrations: 0,
        pending: 0,
        letters: 0,
        until: now + 15 * 60_000,
      }
      if (blocked(attempts) || (!ipLimits.has(address) && ipLimits.size >= 15000)) return limit()
      if (busy >= 2) {
        res.setHeader('Retry-After', '3')
        return page(res, initialKind, 503, {
          message: 'Сейчас выполняется несколько входов. Повторите через пару секунд.',
          context: user?.context,
        })
      }
      ipLimits.set(address, attempts)
      const issuedLogin = form.get('login') ?? ''
      const login = loginName(issuedLogin)
      const current = form.get('current') ?? ''
      const password = form.get('password') ?? ''
      const error = (message: string, status = 400, failed = false) => {
        if (failed) attempts.attempts++
        return page(res, kind, status, { message, login: issuedLogin.slice(0, 254), context: user?.context })
      }
      const invalid = 'Неверный логин или пароль.'
      const invalidRecovery = 'Проверьте логин и резервный код.'
      const taken = 'Этот логин недоступен. Выберите другой.'
      if ((route === 'register' && !mail) || route === 'rename') {
        if (mail && route === 'rename' && login.includes('@'))
          return error('Для привязки почты выберите «Почта для входа» в профиле.')
        if (!login) return error('Проверьте формат логина или адрес почты.')
        if (login === 'owner' && !user?.owner) return error(taken)
      }
      if ((route === 'register' && !mail) || route === 'password' || route === 'recover') {
        if (!suitable(password)) return error('Пароль должен содержать от 15 до 128 символов.')
        if (password !== form.get('confirm')) return error('Пароли не совпадают.')
      }
      if (registering) attempts.pending++
      busy++
      try {
        const signIn = async (id: string, verifier: string) => {
          const token = randomBytes(32).toString('base64url')
          if (!(await accounts.start(id, verifier, digest(token))))
            return page(res, 'login', 401, { message: 'Войдите заново.' })
          return redirect(res, registering ? '/#/profile' : '/', token)
        }
        if (mailForm && mail)
          return await mailPost(mailForm, form, {
            mail,
            accounts,
            res,
            user,
            page,
            redirect,
            forget,
            signIn,
            limited: attempts,
          })
        if (route === 'recover') {
          const code = form.get('code')?.trim() ?? ''
          if (!login || !/^[a-zA-Z0-9_-]{32}$/.test(code)) return error(invalidRecovery, 400, true)
          const id = await accounts.recover(login, recoveryDigest(code), await createVerifier(password))
          if (!id) return error(invalidRecovery, 400, true)
          forget(id)

          return redirect(res, '/?changed', '')
        }
        if (profileAction && user) {
          const found = await accounts.credentials(user.login)
          if (!found || found.id !== user.id || !(await match(current, found.verifier)))
            return error('Текущий пароль не подходит.', 401, true)
          if (route === 'password' && password === current) return error('Выберите другой пароль.')
          if (route === 'rename' && login === user.login) return error('Введите новый логин.')
          const code = route === 'recovery' ? recoveryCode() : ''
          const field = route === 'rename' ? 'login' : route === 'password' ? 'password' : 'recovery'
          const replacement =
            field === 'login'
              ? login
              : field === 'password'
                ? await createVerifier(password)
                : recoveryDigest(code)
          if (!(await accounts.edit(key, found.verifier, field, replacement)))
            return error(field === 'login' ? taken : 'Сеанс изменился. Войдите заново.', 409)

          if (field === 'recovery') return page(res, 'issued', 200, { code })
          forget(found.id)
          return redirect(res, field === 'login' ? '/?renamed' : '/?changed', '')
        }
        let id: string, verifier: string
        if (route === 'register') {
          verifier = await createVerifier(password)
          const created = await accounts.register(login, verifier)
          if (!created) return error(taken, 409, true)
          attempts.registrations++
          id = created
        } else {
          const found = login ? await accounts.credentials(login) : null
          const correct = await match(password, found?.verifier ?? dummy)
          if (!found || !correct) return error(invalid, 401, true)
          id = found.id
          verifier = found.verifier
        }
        return await signIn(id, verifier)
      } finally {
        busy--
        if (registering) attempts.pending--
      }
    }
    if (!user) {
      if (!post && (path === '/' || path === '/index.html')) {
        const changed = url.searchParams.has('changed')
        const renamed = url.searchParams.has('renamed')
        return page(res, 'login', 200, {
          message: changed
            ? 'Пароль изменён. Войдите с новым паролем.'
            : renamed
              ? 'Логин изменён. Войдите с новым логином.'
              : '',
          success: true,
          signedOut: changed || renamed || url.searchParams.has('exit'),
        })
      }
      return jsonError(res, 401, 'Войдите в журнал.')
    }
    if (!local && user.owner) {
      const same = viewers.get(key)
      if (same) Object.assign(same, user)
      else viewers.set(key, user)
    }
    requests.set(req, user)
    return true
  }
  return Object.assign(authorize, { activeSession, user: (req: IncomingMessage) => requests.get(req) })
}
