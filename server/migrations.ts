import { createHash } from 'node:crypto'
import type { PoolClient } from 'pg'
import { journalTables, runtimeSchema, setupSchema } from './schema.js'
import { mailTables } from './mail-schema.js'

export type MigrationRecord = { version: number; name: string; checksum: string }

// Append only. The first two entries can also adopt untracked databases
// created before this ledger, with or without the email features.
export const migrations = [
  { version: 1, name: 'journal', sql: journalTables },
  { version: 2, name: 'email', sql: mailTables },
].map((step) => ({
  ...step,
  checksum: createHash('sha256').update(step.sql.replaceAll('\r\n', '\n')).digest('hex'),
}))

export function pendingMigrations(applied: MigrationRecord[]) {
  // Only an exact prefix of this release is safe to advance.
  for (const [index, row] of applied.entries()) {
    const expected = migrations[index]
    if (
      !expected ||
      row.version !== expected.version ||
      row.name !== expected.name ||
      row.checksum !== expected.checksum
    )
      throw Error('migration history')
  }
  return migrations.slice(applied.length)
}

async function pending(client: PoolClient) {
  const { rows } = await client.query<MigrationRecord>(
    'SELECT version,name,checksum FROM journal.schema_migrations ORDER BY version',
  )
  return pendingMigrations(rows)
}

export async function verifySchema(client: PoolClient) {
  if ((await pending(client)).length) throw Error('migration history')
}

// The caller holds the installation advisory lock inside the provisioning
// transaction. A failed step rolls back both the SQL and the history record.
export async function migrateSchema(client: PoolClient) {
  await client.query(setupSchema)
  const steps = await pending(client)
  for (const { version, name, checksum, sql } of steps) {
    await client.query(sql)
    await client.query('INSERT INTO journal.schema_migrations(version,name,checksum) VALUES($1,$2,$3)', [
      version,
      name,
      checksum,
    ])
  }
  await client.query(runtimeSchema)
  return steps.map((step) => step.version)
}
