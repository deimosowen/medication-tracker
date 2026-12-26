import fs from 'node:fs'
import path from 'node:path'
fs.mkdirSync('.tmp', { recursive: true })
const dir = fs.mkdtempSync(path.resolve('.tmp/ui-'))
process.env.DATA_DIR = path.join(dir, 'store')
process.env.PORT = '45491'
process.env.BRIDGE_DIR = path.join(dir, 'disabled-bridge')
await import('../server/main.js')
