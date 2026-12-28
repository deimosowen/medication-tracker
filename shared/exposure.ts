import { compareDates, dayMs, validDay } from './dates.js'
import { readValue, unitKey } from './labs.js'
import { type Db, type Entry } from './model.js'
import { identify, isTotalTestosterone } from './testosterone.js'

export type Moment = { date: string; time: string }
export type LevelOptions = { imported: boolean; morning: boolean; assumedTime: string; live: boolean }
type Injection = Moment & { minute: number; assumed: boolean; entry: Entry; enanthate: boolean; mg: boolean }
type Last = Moment & { amount: number; assumed: boolean }
type Measurement = {
  date: string
  value: number
  sign: string
  lag: number
  lastAmount: number
  scores: number[]
}
type Trial = { date: string; prediction: number; actual: number; error: number; naive: number }
type Point = { hoursAgo: number; value: number; low: number; high: number }
type Reading = { estimate: number; low: number; high: number }
export const defaultAssumedTime = '12:00'
const defaults: LevelOptions = { imported: true, morning: true, assumedTime: defaultAssumedTime, live: false }
const DAY = 1440
const WINDOW = 35 * DAY
const validTime = (time: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(time)
// Все записи относятся к местному календарю. Сравнение не зависит от UTC процесса.
function stamp({ date, time }: Moment) {
  return dayMs(date) / 60000 + Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
}

// Относительная форма кривой, без перевода массы препарата в концентрацию.
// Периоды в днях. Два крайних сценария нужны для проверки чувствительности.
// Допущения показаны в пояснении к графику.
const shapes = [
  [4.5, 0.5],
  [2.5, 0.25],
  [4.5, 1],
]
function scores(events: Injection[], time: number) {
  return shapes.map(([slow, fast]) =>
    events.reduce((sum, e) => {
      const t = (time - e.minute) / DAY
      return sum + e.entry.amount! * (2 ** (-t / slow) - 2 ** (-t / fast))
    }, 0),
  )
}

function eventsFor(db: Db, moment: Moment, opts: LevelOptions) {
  const drugs = new Map(db.drugs.map((d) => [d.id, { ester: identify(d), mg: d.unit === 'мг' }]))
  const events: Injection[] = []
  for (const entry of db.entries) {
    const d = drugs.get(entry.drugId)
    if (
      !d?.ester ||
      entry.date > moment.date ||
      entry.state === 'skipped' ||
      (!opts.imported && entry.state === 'recorded')
    )
      continue
    const time = entry.time || opts.assumedTime
    events.push({
      date: entry.date,
      time,
      minute: stamp({ date: entry.date, time }),
      assumed: !entry.time,
      entry,
      enanthate: d.ester === 'Энантат',
      mg: d.mg,
    })
  }
  return events.sort((a, b) => a.minute - b.minute)
}
function windowAt(events: Injection[], time: number) {
  return events.filter((e) => e.minute <= time && e.minute >= time - WINDOW)
}
function issue(events: Injection[]) {
  if (!events.length) return 'Нет отмеченных инъекций за последние 35 дней.'
  if (events.some((e) => e.entry.state === 'planned'))
    return 'В этом периоде есть план без отметки о выполнении или пропуске.'
  if (events.some((e) => !e.enanthate))
    return 'В последние 35 дней есть пропионат. Эта модель рассчитана только на энантат.'
  if (events.some((e) => !e.mg || !e.entry.amount)) return 'У одной из инъекций не указано количество в мг.'
  return ''
}

function samplesFor(db: Db, events: Injection[], moment: Moment, opts: LevelOptions) {
  const labs = db.labs.filter((l) => l.date < moment.date && isTotalTestosterone(l)).sort(compareDates)
  const rows: Measurement[] = []
  for (const [i, l] of labs.entries()) {
    if (labs[i - 1]?.date === l.date || labs[i + 1]?.date === l.date) continue
    if (!['нмоль/л', 'nmol/l'].includes(unitKey(l.unit).toLowerCase())) continue
    const { n, sign } = readValue(l.value)
    if (n === null || n <= 0) continue
    if (!l.time && !opts.morning) continue
    const time = stamp({ date: l.date, time: l.time || '08:00' })
    // Explicit timestamps take priority over the optional morning assumption.
    const same = events.filter((e) => e.date === l.date)
    if (same.some((e) => (l.time && !e.assumed ? e.minute === time : !opts.morning))) continue
    const prior = windowAt(events, time).filter((e) => e.date !== l.date || (!e.assumed && !!l.time))
    if (issue(prior)) continue
    const last = prior.at(-1)!
    const values = scores(prior, time)
    if (values.some((s) => s <= 0)) continue
    const lastAmount = prior.filter((e) => e.minute === last.minute).reduce((s, e) => s + e.entry.amount!, 0)
    rows.push({ date: l.date, value: n, sign, lag: (time - last.minute) / 60, lastAmount, scores: values })
  }
  return rows
}

function median(values: number[]) {
  const a = values.sort((a, b) => a - b)
  return (a[Math.floor((a.length - 1) / 2)] + a[Math.floor(a.length / 2)]) / 2
}
function calibration(rows: Measurement[]) {
  if (rows.filter((r) => !r.sign).length < 3) return null
  const scales = shapes.map((_, i) => {
    // Для >x коэффициент лежит между x/score и бесконечностью. У <x
    // аналогично ограничена верхняя сторона. Медиана монотонна по аргументам.
    const lower = median(rows.map((r) => (['<', '≤'].includes(r.sign) ? 0 : r.value / r.scores[i])))
    const upper = median(rows.map((r) => (['>', '≥'].includes(r.sign) ? Infinity : r.value / r.scores[i])))
    return { lower, upper }
  })
  if (scales.some((s) => !(s.lower > 0) || !Number.isFinite(s.upper))) return null
  return scales
}
function predict(values: number[], scales: NonNullable<ReturnType<typeof calibration>>): Reading {
  return {
    estimate: (values[0] * (scales[0].lower + scales[0].upper)) / 2,
    low: Math.min(...scales.map((s, i) => s.lower * values[i])),
    high: Math.max(...scales.map((s, i) => s.upper * values[i])),
  }
}

function check(rows: Measurement[]) {
  const prior: Measurement[] = []
  const trials: Trial[] = []
  const bounds: { date: string; miss: number }[] = []
  for (const row of rows) {
    const scales = calibration(prior)
    if (scales) {
      const prediction = predict(row.scores, scales).estimate
      if (row.sign) {
        const diff = ['>', '≥'].includes(row.sign) ? row.value - prediction : prediction - row.value
        bounds.push({ date: row.date, miss: Math.max(0, diff) })
      } else {
        const naive = prior.filter((r) => !r.sign).at(-1)!.value
        trials.push({
          date: row.date,
          prediction,
          actual: row.value,
          error: Math.abs(prediction - row.value),
          naive: Math.abs(naive - row.value),
        })
      }
    }
    prior.push(row)
  }
  const mean = (key: 'error' | 'naive') =>
    trials.length ? trials.reduce((sum, t) => sum + t[key], 0) / trials.length : null
  return { trials, bounds, mae: mean('error'), naive: mean('naive') }
}

export function estimateLevel(db: Db, moment: Moment, options: Partial<LevelOptions> = {}) {
  const opts = { ...defaults, ...options }
  if (!validDay(moment.date) || !validTime(moment.time) || !validTime(opts.assumedTime))
    throw Error('Проверьте дату и время')
  const time = stamp(moment)
  const events = eventsFor(db, moment, opts)
  const prior = windowAt(events, time)
  const rows = samplesFor(db, events, moment, opts)
  const exact = rows.filter((r) => !r.sign)
  const limits = rows.length - exact.length
  const scales = calibration(rows)
  const pendingTime =
    opts.live && events.some((e) => e.date === moment.date && e.entry.state === 'done' && e.minute > time)
  let error = pendingTime
    ? 'Сегодня уже отмечена инъекция, но её время позже текущего. Уточните время в календаре.'
    : issue(prior)
  const latest = prior.at(-1)
  let last: Last | null = null
  if (!error && latest) {
    const same = prior.filter((e) => e.minute === latest.minute)
    last = {
      date: latest.date,
      time: latest.time,
      amount: same.reduce((s, e) => s + e.entry.amount!, 0),
      assumed: same.some((e) => e.assumed),
    }
  }
  const elapsedHours = last ? (time - stamp(last)) / 60 : null
  if (!error && !scales)
    error =
      exact.length < 3
        ? 'Для настройки модели нужны минимум три точных анализа с записями об энантате.'
        : 'Слишком много результатов содержат только границу измерения.'
  const current = scores(prior, time)
  if (!error && current.some((s) => s <= 0)) error = 'В момент первой инъекции нет данных об исходном уровне.'
  const reading = !error && scales ? predict(current, scales) : null
  const series: Point[] = []
  if (reading && scales) {
    // Предыдущая неделя показана с сегодняшней калибровкой. Пропуски не заполняем.
    for (let i = 0; i <= 84; i++) {
      const minutes = time - i * 120
      const window = windowAt(events, minutes)
      if (issue(window)) break
      const values = scores(window, minutes)
      if (values[0] <= 0) break
      const { estimate, low, high } = predict(values, scales)
      series.push({ hoursAgo: i * 2, value: estimate, low, high })
    }
  }
  const lagRange = exact.length
    ? [Math.min(...exact.map((r) => r.lag)), Math.max(...exact.map((r) => r.lag))]
    : null
  const amountRange = exact.length
    ? [Math.min(...exact.map((r) => r.lastAmount)), Math.max(...exact.map((r) => r.lastAmount))]
    : null
  const injections = prior.map((e) => ({
    date: e.date,
    time: e.time,
    assumed: e.assumed,
    amount: e.entry.amount,
    hoursAgo: (time - e.minute) / 60,
    imported: e.entry.state === 'recorded',
  }))
  return {
    error,
    last,
    elapsedHours,
    exact: exact.length,
    limits,
    estimate: reading?.estimate ?? null,
    low: reading?.low ?? null,
    high: reading?.high ?? null,
    lagRange,
    amountRange,
    injections,
    series,
    ...check(rows),
  }
}
export type LevelReport = ReturnType<typeof estimateLevel>
