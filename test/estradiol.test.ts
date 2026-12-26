import test from 'node:test'
import { strict as assert } from 'node:assert'
import { estradiolHistory, estradiolStats } from '../shared/estradiol.js'
import { emptyDb, newEntry, newLab, type Drug, type Entry } from '../shared/model.js'

const date = '2024-03-01'
function sample() {
  const db = emptyDb(date)
  const drug: Drug = {
    id: 'a',
    name: 'Анастразол',
    aliases: [],
    form: 'tablet',
    unit: 'мг',
    note: '',
    color: 0,
    archived: true,
  }
  db.drugs.push(
    drug,
    { ...drug, id: 'b', name: 'Другое название', aliases: [' АНАСТРОЗОЛ '] },
    { ...drug, id: 'c', name: 'Другой препарат' },
  )
  db.labs.push({ ...newLab(date), code: '62E2', time: '09:10', value: '75,4', unit: 'пмоль/л' })
  return db
}
function taken(day: string, time = '', drugId = 'a', state: Entry['state'] = 'done'): Entry {
  return { ...newEntry(drugId, day), time, state }
}

test('Включает дни с отметками из таблицы и выполненными приёмами, исключает планы и пропуски', () => {
  const db = sample()
  db.entries.push(
    taken('2024-02-29'),
    taken('2024-02-29', '14:00'),
    taken('2024-02-28', '', 'b', 'recorded'),
    taken('2024-02-27', '', 'a', 'planned'),
    taken('2024-02-26', '', 'a', 'skipped'),
    taken('2024-02-25', '', 'c'),
    taken('2024-03-02'),
  )
  const [row] = estradiolHistory(db)
  assert.equal(row.dayCount, 2)
  assert.equal(row.days.flatMap((d) => d.records).length, 3)
  assert.equal(row.uncertain, false)
  assert.equal(row.exact, 75.4)
})

test('Окно включает день сдачи, учитывает границы месяца и 29 февраля', () => {
  const db = sample()
  db.entries.push(taken('2024-02-24'), taken('2024-02-23'), taken('2024-02-17'), taken('2024-02-16'))
  const [week] = estradiolHistory(db, 7)
  assert.equal(week.days[0].date, '2024-02-24')
  assert.equal(week.days.at(-1)?.date, date)
  assert.equal(week.dayCount, 1)
  assert.equal(estradiolHistory(db)[0].dayCount, 3)
  assert.equal(estradiolHistory(db, 30)[0].dayCount, 4)
})

test('На дату сдачи разделяет более ранние, неопределённые и более поздние события', () => {
  const db = sample()
  db.entries.push(taken(date, '09:10'), taken(date, '09:11'), taken(date), taken(date, '09:09'))
  const [row] = estradiolHistory(db)
  assert.deepEqual(
    row.days.at(-1)?.records.map((r) => r.timing),
    ['uncertain', 'before', 'uncertain', 'after'],
  )
  assert.deepEqual(estradiolStats(db), { total: 1, matched: 1, uncertain: 1 })
  db.labs[0].time = ''
  assert.deepEqual(estradiolStats(db), { total: 1, matched: 0, uncertain: 1 })
  db.entries = [taken(date, '12:00')]
  db.labs[0].time = '10:00'
  assert.deepEqual(estradiolStats(db), { total: 1, matched: 0, uncertain: 0 })
})

test('Оставляет исходные знаки границ и не превращает их в численные значения', () => {
  const db = sample()
  const original = db.labs[0]
  db.labs = ['< 20', '> 999', '≤30', '≥ 400'].map((value) => ({
    ...original,
    id: newLab().id,
    value,
    unit: 'пмоль / л',
  }))
  db.labs.push(
    { ...original, unit: 'пг/мл' },
    { ...original, code: 'other' },
    { ...original, date: '2024-03-02' },
  )
  const rows = estradiolHistory(db, 14, date)
  assert.deepEqual(
    rows.map((row) => row.lab.value),
    ['< 20', '> 999', '≤30', '≥ 400'],
  )
  assert.ok(rows.every((row) => row.exact === null && row.dayCount === 0 && !row.uncertain))
})
