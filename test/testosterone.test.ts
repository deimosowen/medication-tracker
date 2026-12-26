import test from 'node:test'
import { strict as assert } from 'node:assert'
import { plusDays } from '../shared/dates.js'
import { emptyDb, newEntry, newLab, type Drug, type Entry, type Lab } from '../shared/model.js'
import { analyzeTestosterone, defaults } from '../shared/testosterone.js'

const day = '2024-12-01'
const offset = (days: number) => plusDays(day, days)

function fixture() {
  const db = emptyDb(day)
  const drug: Drug = {
    id: 'en',
    name: 'Энантат',
    form: 'injection',
    unit: 'мг',
    color: 1,
    aliases: [],
    archived: false,
    note: '',
  }
  db.drugs.push(
    drug,
    { ...drug, id: 'pr', name: 'Другое название', aliases: ['Пропионат тестостерона'] },
    { ...drug, id: 'other', name: 'Пример Б' },
    { ...drug, id: 'ml', unit: 'мл' },
    { ...drug, id: 'tablet', form: 'tablet' },
  )
  return db
}

function injection(date: string, changes: Partial<Entry> = {}): Entry {
  return { ...newEntry('en', date), state: 'done', amount: 4, ...changes }
}

function sample(date: string, value = '10', changes: Partial<Lab> = {}): Lab {
  return { ...newLab(date), name: 'Тестостерон', code: '64TES', unit: 'нмоль/л', value, ...changes }
}

// Интервалы в 30 дней изолируют окна наблюдений. Во всех восьми случаях контекст одинаков.
function series(values = [10, 10, 10, 20, 10, 10, 20, 9]) {
  const db = fixture()
  values.forEach((value, i) => {
    const date = offset(30 * (i - values.length))
    db.labs.push(sample(date, String(value)))
    db.entries.push(injection(plusDays(date, -2)))
  })
  db.entries.push(injection(offset(-2)))
  return db
}

test('В утренней пробе без времени инъекция этого же дня считается более поздней только по настройке', () => {
  const db = fixture()
  db.labs.push(sample(day))
  db.entries.push(injection(offset(-2)), injection(day))
  const report = analyzeTestosterone(db, day, day)
  assert.equal(report.actual[0].reason, 'ok')
  assert.deepEqual(report.actual[0].context, report.context)
  assert.equal(report.context?.lag, 2)
  assert.equal(report.context?.sum, 4)

  const strict = analyzeTestosterone(db, day, day, { ...defaults, morning: false })
  assert.equal(strict.actual[0].reason, 'timing')
  assert.equal(strict.actual[0].context, null)
  assert.deepEqual(strict.context, report.context)
})

test('Указанное время важнее утреннего допущения, равные минуты не определяют порядок', () => {
  const db = fixture()
  db.labs.push(sample(day, '10', { time: '08:15' }))
  db.entries.push(injection(offset(-1)), injection(day, { time: '08:14' }), injection(day, { time: '12:00' }))
  const report = analyzeTestosterone(db, day, day)
  assert.equal(report.actual[0].context?.lag, 0)
  assert.equal(report.actual[0].context?.amount, 4)
  assert.equal(report.actual[0].context?.sum, 8)
  assert.equal(report.context?.sum, 4)
  assert.equal(report.context?.lag, 1)
  db.entries[1].time = '08:15'
  assert.equal(analyzeTestosterone(db, day, day).actual[0].reason, 'timing')
  db.entries[1].time = '08:16'
  assert.equal(analyzeTestosterone(db, day, day).actual[0].context?.lag, 1)
})

test('Учитываются последние 14 календарных дней, записи из таблицы зависят от фильтра', () => {
  const db = fixture()
  db.entries.push(
    injection(offset(-14), { drugId: 'pr' }),
    injection(offset(-13)),
    injection(offset(-3), { state: 'recorded', amount: 2 }),
    injection(offset(-3), { amount: 1 }),
    injection(offset(-2), { state: 'skipped' }),
    injection(offset(-1), { drugId: 'other' }),
    injection(offset(-1), { drugId: 'tablet' }),
    injection(day, { state: 'planned' }),
  )
  const report = analyzeTestosterone(db, day, day)
  assert.deepEqual(report.context, {
    ester: 'Энантат',
    lag: 3,
    lastDate: offset(-3),
    amount: 3,
    sum: 7,
    imported: true,
  })
  const manual = analyzeTestosterone(db, day, day, { ...defaults, imported: false })
  assert.equal(manual.context?.amount, 1)
  assert.equal(manual.context?.sum, 5)
  assert.equal(manual.context?.imported, false)
})

test('Разные эфиры, план и неизвестные мг блокируют сопоставление и оценку', () => {
  for (const [changes, reason] of [
    [{ drugId: 'pr' }, 'mixed'],
    [{ state: 'planned' }, 'plan'],
    [{ amount: null }, 'unknown'],
    [{ drugId: 'ml' }, 'unknown'],
  ] as const) {
    const db = series()
    db.labs.push(sample(day))
    db.entries.push(injection(offset(-1), changes))
    const report = analyzeTestosterone(db, day, day)
    assert.equal(report.actual[0].reason, reason)
    assert.equal(report.context, null)
    assert.equal(report.estimate, null)
    assert.ok(report.blockers.length)
  }
})

test('Дубли за день, другие единицы и нечисловые результаты не входят в обучение', () => {
  const db = fixture()
  db.entries.push(injection(offset(-10)))
  db.labs.push(
    sample(offset(-6), '42', { time: '08:00' }),
    sample(offset(-6), '9', { time: '09:00' }),
    sample(offset(-5), '10', { unit: 'нг/мл' }),
    sample(offset(-4), 'не определено'),
    sample(offset(-3), '13', { code: 'free' }),
    sample(offset(-2), '13', { code: '', name: 'Свободный тестостерон' }),
    sample(offset(-1), '11,2', { code: '', name: 'Общий тестостерон', unit: 'nmol/L' }),
  )
  const report = analyzeTestosterone(db, day, day)
  assert.deepEqual(
    report.rows.map((r) => r.reason),
    ['duplicate', 'duplicate', 'unit', 'invalid', 'ok'],
  )
  assert.deepEqual(
    report.history.map((r) => r.n),
    [11.2],
  )
  assert.deepEqual(report.report, { count: 0, mae: null, naive: null })
})

test('Восемь сопоставимых результатов дают пять проверок, медиана точнее последнего результата', () => {
  const db = series()
  db.labs.reverse()
  db.entries.reverse()
  const report = analyzeTestosterone(db, day, day)
  assert.equal(report.similar.length, 8)
  assert.equal(report.sameLag, 8)
  assert.deepEqual(
    report.trials.map((t) => [t.error, t.naive]),
    [
      [10, 10],
      [0, 10],
      [0, 0],
      [10, 10],
      [1, 11],
    ],
  )
  assert.deepEqual(report.verified, { count: 5, mae: 4.2, naive: 8.2 })
  assert.deepEqual(report.report, report.verified)
  assert.deepEqual(report.blockers, [])
  assert.deepEqual(
    report.neighbors.map((r) => r.n),
    [9, 20, 10],
  )
  assert.equal(report.estimate, 10)
})

test('Скрытый анализ и более поздние данные не влияют на оценку, соседей и прошлые проверки', () => {
  const db = series()
  const { actual, rows, ...before } = analyzeTestosterone(db, day, day)
  assert.equal(actual.length, 0)
  assert.equal(rows.length, 8)
  assert.equal(before.estimate, 10)
  db.labs.push(
    sample(day, '555'),
    sample(offset(1), '> 90'),
    sample(offset(2), '800'),
    sample(offset(3), '1000'),
  )
  db.entries.push(injection(day), injection(offset(1)), injection(offset(2)))
  const { actual: heldOut, rows: later, ...after } = analyzeTestosterone(db, day, offset(2))
  assert.deepEqual(
    heldOut.map((r) => r.n),
    [555],
  )
  assert.equal(later.length, 11)
  assert.deepEqual(after, before)
})

test('Близкие границы измерения исключаются из обучения и скрывают оценку', () => {
  for (const sign of ['<', '>', '≤', '≥']) {
    const db = series()
    db.labs.push(sample(offset(-15), sign + ' 18'))
    db.entries.push(injection(offset(-17)))
    const report = analyzeTestosterone(db, day, day)
    assert.equal(report.rows.at(-1)?.reason, 'limit')
    assert.equal(report.history.length, 8)
    assert.equal(report.verified.count, 5)
    assert.equal(report.estimate, null)
    assert.deepEqual(report.neighbors, [])
    assert.ok(report.blockers.some((text) => text.includes('неравенства')))
    db.entries.at(-1)!.date = offset(-22)
    assert.equal(analyzeTestosterone(db, day, day).estimate, 10)
  }
})

test('Нельзя показывать оценку до пяти проверок или без выигрыша по средней ошибке', () => {
  const short = analyzeTestosterone(series([10, 10, 10, 20, 10, 10, 20]), day, day)
  assert.equal(short.verified.count, 4)
  assert.ok(short.verified.mae! < short.verified.naive!)
  assert.equal(short.estimate, null)
  for (const values of [Array<number>(8).fill(10), [1, 2, 3, 4, 5, 6, 7, 8]]) {
    const report = analyzeTestosterone(series(values), day, day)
    assert.equal(report.verified.count, 5)
    assert.ok(report.verified.mae! >= report.verified.naive!)
    assert.equal(report.estimate, null)
    assert.deepEqual(report.neighbors, [])
  }
})

test('Пять успешных проверок не разрешают экстраполяцию, перенос на другой эфир и поиск без похожих случаев', () => {
  const db = series()
  const target = db.entries.at(-1)!
  target.date = offset(-3)
  const outside = analyzeTestosterone(db, day, day)
  assert.equal(outside.similar.length, 8)
  assert.equal(outside.verified.count, 5)
  assert.equal(outside.estimate, null)
  assert.ok(outside.blockers.some((text) => text.includes('границы')))
  target.date = offset(-2)
  target.amount = 8
  const far = analyzeTestosterone(db, day, day)
  assert.equal(far.similar.length, 0)
  assert.equal(far.verified.count, 5)
  assert.equal(far.estimate, null)
  target.amount = 4
  target.drugId = 'pr'
  const other = analyzeTestosterone(db, day, day)
  assert.equal(other.context?.ester, 'Пропионат')
  assert.equal(other.verified.count, 0)
  assert.equal(other.report.count, 5)
  assert.equal(other.estimate, null)
})
