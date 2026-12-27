import assert from 'node:assert/strict'
import { randomUUID, randomBytes } from 'node:crypto'
import { Database, pgPool } from './build/server/database.js'
import { createVerifier } from './build/server/credentials.js'

// This file is piped into the isolated test container, never into a live database.
if (process.env.ISOLATION_FIXTURE !== 'yes') throw Error('Use the disposable Compose test stack.')
const db = new Database()
const auth = pgPool('auth')
const token = () => randomBytes(32).toString('hex')
const make = async () => {
  const v = await createVerifier(token())
  const uid = await db.register('test-' + randomUUID(), v)
  assert(uid)
  const digest = token()
  assert(await db.start(uid, v, digest))
  const user = await db.session(digest, true)
  assert(user && !user.owner && user.id === uid)
  return { ...user, digest }
}
try {
  await db.ready()
  const a = await make(),
    b = await make()
  const storeA = db.forUser(a),
    storeB = db.forUser(b)
  await storeA.commit(0, () => {})
  await storeB.commit(0, () => {})
  const queryCount = async (c, table) =>
    Number((await c.query('SELECT count(*) n FROM journal.' + table)).rows[0].n)
  const client = await db.pool.connect()
  try {
    for (const tbl of ['accounts', 'sessions', 'installation'])
      await assert.rejects(queryCount(client, tbl), { code: '42501' })
    for (const tbl of ['documents', 'snapshots'])
      await assert.rejects(queryCount(auth, tbl), { code: '42501' })
    await assert.rejects(client.query('SELECT * FROM journal.credentials($1)', [a.login]), { code: '42501' })
    for (const who of [a, b, a]) {
      for (const tbl of ['documents', 'snapshots']) assert.equal(await queryCount(client, tbl), 0)
      await client.query('BEGIN')
      await client.query("SELECT set_config('journal.session',$1,true)", [who.digest])
      assert.equal(await queryCount(client, 'documents'), 3)
      assert.equal(await queryCount(client, 'snapshots'), 1)
      const other = who === a ? b : a
      for (const tbl of ['documents', 'snapshots']) {
        const result = await client.query('SELECT uid FROM journal.' + tbl)
        assert(result.rows.every((r) => r.uid === who.id))
      }
      const otherWrite = await client.query('UPDATE journal.documents SET rev=rev+1 WHERE uid=$1', [other.id])
      assert.equal(otherWrite.rowCount, 0)
      await client.query('COMMIT')
      await client.query('BEGIN')
      await client.query("SELECT set_config('journal.session',$1,true)", [who.digest])
      await assert.rejects(
        client.query("INSERT INTO journal.snapshots(uid,label,body) VALUES($1,'blocked','{}'::jsonb)", [
          other.id,
        ]),
        { code: '42501' },
      )
      await client.query('ROLLBACK')
    }
  } finally {
    client.release()
  }
  await assert.rejects(db.forUser({ ...a, id: b.id }).read(), { status: 401 })
  for (let i = 1; i <= 32; i++) await storeA.commit(i, () => {}, 'restore')
  const c = await db.pool.connect()
  try {
    await c.query('BEGIN')
    await c.query("SELECT set_config('journal.session',$1,true)", [a.digest])
    assert.equal(await queryCount(c, 'snapshots'), 30)
    await c.query('ROLLBACK')
  } finally {
    c.release()
  }
  await db.end(a.digest)
  await assert.rejects(storeA.read(), { status: 401 })
  assert.equal((await storeB.read()).rev, 1)
  await db.end(b.digest)
  console.log(
    'OK: independent roles, RLS reads, writes, transaction reset, snapshot retention, session revocation.',
  )
} finally {
  await Promise.all([db.close(), auth.end()])
}
