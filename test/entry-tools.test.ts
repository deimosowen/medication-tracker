import { strict as assert } from 'node:assert'
import test from 'node:test'
import { entryBalances, physicalDose, recentAmounts } from '../shared/entry-tools.js'
import { type Db, type Entry, type Kind, emptyDb, newEntry } from '../shared/model.js'
import { stockInfo } from '../shared/stock.js'

const yesterday = '2026-01-31'
const at = '2026-02-01'
const tomorrow = '2026-02-02'

function sample(): Db {
  const db = emptyDb(yesterday)
  db.drugs.push({
    id: 'a',
    name: 'Пример',
    color: 0,
    form: 'injection',
    unit: 'мг',
    aliases: [],
    archived: false,
    note: '',
  })
  return db
}
function addLot(db: Db, id: string, strength: number, kind: Kind = 'vial', size = 10) {
  db.packs.push({ id, drugId: 'a', name: '', kind, size, strength, archived: false })
  db.lots.push({ id, packId: id, date: yesterday, expiry: null, note: '', count: 1, open: 0 })
  return db.lots[db.lots.length - 1]
}
function event(amount: number | null, options: Partial<Entry> = {}): Entry {
  return { ...newEntry('a', at), state: 'done', amount, ...options }
}

test('История содержит четыре последних разных количества на дату, без повторов и планов', () => {
  const past = event(2, { date: yesterday, state: 'recorded' })
  const edited = event(4)
  const last = event(3, { time: '11:00' })
  const entries = [
    event(1, { date: yesterday }),
    past,
    event(5),
    last,
    event(3, { time: '10:00' }),
    edited,
    event(8, { time: '09:45' }),
    event(6, { state: 'skipped' }),
    event(7, { state: 'planned' }),
    event(9, { drugId: 'b' }),
    event(10, { date: tomorrow }),
    event(null),
    event(0),
    event(-1),
  ]
  const copy = structuredClone(entries)
  const result = recentAmounts(entries, 'a', tomorrow, at, edited.id)
  assert.deepEqual(
    result.map((e) => e.amount),
    [3, 8, 5, 2],
  )
  assert.equal(result[0].id, last.id)
  assert.deepEqual(
    recentAmounts(entries, 'a', yesterday, at).map((e) => e.amount),
    [2, 1],
  )
  assert.deepEqual(recentAmounts(entries, 'a', '', at), [])
  assert.deepEqual(entries, copy)
})

test('Остаток до приёма учитывает одинаковое время, порядок пустых времён и ручное списание', () => {
  const db = sample()
  addLot(db, 'one', 1)
  const earlier = event(1, { debit: true })
  const second = event(2, { debit: true })
  const timed = event(3, { debit: true, time: '09:00' })
  db.entries.push(earlier, timed, second)
  db.disposals.push({ id: 'loss', lotId: 'one', date: at, quantity: 1, note: '' })
  const left = (time: string, id?: string) => entryBalances(db, 'a', at, time, at, id)[0].left.toNumber()
  assert.equal(left('', earlier.id), 10)
  assert.equal(left('', second.id), 9)
  assert.equal(left(''), 7)
  assert.equal(left('09:00', timed.id), 6)
  assert.equal(left('09:00'), 3)
  assert.equal(left('11:00', second.id), 5)
  assert.equal(left('07:00', timed.id), 6)
  assert.equal(stockInfo(db, db.drugs[0], at).total, 3)
})

test('Открытие раннего приёма не перераспределяет более поздние списания', () => {
  const db = sample()
  addLot(db, 'A', 1)
  addLot(db, 'B', 1)
  const first = event(1, { debit: true, batchId: 'B', time: '08:00' })
  db.entries.push(
    first,
    event(5, { debit: true, time: '09:00' }),
    event(10, { debit: true, batchId: 'A', time: '10:00' }),
  )
  assert.equal(stockInfo(db, db.drugs[0], at).total, 4)
  assert.deepEqual(
    entryBalances(db, 'a', at, '08:00', at, first.id).map((b) => b.left.toNumber()),
    [10, 10],
  )
  assert.deepEqual(entryBalances(db, 'a', at, '11:00', at, first.id), [])
})

test('На будущую дату учитываются текущие остатки, поступление и последний день годности', () => {
  const db = sample()
  addLot(db, 'expired', 2).expiry = at
  addLot(db, 'valid', 2).expiry = tomorrow
  addLot(db, 'later', 2).date = tomorrow
  db.entries.push(event(3, { debit: true, batchId: 'valid' }), event(7, { state: 'planned', date: tomorrow }))
  const result = entryBalances(db, 'a', tomorrow, '', at)
  assert.deepEqual(
    result.map((b) => [b.lot.id, b.left.toNumber()]),
    [['valid', 17]],
  )
  for (const date of ['', '2026-02-30', '2026-01-30'])
    assert.deepEqual(entryBalances(db, 'a', date, '', at), [])
})

test('Объём приёма исключает потери ампулы и суммирует фактические объёмы разных концентраций', () => {
  const db = sample()
  addLot(db, 'v', 10, 'vial', 1)
  addLot(db, 'a', 20, 'ampoule', 1)
  const e = event(20, { debit: true })
  db.entries.push(e)
  const s = stockInfo(db, db.drugs[0], at)
  assert.equal(s.total, 0)
  assert.equal(s.debits[1].waste, 10)
  assert.equal(physicalDose(s, e), '1,5 мл')
  assert.equal(physicalDose(s, event(5, { debit: true })), '')
  assert.equal(physicalDose(s, event(5, { date: yesterday, batchId: 'v' })), '0,5 мл')
})

test('При неоднозначной концентрации объём выводится только для известной партии', () => {
  const db = sample()
  addLot(db, 'v', 10)
  addLot(db, 'a', 20, 'ampoule').expiry = at
  const dose = (options: Partial<Entry>) => physicalDose(stockInfo(db, db.drugs[0], at), event(5, options))
  assert.equal(dose({}), '')
  assert.equal(dose({ state: 'planned' }), '')
  assert.equal(dose({ state: 'planned', batchId: 'v' }), '0,5 мл')
  assert.equal(dose({ batchId: 'a' }), '0,25 мл')
  assert.equal(dose({ state: 'planned', date: tomorrow }), '0,5 мл')
  assert.equal(dose({ state: 'planned', date: tomorrow, batchId: 'a' }), '')
  assert.equal(dose({ state: 'recorded', date: '2026-01-30' }), '')
  assert.equal(dose({ state: 'skipped', batchId: 'v' }), '')
  assert.equal(dose({ amount: null, batchId: 'v' }), '')
  db.drugs[0].unit = 'мл'
  db.packs[0].strength = 1
  assert.equal(dose({ batchId: 'v' }), '')
})

test('Части таблеток и округление с явным обозначением приближённого результата', () => {
  const db = sample()
  db.drugs[0].form = 'tablet'
  addLot(db, 't', 3, 'tablet')
  const s = stockInfo(db, db.drugs[0], at)
  assert.equal(physicalDose(s, event(1.5)), '0,5 табл.')
  assert.equal(physicalDose(s, event(1)), '≈ 0,333333 табл.')
  assert.equal(physicalDose(s, event(2)), '≈ 0,666667 табл.')
})
