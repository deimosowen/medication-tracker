import { instance } from './instance.js'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { collectCabinet } from './cabinet.js'
import { atomic, bridgeReady } from './bridge.js'
import { startQwenWorker } from './qwen.js'

const data = path.resolve('data')
const dir = path.join(data, 'bridge')
const ready = path.join(dir, 'ready')
const port = Number(process.env.MEDLOG_LOCAL_PORT ?? 4318)
if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid loopback port')
const link = 'http://127.0.0.1:' + port + '/'
fs.mkdirSync(dir, { recursive: true })
const isRunning = async () => {
  try {
    const res = await fetch(link + 'health', { signal: AbortSignal.timeout(2500) })
    return res.ok && ((await res.json()) as { app?: string }).app === 'medication-tracker'
  } catch {
    return false
  }
}
if (!(await isRunning())) throw Error('Не удалось подключиться к локальному приложению')
if (process.argv.includes('--open'))
  spawn('explorer.exe', [link], { detached: true, windowsHide: true, stdio: 'ignore' }).unref()
if (bridgeReady(dir)) {
  console.log('Окно ИНВИТРО уже доступно')
  process.exit(0)
}

// Очередь ИНВИТРО допускает одну команду без аргументов. Ни URL, ни пути,
// ни параметры запуска браузера из контейнера не принимаются.
const requestId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.request$/
const fields = [
  'time',
  'code',
  'shortName',
  'value',
  'unit',
  'refMin',
  'refMax',
  'refText',
  'outbound',
  'inz',
  'laboratoryComment',
]
let current: AbortController | undefined
let alive = true
const stop = () => {
  alive = false
  current?.abort()
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
const ping = () => fs.writeFileSync(ready, '1')
ping()
const heartbeat = setInterval(ping, 4000)
const stopQwen = startQwenWorker(dir)
console.log(instance.name + '  ' + link)
console.log('Вход в ИНВИТРО доступен по кнопке в приложении.')
console.log('Чтобы завершить помощник, закройте окно. Само приложение останется в Docker.')
let checks = 0,
  misses = 0
try {
  while (alive) {
    if (++checks % 16 === 0) {
      misses = (await isRunning()) ? 0 : misses + 1
      if (misses >= 3) break
    }
    for (const name of fs.readdirSync(dir).filter((n) => requestId.test(n))) {
      const req = path.join(dir, name),
        base = req.slice(0, -8)
      if (!fs.existsSync(req) || fs.existsSync(base + '.result')) continue
      if (Math.abs(Date.now() - fs.statSync(req).mtimeMs) > 30000) continue
      current = new AbortController()
      const timer = setInterval(() => {
        if (!fs.existsSync(req)) current?.abort()
      }, 800)
      try {
        const rows = await collectCabinet(
          data,
          (s) => {
            if (fs.existsSync(req)) atomic(base + '.status', s)
          },
          current.signal,
        )
        if (fs.existsSync(req))
          atomic(base + '.result', {
            rows: rows.map((r) => Object.fromEntries(fields.map((k) => [k, r?.[k]]))),
          })
      } catch (e) {
        if (fs.existsSync(req))
          atomic(base + '.result', { error: e instanceof Error ? e.message : 'Ошибка запуска окна ИНВИТРО' })
      } finally {
        clearInterval(timer)
        current = undefined
      }
    }
    await delay(700)
  }
} finally {
  stopQwen()
  clearInterval(heartbeat)
  fs.rmSync(ready, { force: true })
}
