import http from 'node:http'
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { mailAddress, type Notice } from './mail.js'

function parse(value: unknown): Notice | null {
  if (!value || typeof value !== 'object') return null
  const { kind, to, code } = value as Record<string, unknown>
  if (typeof to !== 'string' || !to || mailAddress(to) !== to) return null
  if (kind === 'email-updated' || kind === 'password-updated') return { kind, to }
  if (
    (kind === 'signup' || kind === 'reset' || kind === 'bind') &&
    typeof code === 'string' &&
    /^[0-9]{8}$/.test(code)
  )
    return { kind, to, code }
  return null
}
const subjects = {
  signup: 'Подтверждение регистрации',
  bind: 'Подтверждение электронной почты',
  reset: 'Восстановление пароля',
  'email-updated': 'Адрес для восстановления изменён',
  'password-updated': 'Пароль изменён',
}
export function letter(notice: Notice) {
  const subject = subjects[notice.kind]
  const operation = {
    signup: 'завершить регистрацию',
    reset: 'задать новый пароль',
    bind: 'подтвердить адрес для входа и восстановления',
  }
  const action =
    'code' in notice
      ? 'Чтобы ' + operation[notice.kind] + ', введите этот код на открытой странице журнала.'
      : notice.kind === 'email-updated'
        ? 'Для входа в аккаунт и восстановления доступа теперь используется другой адрес.'
        : 'Пароль восстановлен. Все прежние сеансы завершены.'
  const footer =
    'code' in notice
      ? 'Код действует 10 минут. Никому его не сообщайте. Если вы не запрашивали код, просто проигнорируйте это письмо.'
      : 'Если вы не вносили эти изменения, свяжитесь с владельцем сайта и проверьте безопасность почтового ящика.'
  const text = [subject, action, ...('code' in notice ? [notice.code] : []), footer].join('\n\n')
  const html =
    '<!doctype html><html lang="ru"><body style="margin:0;padding:24px 12px;background:#f4f6fb;color:#18203a;font:16px/1.6 Arial,sans-serif">' +
    '<div style="max-width:460px;margin:auto;padding:28px;background:#fff;border-radius:20px"><div style="color:#4357d6;font-size:15px;font-weight:bold">Личный журнал</div>' +
    '<h1 style="font-size:23px;line-height:1.3">' +
    subject +
    '</h1><p>' +
    action +
    '</p>' +
    ('code' in notice
      ? '<div style="background:#edf1ff;color:#293daa;border-radius:12px;padding:15px 4px;text-align:center;font:bold 27px monospace;letter-spacing:3px">' +
        notice.code +
        '</div>'
      : '') +
    '<p style="color:#606887;font-size:14px">' +
    footer +
    '</p></div></body></html>'
  return { subject, text, html }
}
type Job = (notice: Notice) => Promise<void>
export function resendSender(from: string, getApiKey: () => string, request: typeof fetch = fetch): Job {
  if (!from || mailAddress(from) !== from) throw Error('Проверьте почту отправителя.')
  return async (notice) => {
    const body = JSON.stringify({ from: 'Личный журнал <' + from + '>', to: [notice.to], ...letter(notice) })
    const job = randomUUID()
    for (let i = 0; i < 3; i++) {
      if (i) await delay(i * 2000)
      let response
      try {
        response = await request('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer ' + getApiKey(),
            'Idempotency-Key': job,
            'User-Agent': 'journal-notices/1.0',
          },
          redirect: 'error',
          signal: AbortSignal.timeout(10000),
          body,
        })
      } catch {
        continue
      }
      await response.body?.cancel().catch(() => {})
      if (response.ok) return
      if (response.status !== 429 && response.status < 500) {
        console.error('Email provider returned HTTP', response.status)
        break
      }
    }
    throw Error('Ошибка службы отправки писем.')
  }
}
// The relay is a separate process with no database access or web endpoint.
export function makeRelay(send: Job) {
  const queue: Notice[] = []
  let running = false
  let unavailableUntil = 0
  async function deliver() {
    if (running) return
    running = true
    try {
      while (queue.length) {
        const item = queue.shift()!
        try {
          await send(item)
          unavailableUntil = 0
        } catch {
          unavailableUntil = Date.now() + 60000
          console.error('Не удалось передать письмо провайдеру.')
        }
        await delay(650)
      }
    } finally {
      running = false
    }
  }
  const server = http.createServer(async (req, res) => {
    const done = (code: number) => {
      res.writeHead(code, { 'Cache-Control': 'no-store' })
      res.end()
    }
    if (queue.length >= 20 || Date.now() < unavailableUntil) return done(503)
    if (req.url === '/health' && req.method === 'GET') return done(200)
    if (req.url !== '/notice' || req.method !== 'POST' || req.headers['content-type'] !== 'application/json')
      return done(404)
    try {
      const data: Buffer[] = []
      let size = 0
      for await (const part of req) {
        size += part.length
        if (size > 2048) return done(413)
        data.push(part)
      }
      const notice = parse(JSON.parse(Buffer.concat(data).toString('utf8')))
      if (!notice) return done(400)
      if (queue.length >= 20) return done(503)
      queue.push(notice)
      done(202)
      void deliver()
    } catch {
      if (!res.headersSent) done(400)
    }
  })
  server.requestTimeout = 5000
  server.headersTimeout = 5000
  return server
}
