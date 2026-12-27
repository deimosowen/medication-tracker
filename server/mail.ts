import { randomBytes, randomInt } from 'node:crypto'
import http from 'node:http'
import { digest } from './credentials.js'
import type { MailAction, MailAccounts } from './database.js'

export type Notice =
  { kind: MailAction; to: string; code: string } | { kind: 'password-updated' | 'email-updated'; to: string }
export type SendNotice = (notice: Notice | null) => Promise<boolean>
export function mailAddress(input: string) {
  const address = input.trim().toLowerCase()
  if (address.length > 254 || address.includes('..')) return ''
  const [name, domain, ...extra] = address.split('@')
  if (!domain || extra.length || !name || name.length > 64 || name.startsWith('.') || name.endsWith('.'))
    return ''
  if (!/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/.test(name)) return ''
  const parts = domain.split('.')
  if (parts.length < 2 || !parts.every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)))
    return ''
  if (!/^(?:[a-z]{2,63}|xn--[a-z0-9-]+)$/.test(parts.at(-1)!)) return ''
  return address
}
const ticketDigest = (ticket: string) => digest('email-request/' + ticket)
const proof = (action: MailAction, ticket: string, code: string) =>
  digest(['email-proof', action, ticket, code].join('/'))
export const validTicket = (ticket: string) => /^[a-zA-Z0-9_-]{43}$/.test(ticket)
export function mailService(db: MailAccounts, send: SendNotice) {
  return {
    async issue(action: MailAction, email: string, session?: string, expected?: string) {
      const to = mailAddress(email)
      if (!to) throw Error('Проверьте адрес электронной почты.')
      // The unguessable half of the proof stays on the form, outside PostgreSQL.
      const ticket = randomBytes(32).toString('base64url')
      const code = String(randomInt(100_000_000)).padStart(8, '0')
      const status = await db.issueEmail(
        action,
        to,
        digest('email-limit/' + to),
        ticketDigest(ticket),
        proof(action, ticket, code),
        session,
        expected,
      )
      if (status === 'expired' || status === 'unavailable') return { status, ticket: '' }
      // Use the same socket round trip and generic response for an unknown account.
      const ok = await send(status === 'send' ? { kind: action, to, code } : null).catch(() => false)
      return { status: ok ? ('sent' as const) : ('offline' as const), ticket }
    },
    async confirm(action: MailAction, ticket: string, rawCode: string, session?: string, verifier?: string) {
      const code = rawCode.replace(/[\s-]/g, '')
      if (!validTicket(ticket) || !/^[0-9]{8}$/.test(code)) return null
      const result = await db.completeEmail(
        action,
        ticketDigest(ticket),
        proof(action, ticket, code),
        session,
        verifier,
      )
      if (result?.previous_email) {
        const kind = action === 'bind' ? 'email-updated' : 'password-updated'
        await send({ kind, to: result.previous_email }).catch(() => false)
      }
      return result?.account_id ?? null
    },
  }
}
export type MailService = ReturnType<typeof mailService>
export function relayClient(socketPath: string): SendNotice {
  if (!socketPath.startsWith('/')) throw Error('Проверьте путь службы отправки писем.')
  return (notice) =>
    new Promise<boolean>((resolve) => {
      const data = notice ? Buffer.from(JSON.stringify(notice)) : null
      const req = http.request(
        {
          socketPath,
          path: notice ? '/notice' : '/health',
          method: notice ? 'POST' : 'GET',
          agent: false,
          headers: data
            ? { 'Content-Type': 'application/json', 'Content-Length': String(data.byteLength) }
            : {},
        },
        (res) => {
          res.resume()
          resolve(res.statusCode === 202 || res.statusCode === 200)
        },
      )
      req.setTimeout(3000, () => req.destroy())
      req.on('error', () => resolve(false))
      req.end(data)
    })
}
