import type { IncomingMessage, ServerResponse } from 'node:http'
import type { DataStore } from './database.js'

export function createSender(origin?: string) {
  return function send(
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
}

export type Send = ReturnType<typeof createSender>
export type ApiRequest = {
  req: IncomingMessage
  res: ServerResponse
  path: string
  url: URL
  store: DataStore
  owner: boolean
  send: Send
}

export const fail = (msg: string, status = 400) => Object.assign(Error(msg), { status })
export async function read(req: IncomingMessage, max: number) {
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
export async function json(req: IncomingMessage, max = 40 * 1024 * 1024) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') throw fail('Нужны данные JSON', 415)
  const input = await read(req, max)
  try {
    return JSON.parse(input.toString('utf8'))
  } catch {
    throw fail('Неверный формат файла или запроса')
  }
}

export function requireRevision(req: IncomingMessage) {
  const rev = Number(req.headers['x-revision'])
  if (!Number.isSafeInteger(rev) || rev < 0 || !/^\d+$/.test(String(req.headers['x-revision'])))
    throw fail('Данные уже изменились. Обновите страницу перед сохранением.', 409)
  return rev
}
