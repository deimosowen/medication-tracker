import test from 'node:test'
import { strict as assert } from 'node:assert'
import { plusDays } from '../shared/dates.js'
import { estimateLevel } from '../shared/exposure.js'
import { emptyDb, newEntry, newLab, type Drug, type Entry, type Lab } from '../shared/model.js'

const moment = { date: '2025-02-01', time: '08:00' }
const offset = (days: number) => plusDays(moment.date, days)

function injection(date: string, changes: Partial<Entry> = {}): Entry {
  return { ...newEntry('en', date), state: 'done', time: '12:00', amount: 4, ...changes }
}

function sample(date: string, changes: Partial<Lab> = {}): Lab {
  return {
    ...newLab(date),
    time: '08:00',
    code: '64TES',
    name: 'Тестостерон',
    unit: 'нмоль/л',
    value: '12',
    ...changes,
  }
}

// Непересекающиеся окна позволяют менять только одну пробу и её историю.
function fixture(count = 7) {
  const db = emptyDb(moment.date)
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
    { ...drug, id: 'pr', name: 'Пропионат тестостерона' },
    { ...drug, id: 'ml', unit: 'мл' },
    { ...drug, id: 'other', name: 'Пример Б' },
  )
  for (let i = 0; i <= count; i++) {
    const date = offset(42 * (i - count))
    for (const delta of [-32, -24, -17, -10, -3]) db.entries.push(injection(plusDays(date, delta)))
    if (i < count) db.labs.push(sample(date))
  }
  return db
}

test('В пустом журнале нет численной оценки, предыдущей инъекции или вычисленной погрешности', () => {
  const result = estimateLevel(emptyDb(moment.date), moment)
  assert.equal(result.estimate, null)
  assert.equal(result.last, null)
  assert.equal(result.elapsedHours, null)
  assert.equal(result.exact, 0)
  assert.equal(result.mae, null)
  assert.equal(result.low, null)
  assert.equal(result.high, null)
  assert.ok(result.error)
})

test('Одинаковые истории и три точных результата воспроизводят значение калибровки', () => {
  const db = fixture(3)
  const result = estimateLevel(db, moment)
  assert.equal(result.exact, 3)
  assert.equal(result.limits, 0)
  assert.ok(result.estimate !== null && Math.abs(result.estimate - 12) < 0.01)
  assert.equal(result.elapsedHours, 68)
  assert.deepEqual(result.last, { date: offset(-3), time: '12:00', assumed: false, amount: 4 })
})

test('Проверки по времени используют только предыдущие пробы и считают абсолютную ошибку', () => {
  const db = fixture(9)
  db.labs.forEach((lab, i) => {
    lab.value = String(10 + i)
  })
  db.entries.reverse()
  db.labs.reverse()
  const { trials, mae } = estimateLevel(db, moment)
  assert.ok(trials.length >= 2)
  let sum = 0
  for (const trial of trials) {
    const held = db.labs.find((lab) => lab.date === trial.date)!
    assert.equal(trial.actual, Number(held.value))
    assert.ok(Math.abs(trial.error - Math.abs(trial.prediction - trial.actual)) < 1e-6)
    sum += trial.error
  }
  assert.ok(mae !== null && Math.abs(mae - sum / trials.length) < 1e-6)
  const chosen = trials[1]
  for (const lab of db.labs) if (lab.date >= chosen.date) lab.value = '99'
  const changed = estimateLevel(db, moment)
  assert.equal(changed.trials.find((t) => t.date === chosen.date)?.prediction, chosen.prediction)
  assert.deepEqual(
    changed.trials.filter((t) => t.date < chosen.date),
    trials.filter((t) => t.date < chosen.date),
  )
})

test('Ни анализ в день расчёта, ни поздние анализы и события не меняют оценку и калибровку', () => {
  const db = fixture()
  const before = estimateLevel(db, moment)
  assert.ok(before.estimate !== null)
  db.labs.push(
    sample(moment.date, { time: '07:00', value: '70' }),
    sample(offset(1), { value: '100' }),
    sample(offset(2), { value: '> 50' }),
  )
  db.entries.push(injection(offset(1), { drugId: 'pr' }), injection(offset(2), { state: 'planned' }))
  assert.deepEqual(estimateLevel(db, moment), before)
})

test('В день расчёта явно указанное время важнее подстановки, более поздняя инъекция не учитывается', () => {
  const db = fixture()
  const before = estimateLevel(db, moment)
  db.entries.push(injection(moment.date, { time: '10:15' }))
  assert.deepEqual(estimateLevel(db, moment, { assumedTime: '06:00' }), before)
  const after = estimateLevel(db, { ...moment, time: '12:00' }, { assumedTime: '14:30' })
  assert.deepEqual(after.last, { date: moment.date, time: '10:15', assumed: false, amount: 4 })
  assert.equal(after.elapsedHours, 1.75)
})

test('Для пропущенного времени используется 12:00 или пользовательская отметка без изменения записи', () => {
  const db = fixture()
  const last = db.entries.at(-1)!
  last.time = ''
  const result = estimateLevel(db, moment)
  assert.deepEqual(result.last, { date: offset(-3), time: '12:00', assumed: true, amount: 4 })
  assert.equal(result.elapsedHours, 68)
  const earlier = estimateLevel(db, moment, { assumedTime: '09:45' })
  assert.equal(earlier.last?.time, '09:45')
  assert.equal(earlier.last?.assumed, true)
  assert.equal(earlier.elapsedHours, 70.25)
  assert.equal(last.time, '')
})

test('В 35-дневном окне неизвестное количество, другие единицы, второй эфир и план исключают оценку', () => {
  for (const changes of [
    { amount: null },
    { drugId: 'ml' },
    { drugId: 'pr' },
    { state: 'planned' },
  ] as const) {
    const db = fixture()
    db.entries.push(injection(offset(-22), changes))
    const result = estimateLevel(db, moment)
    assert.equal(result.estimate, null, JSON.stringify(changes))
    assert.ok(result.error)
  }
})

test('Пропуски и другие препараты не влияют на расчёт, записи из таблицы зависят от фильтра', () => {
  const db = fixture()
  const before = estimateLevel(db, moment)
  db.entries.push(injection(offset(-1), { state: 'skipped' }), injection(offset(-2), { drugId: 'other' }))
  assert.deepEqual(estimateLevel(db, moment), before)
  db.entries.push(injection(offset(-1), { state: 'recorded' }))
  assert.equal(estimateLevel(db, moment).last?.date, offset(-1))
  assert.deepEqual(estimateLevel(db, moment, { imported: false }), before)
})

test('В калибровку входят только результаты общего тестостерона в подходящих единицах', () => {
  const db = fixture(9)
  const variants: Partial<Lab>[] = [
    { name: 'По коду', value: '12,0' },
    { code: '', name: 'Тестостерон общий', unit: 'nmol/L' },
    { code: '', name: 'Общий тестостерон', unit: 'нмоль / л' },
    { code: 'other', name: 'Тестостерон' },
    { code: '', name: 'Свободный тестостерон' },
    { unit: 'нг/мл' },
    { value: 'нет результата' },
    { value: '-2' },
    { unit: '' },
  ]
  db.labs.forEach((lab, i) => Object.assign(lab, variants[i]))
  const result = estimateLevel(db, moment)
  assert.equal(result.exact, 3)
  assert.equal(result.limits, 0)
  assert.ok(result.estimate !== null && Math.abs(result.estimate - 12) < 0.01)
})

test('Границы измерений не увеличивают число точных проб и не используются как факты при проверке ошибки', () => {
  const db = fixture(10)
  const signs = ['<', '>', '≤', '≥']
  signs.forEach((sign, i) => {
    db.labs[i].value = sign + ' 18'
  })
  const result = estimateLevel(db, moment)
  assert.equal(result.exact, 6)
  assert.equal(result.limits, 4)
  assert.ok(result.trials.every((t) => t.actual === 12 && t.date >= db.labs[4].date))
})

test('Сейчас и выбранное утро различаются при выполненной записи с ещё не наступившим временем', () => {
  const db = fixture()
  db.entries.push(injection(moment.date, { time: '' }))
  assert.ok(estimateLevel(db, moment).estimate !== null)
  const live = estimateLevel(db, moment, { live: true })
  assert.equal(live.estimate, null)
  assert.ok(live.error)
  const afternoon = estimateLevel(db, { ...moment, time: '12:30' }, { live: true })
  assert.equal(afternoon.elapsedHours, 0.5)
  assert.equal(afternoon.last?.assumed, true)
  assert.ok(afternoon.estimate !== null)
})

test('Порядок событий при сдаче крови учитывает точное время, дубли и настройку утреннего забора', () => {
  const db = fixture()
  db.labs.push(sample(db.labs[0].date, { time: '09:00' }))
  db.entries.push(
    injection(db.labs[1].date, { time: '08:00' }),
    injection(db.labs[2].date, { time: '07:59', drugId: 'pr' }),
    injection(db.labs[3].date, { time: '08:01', drugId: 'pr' }),
    injection(db.labs[4].date, { time: '' }),
  )
  db.labs[5].time = ''
  const morning = estimateLevel(db, moment)
  assert.equal(morning.exact, 4)
  assert.ok(morning.estimate !== null)
  const strict = estimateLevel(db, moment, { morning: false })
  assert.equal(strict.exact, 2)
  assert.equal(strict.estimate, null)
})

test('Левая граница 35 дней вычисляется с точностью до минуты', () => {
  const db = fixture()
  const previous = injection(offset(-35), { drugId: 'pr', time: '07:59' })
  db.entries.push(previous)
  assert.ok(estimateLevel(db, moment).estimate !== null)
  previous.time = '08:01'
  assert.equal(estimateLevel(db, moment).estimate, null)
})

test('Когда односторонние границы оставляют калибровку неопределённой, оценка и диапазон скрыты', () => {
  const db = fixture()
  for (const lab of db.labs.slice(3)) lab.value = '> 50'
  const report = estimateLevel(db, moment)
  assert.equal(report.exact, 3)
  assert.equal(report.limits, 4)
  assert.equal(report.estimate, null)
  assert.equal(report.low, null)
  assert.equal(report.high, null)
  assert.ok(report.error)
})
