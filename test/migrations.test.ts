import assert from 'node:assert/strict'
import test from 'node:test'
import { migrations, pendingMigrations } from '../server/migrations.js'

test('Migration history advances only from an exact prefix of immutable steps', () => {
  const versions = migrations.map((step) => step.version)
  assert.deepEqual(
    versions,
    versions.map((_, index) => index + 1),
  )
  assert.deepEqual(pendingMigrations([]), migrations)
  assert.deepEqual(pendingMigrations(migrations.slice(0, 1)), migrations.slice(1))
  assert.deepEqual(pendingMigrations(migrations), [])
  const first = migrations[0]
  for (const invalid of [
    [{ ...first, checksum: 'changed' }],
    [{ ...first, name: 'renamed' }],
    migrations.slice(1),
    [...migrations, { ...first, version: migrations.length + 1 }],
  ])
    assert.throws(() => pendingMigrations(invalid), /migration history/)
})
