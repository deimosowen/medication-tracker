import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { Database, pgPool } from './build/server/database.js'
import { createVerifier } from './build/server/credentials.js'
import { mailService } from './build/server/mail.js'
if (process.env.ISOLATION_FIXTURE !== 'yes') throw Error('Use an isolated test stack.')
const db = new Database()
const auth = pgPool('auth')
const random = () => randomBytes(24).toString('hex')
const addr = () => random() + '@example.invalid'
const create = () => createVerifier(random())
const channel = []
const mail = mailService(db, async (payload) => {
  if (payload) channel.push(payload)
  return true
})
try {
  await db.ready()
  assert.equal(await db.mailEnabled(), true)
  for (const table of ['mail_limits', 'email_requests']) {
    for (const p of [auth, db.pool])
      await assert.rejects(p.query('SELECT count(*) FROM journal.' + table), { code: '42501' })
  }
  const password = await create(),
    next = await create()
  assert.equal(await db.register('legacy-' + random().slice(0, 8), password), null)
  const email = addr()
  const { ticket } = await mail.issue('signup', email)
  const code = channel.at(-1).code
  await mail.issue('signup', email)
  assert.equal(channel.length, 1)
  assert.equal(await db.credentials(email), null)
  const signup = () => mail.confirm('signup', ticket, code, undefined, password)
  const results = await Promise.all([signup(), signup()])
  assert.equal(results.filter(Boolean).length, 1)
  const id = results.find(Boolean)
  const session = randomBytes(32).toString('hex'),
    second = randomBytes(32).toString('hex')
  assert(await db.start(id, password, session))
  assert(await db.start(id, password, second))
  const change = addr()
  const binding = await mail.issue('bind', change, session, password)
  const bindCode = channel.at(-1).code
  assert.equal(await mail.confirm('bind', binding.ticket, bindCode, second), null)
  const reset = await mail.issue('reset', email)
  const resetCode = channel.at(-1).code
  assert.equal(await mail.confirm('bind', binding.ticket, bindCode, session), id)
  assert.equal(await db.verifiedEmail(session), change)
  assert.equal(await db.session(second, false), null)
  assert.equal(await mail.confirm('reset', reset.ticket, resetCode, undefined, next), null)
  assert.equal(await db.credentials(email), null)
  const newer = await mail.issue('reset', change)
  const newCode = channel.at(-1).code
  assert(await db.edit(session, password, 'password', next))
  assert.equal(await mail.confirm('reset', newer.ticket, newCode, undefined, password), null)
  const lock = await mail.issue('signup', addr())
  const correct = channel.at(-1).code,
    wrong = correct === '00000000' ? '11111111' : '00000000'
  for (let i = 0; i < 5; i++)
    assert.equal(await mail.confirm('signup', lock.ticket, wrong, undefined, password), null)
  assert.equal(await mail.confirm('signup', lock.ticket, correct, undefined, password), null)
  console.log(
    'OK: restricted email tables, legacy bypass blocked, single use under concurrency, only initiating session may bind, obsolete reset codes revoked, five-attempt limit.',
  )
} finally {
  await Promise.all([db.close(), auth.end()])
}
