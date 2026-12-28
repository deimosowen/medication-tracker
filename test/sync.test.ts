import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { IncomingMessage, ServerResponse } from 'node:http'
import { Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { setImmediate } from 'node:timers/promises'
import type { DataStore } from '../server/database.js'
import { integrationRoute } from '../server/integration-routes.js'
import { createSync } from '../server/sync.js'
import type { SyncStatus } from '../shared/contracts.js'
import { emptyDb } from '../shared/model.js'

function store(rev: number): DataStore {
  const data = { ...emptyDb('2024-01-01'), rev }
  return {
    read: async () => data,
    status: async () => ({ rev: data.rev, lastSync: data.lastSync }),
    async commit(expected, change, reason) {
      assert.equal(expected, null)
      assert.equal(reason, 'sync')
      change(data)
      data.rev++
      return data
    },
    preference: async () => assert.fail(),
    savePreference: async () => assert.fail(),
  }
}

// Issue a real route call with an in-memory response sink and no external connection.
async function request(
  sync: ReturnType<typeof createSync>,
  data: DataStore,
  method: 'GET' | 'POST',
  owner: boolean,
  path = '/api/sync',
  remote = false,
) {
  const socket = new Socket()
  const req = new IncomingMessage(socket)
  req.method = method
  const res = new ServerResponse(req)
  const reply: { status?: number; body?: unknown } = {}
  try {
    await integrationRoute(
      {
        store: data,
        req,
        res,
        path,
        owner,
        url: new URL(path, 'http://localhost'),
        send: (_res, status, body) => Object.assign(reply, { status, body }),
      },
      sync,
      null,
      remote,
    )
  } finally {
    socket.destroy()
  }
  return reply
}

const bridge = join(tmpdir(), randomUUID())
const idle: SyncStatus = {
  running: false,
  ready: false,
  docker: true,
  rev: 7,
  lastSync: null,
  message: '',
  error: '',
  result: null,
}

test('Sync GET and POST share the entire contract before the first poll, and only the owner sees progress', async () => {
  let complete!: (value: unknown) => void
  const result = new Promise((resolve) => {
    complete = resolve
  })
  let starts = 0
  const sync = createSync(bridge, false, async (_dir, report) => {
    starts++
    report('progress')
    return result
  })
  const a = store(7),
    b = store(2)
  assert.deepEqual(await request(sync, a, 'GET', true), { status: 200, body: idle })
  const running: SyncStatus = { ...idle, running: true, message: 'progress' }
  assert.deepEqual(await request(sync, a, 'POST', true), { status: 202, body: running })
  assert.deepEqual(await request(sync, a, 'GET', true), { status: 200, body: running })
  assert.deepEqual(await request(sync, a, 'POST', true), { status: 202, body: running })
  assert.equal(starts, 1)
  assert.deepEqual(await request(sync, b, 'GET', false), { status: 200, body: { ...idle, rev: 2 } })
  for (const path of ['/api/sync', '/api/cancel', '/api/invitro/open', '/api/insights']) {
    await assert.rejects(request(sync, b, 'POST', false, path), { status: 403 })
  }
  complete([{ time: '2024-01-02T09:00', inz: 'test', code: 'test', value: '1' }])
  await setImmediate()
  const finished = await sync.status(a, true)
  assert.equal(finished.running, false)
  assert.ok(finished.lastSync)
  assert.equal(finished.rev, 8)
  assert.deepEqual(finished.result, { added: 1, updated: 0, same: 0, total: 1 })
  assert.deepEqual(await sync.status(b, false), { ...idle, rev: 2 })
})

test('Owner access, remote availability, busy viewer and cancellation are enforced', async () => {
  const data = store(7)
  const remote = createSync(bridge, true)
  await assert.rejects(request(remote, data, 'POST', true, '/api/insights', true), { status: 403 })
  await assert.rejects(request(remote, data, 'POST', true, '/api/sync', true), { status: 503 })
  const local = createSync(
    bridge,
    false,
    async (_dir, _report, signal) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(Error('aborted')), { once: true })
      }),
  )
  await assert.rejects(local.start(data, { busy: () => true }), { status: 409 })
  assert.equal(local.running(), false)
  await request(local, data, 'POST', true)
  assert.equal(local.running(), true)
  assert.deepEqual(await request(local, data, 'POST', true, '/api/cancel'), {
    status: 200,
    body: { ok: true },
  })
  await setImmediate()
  const status = await local.status(data, true)
  assert.equal(status.running, false)
  assert.ok(status.error)
  assert.equal(status.rev, 7)
  assert.deepEqual(await local.status(data, false), idle)
})
