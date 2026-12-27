import fs from 'node:fs'
import { makeRelay, resendSender } from './relay.js'

process.umask(0o077)
const socket = '/run/delivery/auth.sock'
function key() {
  const file = '/run/provider/resend.key'
  const info = fs.lstatSync(file)
  if (!info.isFile() || info.size > 1024) throw Error('Проверьте файл доступа.')
  const secret = fs.readFileSync(file, 'utf8').trim()
  if (!/^re_[a-zA-Z0-9_-]{15,200}$/.test(secret)) throw Error('Проверьте ключ отправки.')
  return secret
}
key()
const server = makeRelay(resendSender(process.env.JOURNAL_SENDER ?? '', key))
if (fs.existsSync(socket)) {
  if (!fs.lstatSync(socket).isSocket()) throw Error('Проверьте путь сокета.')
  fs.unlinkSync(socket)
}
server.listen(socket, () => fs.chmodSync(socket, 0o600))
for (const event of ['SIGINT', 'SIGTERM']) process.once(event, () => server.close())
