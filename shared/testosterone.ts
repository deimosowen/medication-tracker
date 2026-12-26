import { compareDates, daysApart, plusDays, today } from './dates.js'
import { readValue, unitKey } from './labs.js'
import { type Db, type Entry, type Lab, type Drug, normalize } from './model.js'

export const reasonLabels = {
  ok: 'В сравнении',
  before: 'Нет записей до анализа',
  gap: 'Нет инъекций в выбранном периоде',
  timing: 'Неясен порядок событий',
  limit: 'Только граница измерения',
  invalid: 'Нужен числовой результат',
  unit: 'Другие единицы',
  unknown: 'Не указано количество в мг',
  mixed: 'Разные эфиры в периоде',
  plan: 'Есть незакрытый план',
  duplicate: 'Несколько анализов за день',
} as const
type Reason = keyof typeof reasonLabels
type Ester = 'Энантат' | 'Пропионат'
type Injection = { entry: Entry; ester: Ester; mg: number | null }
type Context = { ester: Ester; lag: number; lastDate: string; amount: number; sum: number; imported: boolean }
type Index = { days: Map<string, Injection[]>; first?: string }
export type Observation = { lab: Lab; n: number | null; reason: Reason; context: Context | null }
type Exact = Observation & { n: number; context: Context }
export type Preferences = { imported: boolean; morning: boolean }
export const defaults: Preferences = { imported: true, morning: true }

export function identify(drug: Drug): Ester | null {
  if (drug.form !== 'injection') return null
  for (const name of [drug.name, ...drug.aliases].map(normalize)) {
    if (/^(тестостерон(а)? )?энантат( тестостерона)?$/.test(name)) return 'Энантат'
    if (/^(тестостерон(а)? )?пропионат( тестостерона)?$/.test(name)) return 'Пропионат'
  }
  return null
}
function index(db: Db, at: string, imported: boolean) {
  const drugs = new Map(db.drugs.map((d) => [d.id, { ester: identify(d), unit: d.unit }]))
  const index: Index = { days: new Map() }
  for (const entry of db.entries) {
    const d = drugs.get(entry.drugId)
    if (!d?.ester || entry.state === 'skipped' || (entry.state === 'recorded' && !imported)) continue
    if (entry.date > at && entry.state !== 'planned') continue
    if (entry.state !== 'planned' && (!index.first || index.first > entry.date)) index.first = entry.date
    const entries = index.days.get(entry.date) ?? []
    entries.push({ entry, ester: d.ester, mg: d.unit === 'мг' ? entry.amount : null })
    index.days.set(entry.date, entries)
  }
  return index
}

// Для выбранного утра граница всегда до инъекций. При сопоставлении с пробой
// используем точное время, если оно известно для обоих событий.
function contextFor(index: Index, date: string, morning: boolean, lab?: Lab): Context | Reason {
  const prior: Injection[] = []
  for (let offset = 0; offset < 14; offset++) {
    for (const injection of index.days.get(plusDays(date, -offset)) ?? []) {
      const e = injection.entry
      if (!offset) {
        if (!lab) continue
        if (!e.time || !lab.time) {
          if (morning) continue
          return 'timing'
        }
        if (e.time === lab.time) return 'timing'
        if (e.time > lab.time) continue
      }
      if (e.state === 'planned') return 'plan'
      prior.push(injection)
    }
  }
  if (!prior.length) return !index.first || index.first >= date ? 'before' : 'gap'
  if (prior.some((i) => i.mg === null)) return 'unknown'
  const {
    ester,
    entry: { date: lastDate },
  } = prior[0]
  if (prior.some((i) => i.ester !== ester)) return 'mixed'
  const sum = (rows: Injection[]) => +rows.reduce((s, i) => s + i.mg!, 0).toFixed(6)
  return {
    ester,
    lastDate,
    lag: daysApart(lastDate, date),
    amount: sum(prior.filter((i) => i.entry.date === lastDate)),
    sum: sum(prior),
    imported: prior.some((i) => i.entry.state === 'recorded'),
  }
}

export function isTotalTestosterone(l: Lab) {
  return l.code
    ? l.code === '64TES'
    : /^(тестостерон|тестостерон общий|общий тестостерон)$/.test(normalize(l.name))
}
function observations(db: Db, index: Index, at: string, morning: boolean): Observation[] {
  const labs = db.labs.filter((l) => l.date <= at && isTotalTestosterone(l)).sort(compareDates)
  const counts = new Map<string, number>()
  for (const l of labs) counts.set(l.date, 1 + (counts.get(l.date) ?? 0))
  return labs.map((lab) => {
    const { n, sign } = readValue(lab.value)
    const result = contextFor(index, lab.date, morning, lab)
    let reason: Reason = 'ok'
    if (!['нмоль/л', 'nmol/l'].includes(unitKey(lab.unit).toLowerCase())) reason = 'unit'
    else if (n === null || n < 0) reason = 'invalid'
    else if (sign) reason = 'limit'
    else if (typeof result === 'string') reason = result
    else if (counts.get(lab.date)! > 1) reason = 'duplicate'
    return { lab, n, reason, context: typeof result === 'string' ? null : result }
  })
}
function isExact(row: Observation): row is Exact {
  return row.reason === 'ok' && row.n !== null && row.context !== null
}
const weight = (a: Context, b: Context) =>
  Math.abs(a.lag - b.lag) + Math.abs(a.amount / b.amount - 1) * 4 + Math.abs(a.sum / b.sum - 1) * 4
function near(a: Context, b: Context) {
  return (
    a.ester === b.ester &&
    Math.abs(a.lag - b.lag) <= 1 &&
    Math.abs(a.amount / b.amount - 1) <= 0.25 &&
    Math.abs(a.sum / b.sum - 1) <= 0.25
  )
}
function compare(history: Exact[], limits: Observation[], target: Context) {
  const pool = history.filter((r) => r.context.ester === target.ester)
  const similar = pool.filter((r) => near(r.context, target))
  const bounded = limits.some((r) => r.context && near(r.context, target))
  const inside = (['lag', 'amount', 'sum'] as const).every(
    (k) => similar.some((r) => r.context[k] <= target[k]) && similar.some((r) => r.context[k] >= target[k]),
  )
  // Свободное сравнение служит только для оценки ошибки на старых анализах.
  const strict = similar.length >= 3 && inside && !bounded
  const neighbors = (strict ? similar : pool)
    .slice()
    .reverse()
    .sort((a, b) => weight(a.context, target) - weight(b.context, target))
    .slice(0, 3)
  const median = neighbors.length === 3 ? neighbors.map((r) => r.n).sort((a, b) => a - b)[1] : null
  return { similar, inside, bounded, strict, median, neighbors, baseline: pool.at(-1)?.n ?? null }
}
function backtest(rows: Observation[]) {
  const history: Exact[] = [],
    limits: Observation[] = []
  const trials = []
  for (const row of rows) {
    if (row.reason === 'limit') limits.push(row)
    if (!isExact(row)) continue
    const { strict, median, baseline } = compare(history, limits, row.context)
    if (median !== null && baseline !== null) {
      trials.push({ row, strict, error: Math.abs(median - row.n), naive: Math.abs(baseline - row.n) })
    }
    history.push(row)
  }
  return { history, limits, trials }
}
type Trial = ReturnType<typeof backtest>['trials'][number]
export function errors(trials: Trial[]) {
  const mean = (key: 'error' | 'naive') =>
    trials.length ? trials.reduce((s, t) => s + t[key], 0) / trials.length : null
  return { count: trials.length, mae: mean('error'), naive: mean('naive') }
}

export function analyzeTestosterone(db: Db, day: string, at = today(), prefs: Preferences = defaults) {
  const injections = index(db, at, prefs.imported)
  const rows = observations(db, injections, at, prefs.morning)
  const actual = rows.filter((r) => r.lab.date === day)
  const target = contextFor(injections, day, prefs.morning)
  const { history, limits, trials } = backtest(rows.filter((r) => r.lab.date < day))
  const context = typeof target === 'string' ? null : target
  const match = context ? compare(history, limits, context) : null
  const verified = errors(trials.filter((t) => t.strict && t.row.context.ester === context?.ester))
  const report = errors(trials)
  const sameLag = history.filter(
    (r) => r.context.ester === context?.ester && r.context.lag === context?.lag,
  ).length
  const blockers: string[] = []
  if (typeof target === 'string')
    blockers.push(
      target === 'before'
        ? 'До выбранного утра в журнале нет инъекций тестостерона.'
        : reasonLabels[target] + '.',
    )
  if (match) {
    if (match.bounded) blockers.push('Среди близких наблюдений есть результаты со знаком неравенства.')
    if (match.similar.length < 3) blockers.push(`Похожих анализов ${match.similar.length} из 3 необходимых.`)
    else if (!match.inside) blockers.push('Интервал или количество выходит за границы похожих наблюдений.')
    if (verified.count < 5) blockers.push(`Проверок на похожих данных ${verified.count} из 5 необходимых.`)
    else if (verified.mae! >= verified.naive!)
      blockers.push('Ошибка не меньше, чем при повторе последнего результата.')
  }
  const estimate = !blockers.length && match?.strict ? match.median : null
  return {
    rows,
    actual,
    context,
    history,
    trials,
    report,
    verified,
    sameLag,
    blockers,
    estimate,
    similar: match?.similar ?? [],
    neighbors: estimate !== null ? match!.neighbors : [],
  }
}
export type TestosteroneReport = ReturnType<typeof analyzeTestosterone>
