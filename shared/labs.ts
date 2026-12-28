import {
  type Db,
  type Lab,
  newLab,
  normalize,
  parseNumber,
  amountText,
  schemas,
  type Entry,
} from './model.js'
import { compareDates, daysApart, validDay } from './dates.js'
import { visitIndex } from './lab-visits.js'
import { indicatorKey, labCatalog, unitKey } from './lab-identity.js'

export { indicatorKey, unitKey }

export const categories = [
  {
    name: 'Гормоны',
    codes: [
      '64TES',
      '62E2',
      '61PRL',
      '60LH',
      '59FSH',
      '149SBG',
      '149FAI',
      '63PGN',
      '99GH',
      '65COR',
      '56TSH',
      '53FT3',
    ],
  },
  {
    name: 'Общий анализ крови',
    codes: [
      '5HB',
      '5HT',
      '5RBC',
      '5MCV',
      '5MCH',
      '5MCHC',
      'RDW',
      '5PLT',
      '5WBC',
      'NEUT',
      'NEU-A',
      'LYM',
      'LYM-A',
      'MONO',
      'MONO-A',
      'EOS',
      'EOS-A',
      'BASO',
      'BASO-A',
      '139SOW',
    ],
  },
  { name: 'Биохимия', codes: ['8ALT', '9AST', '13B-T', '14B-D', 'BINDR', '16GLU', '18HBA1'] },
  { name: 'Липиды', codes: ['31CHOL', '33LDL', '32HDL', 'NHDL', '30TG'] },
  { name: 'Свёртываемость', codes: ['1PTT', 'PTSEC', '2PT', 'МНО', '3FIBR', '194TT'] },
  { name: 'Другие', codes: [] },
]
export function category(code: string) {
  return categories.find((c) => c.codes.includes(code)) ?? categories[categories.length - 1]
}
export function readValue(value: string) {
  const match = /^\s*([<>≤≥]?)\s*([+-]?\d+(?:[.,]\d+)?)\s*$/.exec(value)
  if (!match) return { n: null, sign: '' }
  return { n: parseNumber(match[2].replace(/^\+/, '')), sign: match[1] }
}
export function exactValue(value: string) {
  const { n, sign } = readValue(value)
  return sign ? null : n
}
export function parseRef(text: string) {
  const cleaned = text.trim().replaceAll(',', '.')
  const pair = /^(-?\d+(?:\.\d+)?)\s*[-–—]\s*(-?\d+(?:\.\d+)?)$/.exec(cleaned)
  const one = /^([<>≤≥])\s*(-?\d+(?:\.\d+)?)$/.exec(cleaned)
  if (pair) return { low: +pair[1], high: +pair[2] }
  if (one) return ['<', '≤'].includes(one[1]) ? { low: null, high: +one[2] } : { low: +one[2], high: null }
  return { low: null, high: null }
}
export const refText = (l: Lab) =>
  l.ref ||
  (l.low != null && l.high != null
    ? `${amountText(l.low)} – ${amountText(l.high)}`
    : l.low != null
      ? `от ${amountText(l.low)}`
      : l.high != null
        ? `до ${amountText(l.high)}`
        : 'Не указан')
export type Flag = 'high' | 'low' | 'out' | 'normal' | 'unknown'
export function bounds(l: Lab) {
  // Текст «см. комментарий» и односторонние ограничения важнее служебных нулей.
  if (l.ref && !/\d/.test(l.ref)) return { low: null, high: null }
  const parsed = parseRef(l.ref)
  return parsed.low != null || parsed.high != null ? parsed : { low: l.low, high: l.high }
}
export function flagOf(l: Lab): Flag {
  const { low, high } = bounds(l)
  const n = exactValue(l.value)
  if (n !== null) {
    const lower = low !== null && (n < low || (/^\s*>/.test(l.ref) && n === low))
    const higher = high !== null && (n > high || (/^\s*</.test(l.ref) && n === high))
    if (l.flag !== false && lower) return 'low'
    if (l.flag !== false && higher) return 'high'
    if (l.flag) return 'out'
    if (!lower && !higher && (low != null || high != null)) return 'normal'
  }
  return l.flag ? 'out' : 'unknown'
}
export const outside = (l: Lab) => ['out', 'low', 'high'].includes(flagOf(l))
export const labFlagTitle = {
  out: 'Отметка лаборатории',
  low: 'Ниже',
  high: 'Выше',
  normal: 'В пределах',
  unknown: 'Без оценки',
}
export function matchesLab(a: Lab, b: Lab) {
  const identity = a.code && b.code ? a.code === b.code : normalize(a.name) === normalize(b.name)
  const sameVisit =
    !!a.order && !!b.order
      ? a.order === b.order
      : a.date === b.date && (!a.time || !b.time || a.time === b.time)
  return identity && sameVisit && unitKey(a.unit) === unitKey(b.unit)
}
export function sameResult(a: Lab, b: Lab) {
  const x = readValue(a.value),
    y = readValue(b.value)
  return x.n !== null && y.n !== null
    ? x.n === y.n && x.sign === y.sign
    : normalize(a.value) === normalize(b.value)
}
export function linkVisits(db: Db) {
  const byDay = visitIndex(db.visits)
  for (const l of db.labs) l.visitId = byDay.get(l.date)?.id ?? null
}
export function labDelta(previous?: Lab, current?: Lab) {
  if (!previous || !current || indicatorKey(previous) !== indicatorKey(current)) return null
  const unit = unitKey(current.unit)
  if (!unit || unit !== unitKey(previous.unit)) return null
  const before = exactValue(previous.value)
  const after = exactValue(current.value)
  return before === null || after === null ? null : +(after - before).toFixed(9)
}

export function groupLabs(labs: Lab[]) {
  const groups = new Map<string, Lab[]>()
  for (const l of [...labs].sort(compareDates)) {
    const k = indicatorKey(l)
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k)!.push(l)
  }
  return [...groups]
    .map(([key, rows]) => {
      const last = rows.at(-1)!
      const same = rows.filter((l) => unitKey(l.unit) === unitKey(last.unit))
      const prev = same.at(-2)
      const delta = labDelta(prev, last)
      return { key, last, rows, same, prev, delta, cat: category(last.code) }
    })
    .sort(
      (a, b) =>
        categories.indexOf(a.cat) - categories.indexOf(b.cat) ||
        a.cat.codes.indexOf(a.last.code) - b.cat.codes.indexOf(b.last.code) ||
        a.last.name.localeCompare(b.last.name, 'ru'),
    )
}
export type Indicator = ReturnType<typeof groupLabs>[number]

export function nearbyEntries(entries: Entry[], l: Pick<Lab, 'date' | 'time'>, days: number) {
  return entries
    .filter((e) => {
      const lag = daysApart(e.date, l.date)
      return (
        lag >= 0 && lag < days && (!l.time || !e.time || lag > 0 || e.time <= l.time) && e.state !== 'planned'
      )
    })
    .sort((a, b) => compareDates(b, a))
}
export function nearbyByDrug(entries: Entry[], lab: Pick<Lab, 'date' | 'time'>, days: number) {
  const groups = new Map<
    string,
    { list: Entry[]; count: number; skipped: number; amount: number; missing: number }
  >()
  for (const entry of nearbyEntries(entries, lab, days)) {
    const group = groups.get(entry.drugId) ?? { list: [], count: 0, skipped: 0, amount: 0, missing: 0 }
    group.list.push(entry)
    if (entry.state === 'skipped') group.skipped++
    else {
      group.count++
      if (entry.amount == null) group.missing++
      else group.amount += entry.amount
    }
    groups.set(entry.drugId, group)
  }
  return groups
}

export function mapCabinet(rows: unknown): Lab[] {
  if (!Array.isArray(rows) || !rows.length)
    throw Error('Кабинет не вернул результатов. Проверьте раздел «Динамика результатов».')
  const str = (v: unknown) => String(v ?? '').trim()
  return rows.map((r, i) => {
    const date = str(r?.time).slice(0, 10)
    if (!validDay(date) || !str(r?.inz) || !str(r?.code) || !str(r?.value))
      throw Error(
        `В строке ${i + 1} ИНВИТРО нет даты, номера заказа, кода или результата. Загрузка отменена.`,
      )
    return schemas.labs.parse({
      ...newLab(date),
      time: str(r.time).slice(11, 16),
      code: str(r.code),
      order: str(r.inz),
      name: str(r.shortName) || str(r.code),
      unit: str(r.unit),
      value: str(r.value),
      ref: str(r.refText),
      low: parseNumber(r.refMin),
      high: parseNumber(r.refMax),
      flag: typeof r.outbound === 'boolean' ? r.outbound : null,
      comment: str(r.laboratoryComment),
      origin: 'invitro',
    })
  })
}
export function mergeCabinet(db: Db, rows: Lab[]) {
  const key = (l: Lab) => JSON.stringify([l.order, l.code])
  const existing = new Map(db.labs.filter((l) => l.origin === 'invitro').map((l) => [key(l), l]))
  const seen = new Map<string, Lab>()
  let added = 0,
    updated = 0,
    same = 0
  for (const l of rows) {
    const k = key(l)
    const seenBefore = seen.get(k)
    if (seenBefore && JSON.stringify({ ...l, id: '' }) !== JSON.stringify({ ...seenBefore, id: '' }))
      throw Error('В одном заказе есть разные результаты с одним кодом. Сверьте бланк.')
    seen.set(k, l)
  }
  const byDay = visitIndex(db.visits)
  const catalog = labCatalog([...db.labs, ...seen.values()])
  const pdfByOrder = new Map<string, Lab[]>()
  for (const lab of db.labs) {
    if (lab.origin !== 'pdf' || !lab.order) continue
    const order = pdfByOrder.get(lab.order) ?? []
    order.push(lab)
    pdfByOrder.set(lab.order, order)
  }
  for (const [k, l] of seen) {
    let prev = existing.get(k)
    // Never let the first incoming code claim an ambiguous PDF row.
    if (!prev) {
      const pdf = pdfByOrder
        .get(l.order)
        ?.filter(
          (r) =>
            r.origin === 'pdf' &&
            r.date === l.date &&
            (r.code || !catalog(r.name)?.ambiguous) &&
            matchesLab(r, l) &&
            sameResult(r, l),
        )
      if (pdf?.length === 1) prev = pdf[0]
    }
    const visitId = byDay.get(l.date)?.id ?? null
    if (!prev) {
      db.labs.push({ ...l, visitId })
      added++
    } else {
      const row = { ...l, id: prev.id, visitId }
      if ((Object.keys(row) as (keyof Lab)[]).some((k) => row[k] !== prev[k])) {
        Object.assign(prev, row)
        updated++
      } else same++
    }
  }
  db.lastSync = new Date().toISOString()
  return { added, updated, same, total: seen.size }
}
