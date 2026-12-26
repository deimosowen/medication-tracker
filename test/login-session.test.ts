import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { createServer, type IncomingMessage } from 'node:http'
import { once } from 'node:events'
import WebSocket from 'ws'
import { loginSession } from '../server/login-session.js'
import { atomic } from '../server/bridge.js'
test('Вход в ИНВИТРО принадлежит одной сессии, экран недоступен до готовности, а при выходе окно закрывается', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'portal-'))
  const server = createServer()
  const one = {},
    two = {}
  let valid = true
  const viewer = loginSession(server, dir, (req) =>
    valid ? (req.headers.cookie === 'a' ? one : req.headers.cookie === 'b' ? two : null) : null,
  )
  t.after(() => {
    viewer.stop()
    server.close()
    fs.rmSync(dir, { recursive: true, force: true })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const addr = server.address()
  assert.ok(addr && typeof addr !== 'string')
  const url = 'ws://127.0.0.1:' + addr.port + '/api/invitro/display'
  async function denied(cookie: string) {
    const ws = new WebSocket(url, { headers: { cookie } })
    const [, reply] = await once(ws, 'unexpected-response')
    assert.equal(reply.statusCode, 403)
    reply.resume()
  }
  const act = (who: string, what: string, busy = false) =>
    viewer.handle({ headers: { cookie: who } } as IncomingMessage, what, busy)
  atomic(path.join(dir, 'ready'), 1)
  await denied('a')
  assert.throws(() => act('unknown', 'open'))
  assert.throws(() => act('a', 'open', true))
  assert.equal(act('a', 'open').state, 'starting')
  assert.throws(() => act('b', 'open'))
  await denied('a')
  const job = path.join(
    dir,
    fs.readdirSync(dir).find((s) => s.endsWith('.login'))!,
  )
  atomic(job + '-ready', 1)
  assert.equal(act('a', 'status').state, 'ready')
  await denied('b')
  await denied('unknown')
  atomic(job + '-result', { ok: true })
  assert.equal(act('a', 'status').state, 'complete')
  assert.equal(fs.existsSync(job), false)
  await denied('a')
  act('b', 'open')
  valid = false
  assert.throws(() => act('b', 'status'))
  assert.equal(viewer.busy(), false)
  assert.deepEqual(fs.readdirSync(dir), ['ready'])
})
