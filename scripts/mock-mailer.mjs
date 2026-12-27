// Mounted only in the test stack. The Compose test also disables the entire network.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { makeRelay, resendSender } from './build/server/relay.js'
if (process.env.ISOLATION_FIXTURE !== 'yes') throw Error('Use an isolated test stack.')
const outbox = '/tmp/outbox'
const socket = '/run/delivery/auth.sock'
fs.writeFileSync(outbox, '', { mode: 0o600 })
const sender = resendSender(
  'test@example.invalid',
  () => 'unused',
  async (url, options) => {
    assert.equal(url, 'https://api.resend.com/emails')
    assert.equal(options.method, 'POST')
    assert.equal(options.redirect, 'error')
    const payload = JSON.parse(options.body)
    assert.deepEqual(Object.keys(payload).sort(), ['from', 'html', 'subject', 'text', 'to'])
    assert.equal(payload.to.length, 1)
    assert(payload.to[0].endsWith('@example.invalid'))
    assert(!/лекарств|препарат|анализ|диагноз|инъекци/i.test(payload.text))
    assert(!payload.text.includes(payload.to[0]))
    const code = payload.text.match(/\b[0-9]{8}\b/)?.[0]
    if (code) assert(payload.html.includes(code))
    fs.appendFileSync(outbox, JSON.stringify({ address: payload.to[0], title: payload.subject, code }) + '\n')
    return new Response('{}', { status: 200 })
  },
)
process.umask(0o077)
if (fs.existsSync(socket) && fs.lstatSync(socket).isSocket()) fs.unlinkSync(socket)
makeRelay(sender).listen(socket)
