import test from 'node:test'
import { strict as assert } from 'node:assert'
import { type Db, type Entry, type Kind, type Pack, emptyDb, newEntry, parseNumber } from '../shared/model.js'
import { consume, contents, ledger, project, scenario, stockInfo } from '../shared/stock.js'
import { changeDb, validate } from '../server/store.js'
import { datesFor, firstOfMonth, firstOfWeek, plusDays, validDay } from '../shared/dates.js'

const now = '2026-03-01'
function sample(): Db {
  const db = emptyDb(now)
  db.drugs = [
    { id: 'd', name: 'А', form: 'injection', unit: 'мг', aliases: [], color: 0, note: '', archived: false },
  ]
  return db
}
function lot(
  db: Db,
  kind: Kind,
  count: number,
  size: number,
  strength: number,
  open = 0,
  expiry: string | null = null,
  date = now,
) {
  const id = String(db.packs.length)
  const p: Pack = { id: 'p' + id, name: '', kind, size, strength, drugId: 'd', archived: false }
  db.packs.push(p)
  db.lots.push({ id: 'l' + id, packId: p.id, date, expiry, count, open, note: '' })
  return db.lots.at(-1)!
}
function entry(
  db: Db,
  amount: number | null,
  state: Entry['state'] = 'planned',
  date = now,
  debit = state === 'done',
) {
  const e = { ...newEntry('d', date), amount, state, debit }
  db.entries.push(e)
  return e
}
test('Проверка календарных дат, пограничных значений и запятой', () => {
  assert.equal(validDay('2026-02-29'), false)
  assert.equal(validDay('2024-02-29'), true)
  assert.equal(plusDays('2026-12-31', 1), '2027-01-01')
  assert.equal(firstOfWeek(now), '2026-02-23')
  assert.equal(firstOfMonth(now, -1), '2026-02-01')
  assert.equal(parseNumber('0,125'), 0.125)
  assert.equal(parseNumber('0.00005'), 0.00005)
  for (const s of ['1,3.0', '1мл', 'NaN', '0xf', '', '1e3', '1 2']) assert.equal(parseNumber(s), null)
})
test('Серии учитывают границы месяца, високосную дату и интервалы', () => {
  const base = { from: '2024-02-28', until: '2024-03-05', interval: 2, weekdays: [0, 2, 3] }
  assert.deepEqual(datesFor({ ...base, type: 'every' }), [
    '2024-02-28',
    '2024-03-01',
    '2024-03-03',
    '2024-03-05',
  ])
  assert.deepEqual(datesFor({ ...base, type: 'week' }), ['2024-02-28', '2024-02-29', '2024-03-04'])
  assert.deepEqual(datesFor({ ...base, type: 'once' }), ['2024-02-28'])
  assert.throws(() => datesFor({ ...base, type: 'every', interval: 0 }))
  assert.throws(() => datesFor({ ...base, type: 'week', weekdays: [] }))
  assert.throws(() => datesFor({ ...base, type: 'every', until: '2023-02-01' }))
})
test('Многодозовые флаконы с точным делением. Калькулятор не меняет ни календарь, ни запас', () => {
  const db = sample()
  lot(db, 'vial', 3, 4, 25)
  const s = stockInfo(db, db.drugs[0], now)
  assert.equal(s.total, 300)
  assert.equal(s.physical, '12 мл')
  const result = scenario(s.balances, 15, now, 4)!
  assert.equal(result.count, 20)
  assert.equal(result.last, plusDays(now, 19 * 4))
  assert.equal(result.left, 0)
  assert.equal(s.balances[0].left.toNumber(), 300)
  assert.equal(db.entries.length, 0)
})
test('Разные упаковки одного препарата, ампулы списываются полностью', () => {
  const db = sample()
  lot(db, 'vial', 2, 4, 40)
  lot(db, 'ampoule', 3, 2, 40)
  const s = stockInfo(db, db.drugs[0], now)
  assert.equal(s.total, 560)
  assert.equal(s.physical, '14 мл')
  const result = scenario(s.balances, 40, now)!
  assert.deepEqual([result.count, result.waste, result.left], [11, 120, 0])
  assert.equal(scenario(s.balances, 80, now)!.count, 7)
  const e = entry(db, 40, 'done')
  e.batchId = 'l1'
  const used = ledger(db, 'd', now)
  assert.equal(used.total, 480)
  assert.equal(used.debits[0].waste, 40)
  assert.equal(contents(used.balances[1]).whole, 2)
})
test('Две концентрации, открытый флакон, контроль источника', () => {
  const db = sample()
  lot(db, 'vial', 1, 5, 50, 1.5)
  lot(db, 'vial', 1, 5, 100)
  entry(db, 25, 'done')
  const s = ledger(db, 'd', now)
  assert.equal(s.total, 800)
  assert.deepEqual(contents(s.balances[0]), { whole: 1, partial: 1 })
  assert.equal(consume(s.balances, { amount: 301, date: now, batchId: 'l0' }), null)
  assert.equal(s.balances[0].left.toNumber(), 300)
  assert.equal(consume(s.balances, { amount: 315, date: now, batchId: null })!.length, 2)
  assert.equal(s.balances[1].left.toNumber(), 485)
})
test('Дробные таблетки, десятичные остатки и отсутствие накопления погрешности', () => {
  const db = sample()
  lot(db, 'tablet', 1, 10, 0.3, 0.5)
  for (let i = 0; i < 31; i++) entry(db, 0.1, 'done')
  const s = stockInfo(db, db.drugs[0], now)
  assert.equal(s.total, 0.05)
  assert.equal(scenario(s.balances, 0.05, now)!.count, 1)
  assert.equal(scenario(s.balances, 0.1, now)!.count, 0)
})
test('Прочие упаковки и разовая коррекция', () => {
  const db = sample()
  lot(db, 'piece', 2, 12, 1)
  db.disposals.push({ id: 'x', date: now, lotId: 'l0', quantity: 1, note: 'потеря' })
  assert.equal(ledger(db, 'd', now).total, 23)
  db.disposals[0].quantity = 25
  assert.throws(() => validate(db, now), /недостаточно/)
})
test('Переключения статусов не списывают повторно, отмена и удаление возвращают запас', () => {
  const db = sample()
  lot(db, 'vial', 1, 10, 100)
  const plan = entry(db, 100)
  entry(db, 100, 'skipped')
  entry(db, 200, 'done', now, false)
  const history = entry(db, 500, 'recorded', '2026-02-28', false)
  history.sourceKey = 'sheet-a'
  const balance = () => ledger(db, 'd', now).total
  assert.equal(balance(), 1000)
  for (const state of ['done', 'done', 'skipped', 'planned', 'done'] as const) {
    changeDb(db, { put: { entries: [{ ...plan, state, debit: state === 'done' }] } })
    assert.equal(balance(), state === 'done' ? 900 : 1000)
  }
  changeDb(db, { put: { entries: [{ ...plan, state: 'done', debit: true, amount: 150 }] } })
  assert.equal(balance(), 850)
  changeDb(db, { remove: { entries: [plan.id] } })
  assert.equal(balance(), 1000)
})
test('План останавливается на неизвестном количестве и на первой непокрытой записи', () => {
  const db = sample()
  lot(db, 'tablet', 1, 2, 1)
  entry(db, 1, 'planned', '2026-02-25')
  entry(db, 1, 'skipped', now)
  entry(db, 1)
  const blank = entry(db, null, 'planned', '2026-03-10')
  entry(db, 1, 'planned', '2026-03-11')
  const info = () => stockInfo(db, db.drugs[0], now)
  assert.deepEqual(info().forecast, {
    covered: 1,
    last: now,
    total: 3,
    shortage: null,
    missing: '2026-03-10',
    left: 1,
    waste: 0,
  })
  assert.equal(info().overdue.length, 1)
  blank.amount = 1
  assert.equal(info().forecast.shortage, '2026-03-11')
  assert.equal(info().forecast.covered, 2)
  blank.state = 'skipped'
  assert.equal(info().forecast.last, '2026-03-11')
  assert.equal(info().forecast.shortage, null)
})
test('Срок годности включительно, сначала ближайший срок, просроченные исключены', () => {
  const db = sample()
  lot(db, 'vial', 1, 10, 10)
  lot(db, 'vial', 1, 10, 10, 0, now)
  entry(db, 40, 'done')
  const s = ledger(db, 'd', now)
  assert.equal(s.debits[0].lotId, 'l1')
  assert.equal(s.total, 160)
  assert.equal(ledger(db, 'd', '2026-03-02').total, 100)
  const p = project(s.balances, [{ amount: 110, date: '2026-03-02', time: '', batchId: null }], now)
  assert.equal(p.covered, 0)
  assert.equal(p.shortage, '2026-03-02')
})
test('Некорректные данные не проходят проверку', () => {
  const db = sample()
  lot(db, 'ampoule', 1, 1, 100, 0.5)
  assert.throws(() => validate(db, now), /целых/)
  db.lots[0].open = 0
  db.disposals.push({ quantity: 0.1, lotId: db.lots[0].id, id: 'lost', date: now, note: '' })
  assert.throws(() => validate(db, now), /целиком/)
  db.disposals = []
  const e = entry(db, null, 'done')
  assert.throws(() => validate(db, now), /Нельзя списать/)
  e.amount = 100
  e.date = '2026-03-04'
  assert.throws(() => validate(db, now), /Будущий/)
  e.date = now
  e.amount = 120
  assert.throws(() => validate(db, now), /не хватает/)
  assert.throws(() => changeDb(db, { put: { packs: [{ ...db.packs[0], strength: 2 }] } }), /используется/)
  assert.throws(() => changeDb(db, { put: { drugs: [{ ...db.drugs[0], unit: 'мл' }] } }), /историю/)
})
test('Списывать из несуществующей партии нельзя', () => {
  const db = sample()
  lot(db, 'tablet', 1, 3, 100)
  const e = entry(db, 100, 'done')
  e.batchId = 'unknown'
  assert.throws(() => validate(db, now), /партию/)
})
