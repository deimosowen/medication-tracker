import fs from 'node:fs'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { createApplication } from './application.js'
import { Database } from './database.js'

const port = Number(process.env.PORT ?? 4318)
const socket = process.env.MEDLOG_SOCKET
const origin = process.env.MEDLOG_ORIGIN
const remote = socket !== undefined || origin !== undefined || process.env.MEDLOG_PASSWORD_FILE !== undefined
const bridge = remote ? process.env.INVITRO_BRIDGE : process.env.BRIDGE_DIR
if (
  remote &&
  (!socket ||
    !origin ||
    !origin.startsWith('https://') ||
    !path.isAbsolute(socket) ||
    process.env.BRIDGE_DIR ||
    process.env.MEDLOG_PASSWORD_FILE)
)
  throw Error('Для публикации нужен отдельный сокет и адрес HTTPS. Используйте конфигурацию PostgreSQL.')
if (bridge && !path.isAbsolute(bridge)) throw Error('Проверьте путь подключения.')
if (!process.env.JOURNAL_PG_SOCKET)
  throw Error('Запустите Docker Compose. Журналу необходима база PostgreSQL.')

process.umask(0o077)
const db = new Database()
for (let attempt = 0; ; attempt++) {
  try {
    await db.ready()
    break
  } catch {
    if (attempt >= 25) throw Error('База не готова или изоляция данных не включена.')
    await delay(1000)
  }
}
const mailSocket = process.env.JOURNAL_MAIL_SOCKET
if ((await db.mailEnabled()) !== !!mailSocket)
  throw Error('Проверьте режим подтверждения адреса электронной почты.')
const { app, stop } = createApplication({ port, origin, bridge, db, mailSocket })
app.on('error', () => {
  console.error('Не удалось запустить журнал. Проверьте адрес и права доступа.')
  process.exitCode = 1
})
if (socket) {
  // The hosted service owns its dedicated socket directory exclusively.
  if (fs.existsSync(socket)) {
    if (!fs.lstatSync(socket).isSocket()) throw Error('Проверьте путь сокета.')
    fs.unlinkSync(socket)
  }
  app.listen(socket, () => {
    fs.chmodSync(socket, 0o600)
    console.log('Защищённый журнал запущен')
  })
} else {
  app.listen(port, process.env.JOURNAL_CONTAINER === '1' ? '0.0.0.0' : '127.0.0.1', () =>
    console.log('Журнал запущен'),
  )
}
app.once('close', () => void db.close())
for (const event of ['SIGINT', 'SIGTERM']) process.once(event, stop)
