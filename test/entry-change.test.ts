import { strict as assert } from 'node:assert'
import test from 'node:test'
import { buildEntryChange, followingPlans } from '../shared/entry-change.js'
import { type Entry, newEntry } from '../shared/model.js'

const injection = { id: 'a', form: 'injection' } as const
const tablet = { id: 'b', form: 'tablet' } as const
const values = {
  time: '10:15',
  amount: 2,
  state: 'planned',
  debit: false,
  site: 'Правая сторона',
  note: 'Пример',
  batchId: 'lot',
} as const

function sample(date: string, extra: Partial<Entry> = {}): Entry {
  return { ...newEntry(injection.id, date), ...values, series: 'days', ...extra }
}

test('Смена инъекции на таблетку очищает место во всей выбранной серии, отмена сохраняет исходные поля', () => {
  const row = sample('2026-03-03', { originalDate: '2026-03-01', sourceKey: 'row-1' })
  const future = sample('2026-03-05', { amount: 3, time: '09:00', site: 'Левая сторона' })
  const entries = [
    row,
    sample('2026-03-03', { time: '18:30' }),
    sample('2026-03-02'),
    sample('2026-03-04', { state: 'skipped' }),
    sample('2026-03-04', { state: 'done' }),
    sample('2026-03-04', { series: 'other' }),
    future,
  ]
  const copy = structuredClone(entries)
  assert.deepEqual(followingPlans(entries, row), [future])
  assert.deepEqual(followingPlans(entries, { ...row, series: null }), [])
  const { change, reverse, count } = buildEntryChange(
    { kind: 'edit', row, date: '2026-03-04', following: entries },
    tablet,
    { ...values, amount: 1, batchId: null },
  )
  assert.equal(count, 2)
  assert.deepEqual(change.put?.entries, [
    { ...row, drugId: 'b', date: '2026-03-04', amount: 1, batchId: null, site: '' },
    { ...future, drugId: 'b', amount: 1, time: values.time, batchId: null, site: '' },
  ])
  assert.deepEqual(reverse, { put: { entries: [row, future] } })
  assert.deepEqual(entries, copy)
})

test('Одиночный пропуск или выполнение не меняет продолжение серии', () => {
  const row = sample('2026-03-03')
  const target = { kind: 'edit' as const, row, date: row.date, following: [sample('2026-03-07')] }
  for (const state of ['skipped', 'done'] as const) {
    const { change, reverse, count } = buildEntryChange(target, injection, { ...values, state, debit: true })
    assert.equal(count, 1)
    assert.deepEqual(change.put?.entries, [
      { ...row, state, debit: state === 'done', batchId: state === 'done' ? 'lot' : null },
    ])
    assert.deepEqual(reverse, { put: { entries: [row] } })
  }
})

test('Новая серия получает общий идентификатор и отменяется по идентификаторам созданных записей', () => {
  const rows = ['2026-03-01', '2026-03-03'].map((day) => newEntry('a', day))
  const copy = structuredClone(rows)
  const target = { kind: 'create' as const, rows, series: 'days' }
  const result = buildEntryChange(target, injection, values)
  assert.deepEqual(result, buildEntryChange(target, injection, values))
  assert.deepEqual(
    result.change.put?.entries,
    rows.map((row) => ({ ...row, ...values, series: 'days' })),
  )
  assert.deepEqual(result.reverse, { remove: { entries: rows.map((row) => row.id) } })
  assert.deepEqual(rows, copy)
})
