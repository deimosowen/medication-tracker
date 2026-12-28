import assert from 'node:assert/strict'
import { pgPool } from './build/server/database.js'
import { migrations, migrateSchema, verifySchema } from './build/server/migrations.js'
import { setupSchema, runtimeSchema } from './build/server/schema.js'

// Piped only into the isolated PostgreSQL test project, before first boot.
// Nothing is committed, including the temporary roles and synthetic data.
if (process.env.ISOLATION_FIXTURE !== 'yes') throw Error('A disposable Compose fixture is required.')
const pool = pgPool('provision')
const client = await pool.connect()
const sql = (statement, values) => client.query(statement, values)
const rows = async (statement) => (await sql(statement)).rows
const data = async () => ({
  accounts: await rows('SELECT id,login,verifier,recovery_digest,is_owner,created_at FROM journal.accounts'),
  owner: await rows('SELECT version,owner_id,created_at FROM journal.installation'),
  docs: await rows('SELECT * FROM journal.documents ORDER BY kind'),
  sessions: await rows('SELECT * FROM journal.sessions'),
  backups: await rows('SELECT * FROM journal.snapshots'),
})
const history = () => rows('SELECT * FROM journal.schema_migrations ORDER BY version')
try {
  await sql('BEGIN')
  await sql('SELECT pg_advisory_xact_lock(426021,1)')
  assert.deepEqual(await rows("SELECT 1 FROM pg_namespace WHERE nspname='journal'"), [])
  await sql('CREATE ROLE journal_app NOLOGIN; CREATE ROLE journal_auth NOLOGIN')
  await sql(setupSchema)
  await sql(migrations[0].sql)
  await sql(`
    INSERT INTO journal.accounts(login,verifier,is_owner) VALUES ('migration-test','fixture',true);
    INSERT INTO journal.installation(version,owner_id) SELECT 1,id FROM journal.accounts;
    INSERT INTO journal.sessions(uid,digest) SELECT id,repeat('a',64) FROM journal.accounts;
    INSERT INTO journal.documents(uid,kind,rev,body)
      SELECT id,kind,7,jsonb_build_object('sample',kind) FROM journal.accounts
      CROSS JOIN (VALUES('journal'),('profile'),('overview')) t(kind);
    INSERT INTO journal.snapshots(uid,label,body) SELECT id,'sample','{"original":true}' FROM journal.accounts;
  `)
  const before = await data()
  const versions = migrations.map(({ version }) => version)
  for (const prior of ['untracked', 'v1', 'untracked with email']) {
    await sql('SAVEPOINT baseline')
    if (prior === 'v1') {
      const { version, name, checksum } = migrations[0]
      await sql('INSERT INTO journal.schema_migrations(version,name,checksum) VALUES($1,$2,$3)', [
        version,
        name,
        checksum,
      ])
    } else {
      if (prior === 'untracked with email') {
        await sql(migrations[1].sql)
        await sql(runtimeSchema)
        await sql(
          "UPDATE journal.accounts SET verified_email='sample@example.invalid',email_verified_at=now()",
        )
        await sql('UPDATE journal.installation SET require_email=true')
      }
      // The old release had no migration tracking at all.
      await sql('DROP TABLE journal.schema_migrations')
    }
    assert.deepEqual(await migrateSchema(client), prior === 'v1' ? versions.slice(1) : versions)
    await verifySchema(client)
    const first = await history()
    assert.deepEqual(
      first.map((row) => row.version),
      versions,
    )
    assert.deepEqual(await data(), before)
    assert.deepEqual(await migrateSchema(client), [])
    assert.deepEqual(await history(), first)
    assert.deepEqual(await data(), before)
    const mail = prior === 'untracked with email'
    assert.deepEqual(
      await rows('SELECT verified_email,require_email FROM journal.accounts CROSS JOIN journal.installation'),
      [{ verified_email: mail ? 'sample@example.invalid' : null, require_email: mail }],
    )
    await sql('ROLLBACK TO SAVEPOINT baseline')
  }
  console.log(
    'OK: legacy installs, v1 upgrade, repeat run, owner, records, sessions and snapshots preserved.',
  )
} finally {
  try {
    await sql('ROLLBACK')
  } finally {
    client.release()
    await pool.end()
  }
}
