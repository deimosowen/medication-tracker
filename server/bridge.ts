import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'

export function bridgeReady(dir: string) {
  try {
    return Math.abs(Date.now() - fs.statSync(path.join(dir, 'ready')).mtimeMs) < 16000
  } catch {
    return false
  }
}
export function atomic(file: string, value: unknown) {
  const name = file + '.tmp-' + randomUUID()
  fs.writeFileSync(name, JSON.stringify(value), { flag: 'wx' })
  fs.renameSync(name, file)
}
export async function requestResults(dir: string, report: (s: string) => void, signal: AbortSignal) {
  if (!bridgeReady(dir))
    throw Error('Для окна ИНВИТРО запустите start.bat из папки проекта. После этого нажмите «Обновить».')
  const id = randomUUID()
  const file = path.join(dir, id)
  atomic(file + '.request', { created: Date.now() })
  try {
    const until = Date.now() + 22 * 60 * 1000
    while (Date.now() < until && !signal.aborted) {
      if (fs.existsSync(file + '.result')) {
        const response = JSON.parse(fs.readFileSync(file + '.result', 'utf8'))
        if (response.error) throw Error(String(response.error).slice(0, 400))
        return response.rows
      }
      if (!bridgeReady(dir)) throw Error('Связь с окном ИНВИТРО потеряна. Повторно запустите start.bat.')
      if (fs.existsSync(file + '.status'))
        report(String(JSON.parse(fs.readFileSync(file + '.status', 'utf8'))).slice(0, 300))
      await delay(500)
    }
    throw Error('Ожидание окна ИНВИТРО завершено')
  } finally {
    for (const suffix of ['.request', '.status', '.result']) fs.rmSync(file + suffix, { force: true })
  }
}
