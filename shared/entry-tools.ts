import { Decimal } from 'decimal.js'
import { compareDates, validDay } from './dates.js'
import { type Db, type Entry, amountText, physicalUnit } from './model.js'
import { available, type Balance, ledger, type StockInfo } from './stock.js'

export function recentAmounts(
  entries: Entry[],
  drugId: string,
  date: string,
  at: string,
  excludeId?: string,
): Entry[] {
  if (!drugId || !validDay(date) || !validDay(at)) return []
  const until = date < at ? date : at
  const past = entries
    .filter(
      (e) =>
        e.drugId === drugId &&
        e.id !== excludeId &&
        e.date <= until &&
        (e.state === 'done' || e.state === 'recorded') &&
        e.amount != null &&
        Number.isFinite(e.amount) &&
        e.amount > 0,
    )
    .sort(compareDates)
  const recent = new Map<number, Entry>()
  for (const e of past.reverse()) {
    if (!recent.has(e.amount!)) recent.set(e.amount!, e)
    if (recent.size === 4) break
  }
  return [...recent.values()]
}

export function entryBalances(
  db: Db,
  drugId: string,
  date: string,
  time: string,
  at: string,
  excludeId?: string,
): Balance[] {
  if (!drugId || !validDay(date) || !validDay(at)) return []
  const position = { date, time }
  const index = excludeId ? db.entries.findIndex((e) => e.id === excludeId) : -1
  // Порядок при совпадающем времени такой же, как при сохранении и в ledger.
  // Новые записи идут после уже внесённых приёмов, затем идут списания без времени.
  const entries = db.entries.filter((e, i) => {
    if (e.drugId !== drugId || e.id === excludeId || !e.debit) return false
    const order = compareDates(e, position)
    return order < 0 || (order === 0 && (index < 0 || i < index))
  })
  const disposals = db.disposals.filter((d) => compareDates(d, position) < 0)
  const cutoff = date < at ? date : at
  try {
    const { balances } = ledger({ ...db, entries, disposals }, drugId, cutoff)
    return balances.filter((b) => b.lot.date <= cutoff && b.left.gt(0) && available(b, date))
  } catch (error) {
    // Перенос уже списанного приёма иногда меняет выбор партии у последующих
    // событий. В таком случае нет надёжного остатка для предварительного пересчёта.
    if (index >= 0 && db.entries[index].debit && compareDates(db.entries[index], position) < 0) return []
    throw error
  }
}

export function physicalDose(s: StockInfo, e: Entry): string {
  if (
    s.drug.id !== e.drugId ||
    !validDay(e.date) ||
    e.state === 'skipped' ||
    e.amount == null ||
    !Number.isFinite(e.amount) ||
    e.amount <= 0
  )
    return ''

  let unit: string
  let quantity: Decimal
  if (e.state === 'done' && e.debit) {
    const debits = s.debits.filter((d) => d.entryId === e.id)
    if (!debits.length) return ''
    const lots = new Map(s.balances.map((b) => [b.lot.id, b.pack]))
    const amounts = new Map<number, Decimal>()
    unit = ''
    for (const d of debits) {
      const pack = lots.get(d.lotId)
      if (!pack || (unit && unit !== physicalUnit[pack.kind])) return ''
      unit = physicalUnit[pack.kind]
      // d.physical включает неиспользованный остаток ампулы. В приём входит только d.amount.
      amounts.set(pack.strength, (amounts.get(pack.strength) ?? new Decimal(0)).add(d.amount))
    }
    quantity = new Decimal(0)
    for (const [strength, amount] of amounts) quantity = quantity.add(amount.div(strength))
  } else {
    const candidates = s.balances.filter(
      (b) =>
        (!e.batchId || b.lot.id === e.batchId) &&
        available(b, e.date) &&
        (b.left.gt(0) || s.debits.some((d) => d.lotId === b.lot.id && d.date > e.date)),
    )
    const pack = candidates[0]?.pack
    if (!pack) return ''
    unit = physicalUnit[pack.kind]
    if (candidates.some((b) => b.pack.strength !== pack.strength || physicalUnit[b.pack.kind] !== unit))
      return ''
    quantity = new Decimal(e.amount).div(pack.strength)
  }

  if (unit.replace(/\.$/, '') === s.drug.unit || !quantity.isFinite() || quantity.lte(0)) return ''
  const rounded = quantity.toDecimalPlaces(6)
  if (rounded.isZero()) return '< 0,000001 ' + unit
  return (rounded.eq(quantity) ? '' : '≈ ') + amountText(rounded.toNumber()) + ' ' + unit
}
