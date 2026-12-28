import { instance } from './instance.js'
import fs from 'node:fs'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { randomBytes } from 'node:crypto'
import type { PoolClient } from 'pg'
import { z } from 'zod'
import { emptyDb } from '../shared/model.js'
import { blankProfile, defaultDashboard, dashboardSchema, profileSchema } from '../shared/preferences.js'
import { createVerifier, loginName, recoveryCode, recoveryDigest, verifierPattern } from './credentials.js'
import { pgPool, secret } from './database.js'
import { migrateSchema, verifySchema } from './migrations.js'
import { validate } from './store.js'

const legacy = process.env.LEGACY_DIR ?? '/legacy'
const oldFile = path.join(legacy, instance.legacyFile)
const access = process.env.OWNER_VERIFIER_FILE
const setup = path.join('/bootstrap', 'owner-code.txt')
const check = process.argv.includes('--verify')
const required = !!access || process.env.REQUIRE_LEGACY === 'yes'
const ownerKey = () => {
  if (!access) return null
  const hash = read(access).trim()
  if (!verifierPattern.test(hash)) throw Error('owner credential')
  return hash
}
function read(file: string) {
  const st = fs.lstatSync(file)
  if (!st.isFile() || st.size > 64 * 1024 * 1024) throw Error('invalid source')
  return fs.readFileSync(file, 'utf8')
}
function settings<T>(name: string, shape: z.ZodType<T>, initial: T) {
  const file = path.join(legacy, name + '.json')
  if (!fs.existsSync(file)) return { rev: 0, value: initial }
  const value = JSON.parse(read(file))
  const parsed = z.strictObject({ rev: z.number().int().positive(), value: shape }).parse(value)
  if (!isDeepStrictEqual(parsed, value)) throw Error('settings conversion')
  return parsed
}
async function ownerAccess() {
  const existing = ownerKey()
  if (existing) return { verifier: existing, recovery: null }
  const code = fs.existsSync(setup) ? read(setup).trim() : recoveryCode()
  if (!/^[a-zA-Z0-9_-]{32}$/.test(code)) throw Error('setup')
  if (!fs.existsSync(setup)) fs.writeFileSync(setup, code + '\n', { mode: 0o600, flag: 'wx', flush: true })
  return {
    verifier: await createVerifier(randomBytes(32).toString('base64url')),
    recovery: recoveryDigest(code),
  }
}

async function provision(c: PoolClient) {
  for (const [roleName, keyPath] of [
    ['journal_app', '/run/db-access/key'],
    ['journal_auth', '/run/db-access/auth'],
  ] as const) {
    const role = (
      await c.query(
        'SELECT rolname,rolsuper,rolbypassrls,rolcreaterole,rolcreatedb,rolreplication FROM pg_roles WHERE rolname=$1',
        [roleName],
      )
    ).rows[0]
    if (
      role &&
      (role.rolsuper || role.rolbypassrls || role.rolcreaterole || role.rolcreatedb || role.rolreplication)
    )
      throw Error('role')
    if (!role)
      await c.query(
        `CREATE ROLE ${roleName} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS`,
      )
    await c.query("SELECT set_config('journal.provisioning',$1,true)", [secret(keyPath)])
    await c.query(`DO $block$ BEGIN
   EXECUTE format('ALTER ROLE ${roleName} PASSWORD %L',current_setting('journal.provisioning'));
   END $block$`)
  }
}
async function migrate(c: PoolClient) {
  await c.query('SELECT pg_advisory_xact_lock(426021,1)')
  if (check) await verifySchema(c)
  else {
    await provision(c)
    await migrateSchema(c)
  }
  // This version identifies the owner installation format, independent of SQL migrations.
  const existing = (await c.query('SELECT version,owner_id FROM journal.installation')).rows
  if (existing.length > 1 || (existing.length && existing[0].version !== 1)) throw Error('version')
  if (existing.length && !check) {
    const row = (
      await c.query(
        `SELECT count(*)::int AS n FROM journal.accounts a JOIN journal.documents d ON d.uid=a.id
      WHERE is_owner AND a.id=$1`,
        [existing[0].owner_id],
      )
    ).rows[0]
    if (row.n !== 3) throw Error('incomplete')
    console.log('Database initialized previously. No user data replaced.')
    return
  }
  if (check && !existing.length) throw Error('not initialized')
  if (required && !fs.existsSync(oldFile)) throw Error('missing source')
  const source = fs.existsSync(oldFile) ? JSON.parse(read(oldFile)) : emptyDb()
  const records = validate(source)
  if (!isDeepStrictEqual(source, records)) throw Error('journal conversion')
  const profile = settings('profile', profileSchema, blankProfile)
  const overview = settings('overview', dashboardSchema, defaultDashboard)
  const login = loginName(profile.value.email) || 'owner'
  let id: string
  if (check) id = existing[0].owner_id
  else {
    const { verifier, recovery } = await ownerAccess()
    id = (
      await c.query(
        `INSERT INTO journal.accounts(login,verifier,recovery_digest,is_owner)
      VALUES($1,$2,$3,true) RETURNING id`,
        [login, verifier, recovery],
      )
    ).rows[0].id
    await c.query('INSERT INTO journal.installation(version,owner_id) VALUES(1,$1)', [id])
  }
  const account = (
    await c.query('SELECT login,verifier,recovery_digest,is_owner FROM journal.accounts WHERE id=$1', [id])
  ).rows[0]
  if (!account?.is_owner || account.login !== login || (access && account.verifier !== ownerKey()))
    throw Error('owner mismatch')
  if (!access && account.recovery_digest !== recoveryDigest(read(setup))) throw Error('setup mismatch')
  const docs = { journal: { rev: records.rev, value: records }, profile, overview }
  for (const [kind, { rev, value }] of Object.entries(docs)) {
    if (!check)
      await c.query('INSERT INTO journal.documents(uid,kind,rev,body) VALUES($1,$2,$3,$4)', [
        id,
        kind,
        rev,
        value,
      ])
    const copy = (
      await c.query('SELECT rev,body FROM journal.documents WHERE uid=$1 AND kind=$2', [id, kind])
    ).rows[0]
    if (!copy || Number(copy.rev) !== rev) throw Error('document version')
    // New installations receive their own creation timestamp.
    if (kind === 'journal' && !fs.existsSync(oldFile) && check) records.createdAt = copy.body.createdAt
    if (!isDeepStrictEqual(copy.body, value)) throw Error('document mismatch')
  }
  const dir = path.join(legacy, 'backups')
  const names = fs.existsSync(dir) ? fs.readdirSync(dir).filter((p) => p.endsWith('.json')) : []
  for (const name of names) {
    const record = JSON.parse(read(path.join(dir, name)))
    const key = 'legacy/' + name
    if (!check)
      await c.query('INSERT INTO journal.snapshots(uid,label,body) VALUES($1,$2,$3)', [id, key, record])
    const copy = (await c.query('SELECT body FROM journal.snapshots WHERE uid=$1 AND label=$2', [id, key]))
      .rows[0]
    if (!copy || !isDeepStrictEqual(copy.body, record)) throw Error('snapshot mismatch')
  }
  const backups = (
    await c.query("SELECT count(*)::int AS n FROM journal.snapshots WHERE uid=$1 AND label LIKE 'legacy/%'", [
      id,
    ])
  ).rows[0]
  if (backups.n !== names.length) throw Error('snapshot count')
  console.log('Verified owner credential, journal, profile, dashboard and all historical backups.')
  console.log(
    profile.value.email ? 'Owner identifier uses profile email.' : 'Owner identifier uses reserved fallback.',
  )
}
async function main() {
  const pool = pgPool('provision')
  try {
    const client = await pool.connect()
    try {
      await client.query(check ? 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY' : 'BEGIN')
      await migrate(client)
      if (!check && process.env.JOURNAL_MAIL_REQUIRED === 'yes') {
        await client.query('UPDATE journal.installation SET require_email=true WHERE NOT require_email')
        console.log('Verified email required for new registrations.')
      }
      await client.query('COMMIT')
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {})
      throw error
    } finally {
      client.release()
    }
  } finally {
    await pool.end()
  }
}
main().catch((e) => {
  // Do not log query parameters, values, names or PG error details.
  const safe =
    e instanceof Error &&
    /^(owner credential|invalid source|settings conversion|setup|role|version|migration history|incomplete|not initialized|missing source|journal conversion|owner mismatch|setup mismatch|document version|document mismatch|snapshot mismatch|snapshot count)$/.test(
      e.message,
    )
      ? e.message
      : 'database'
  console.error(
    'Migration failed.',
    safe,
    /^[A-Z0-9_]{2,20}$/.test(e?.code) ? e.code : '',
    e?.name === 'ZodError' ? 'validation' : '',
  )
  process.exitCode = 1
})
