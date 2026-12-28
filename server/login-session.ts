import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import net from 'node:net'
import type { Server, IncomingMessage } from 'node:http'
import { WebSocketServer, createWebSocketStream } from 'ws'
import type { Duplex } from 'node:stream'
import type { LoginStatus } from '../shared/contracts.js'
import { atomic, bridgeReady } from './bridge.js'

type Auth = (req: IncomingMessage) => object | null
type Session = {
  owner: object
  req: IncomingMessage
  base: string
  created: number
  seen: number
  peer?: () => void
  result?: { state: 'complete' | 'error'; message: string }
}
const fail = (s: string, status: number) => Object.assign(Error(s), { status })

// Один экран строго для создавшей его сессии. В журнале нет формы сбора
// данных ИНВИТРО, а соединение с браузером возможно только на время входа.
export function loginSession(server: Server, dir: string, authenticate: Auth) {
  const wss = new WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: 64 * 1024 })
  let current: Session | undefined
  const ready = (job: Session) =>
    fs.existsSync(job.base + '.login-ready') && fs.existsSync(job.base + '.login') && !job.result
  function finish(job: Session, result: Session['result']) {
    job.result = result
    job.peer?.()
    for (const suffix of ['.login', '.login-result', '.login-ready']) {
      try {
        fs.rmSync(job.base + suffix, { force: true })
      } catch {
        /* Очистка оставшихся файлов выполняется обработчиком */
      }
    }
  }
  function tick() {
    const job = current
    if (!job) return
    const now = Date.now()
    if (authenticate(job.req) !== job.owner || now - job.seen > 65_000) {
      finish(job, undefined)
      current = undefined
      return
    }
    if (job.result) return
    const file = job.base + '.login-result'
    const reject = (message: string) => finish(job, { state: 'error', message })
    if (fs.existsSync(file)) {
      try {
        const st = fs.lstatSync(file)
        if (!st.isFile() || st.size > 2000) throw Error()
        const data = JSON.parse(fs.readFileSync(file, 'utf8'))
        if (data.ok === true) finish(job, { state: 'complete', message: 'Вход подтверждён' })
        else reject(typeof data.error === 'string' ? data.error : 'Не удалось подтвердить вход.')
      } catch {
        reject('Ошибка связи с браузером. Попробуйте снова.')
      }
    } else if (!bridgeReady(dir)) reject('Браузер временно недоступен. Повторите через минуту.')
    else if (now - job.created > 15 * 60_000) reject('Время ожидания истекло. Откройте окно заново.')
  }
  const timer = setInterval(tick, 400)
  timer.unref()
  function stop() {
    clearInterval(timer)
    if (current) finish(current, undefined)
    current = undefined
  }
  server.on('close', stop)
  const rejectUpgrade = (s: Duplex) =>
    s.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
  server.on('upgrade', (req, socket, head) => {
    socket.on('error', () => socket.destroy())
    tick()
    const job = current
    if (
      req.url !== '/api/invitro/display' ||
      req.method !== 'GET' ||
      !job ||
      authenticate(req) !== job.owner ||
      job.peer ||
      !ready(job)
    ) {
      rejectUpgrade(socket)
      return
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      const rfb = net.createConnection({ path: path.join(dir, 'screen.sock') })
      const stream = createWebSocketStream(ws, { encoding: undefined })
      const close = () => {
        if (job.peer === close) job.peer = undefined
        rfb.destroy()
        ws.terminate()
      }
      job.peer = close
      ws.once('error', close)
      ws.once('close', close)
      stream.once('error', close)
      rfb.once('error', close)
      rfb.once('close', close)
      rfb.pipe(stream).pipe(rfb)
    })
  })
  function handle(req: IncomingMessage, action: string, busy: boolean): LoginStatus {
    tick()
    const owner = authenticate(req)
    if (!owner) throw fail('Сначала войдите в журнал.', 401)
    const now = Date.now()
    if (current && current.owner !== owner && !current.result)
      throw fail('Окно ИНВИТРО уже открыто в другом сеансе.', 409)
    if (action === 'open') {
      if (busy) throw fail('Сначала дождитесь окончания обновления анализов.', 409)
      if (!bridgeReady(dir)) throw fail('Браузер временно недоступен. Повторите через минуту.', 503)
      if (!current || current.result) {
        const base = path.join(dir, randomUUID())
        atomic(base + '.login', { created: now })
        current = { owner, req, base, created: now, seen: now }
      }
    }
    if (!current || current.owner !== owner) return { state: 'idle' }
    if (action === 'close') {
      finish(current, undefined)
      current = undefined
      return { state: 'idle' }
    }
    current.seen = now
    return current.result ?? { state: ready(current) ? 'ready' : 'starting' }
  }
  return { handle, busy: () => !!current && !current.result, stop }
}
