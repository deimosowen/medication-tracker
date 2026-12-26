import { collectCabinet } from '../server/cabinet.js'
import fs from 'node:fs'
import path from 'node:path'
const dir = path.resolve('data')
const out = path.join(dir, 'cabinet-pending.json')
try {
  const rows = await collectCabinet(dir, (msg) => console.log(msg))
  const allowed = [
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
  const result = rows.map((r) => Object.fromEntries(allowed.map((k) => [k, r?.[k]])))
  fs.writeFileSync(out, JSON.stringify(result), { flag: 'wx' })
  console.log('Получено строк:', result.length)
} catch (e) {
  console.error(e instanceof Error ? e.message : 'Сбой соединения')
  process.exitCode = 1
}
