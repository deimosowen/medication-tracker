import { Decimal } from 'decimal.js'
import { type Db, type Drug, type Entry, type Lot, type Pack, amountText, physicalUnit } from './model.js'
import { compareDates, fullDate, plusDays, today } from './dates.js'

export interface Balance {
  lot: Lot
  pack: Pack
  // Учёт в единицах вещества, чтобы не накапливать ошибку от деления на концентрацию.
  initial: Decimal
  left: Decimal
}
export interface Debit {
  lotId: string
  date: string
  amount: number
  waste: number
  physical: number
  entryId?: string
  disposalId?: string
}
export const packAmount = (p: Pack) => new Decimal(p.size).times(p.strength)
export const original = (l: Lot, p: Pack) =>
  packAmount(p).times(l.count).add(new Decimal(l.open).times(p.strength))
export const available = (b: Balance, date: string) =>
  b.lot.date <= date && (!b.lot.expiry || b.lot.expiry >= date)
export const totalLeft = (bals: Balance[], date: string) =>
  bals.reduce((sum, b) => (available(b, date) ? sum.add(b.left) : sum), new Decimal(0))
export const physicalLeft = (b: Balance) => b.left.div(b.pack.strength).toNumber()
export function contents(b: Balance) {
  const capacity = packAmount(b.pack)
  return {
    whole: b.left.divToInt(capacity).toNumber(),
    partial: b.left.mod(capacity).div(b.pack.strength).toNumber(),
  }
}
export function balanceText(b: Balance) {
  const { whole, partial } = contents(b)
  const { kind, size } = b.pack
  const rest = partial ? `${amountText(partial)} ${physicalUnit[kind]}` : ''
  if (!whole) return rest || 'Нет остатка'
  return `${whole} × ${amountText(size)} ${physicalUnit[kind]}` + (partial ? ' + ' + rest : '')
}

function initial(db: Db, drugId: string): Balance[] {
  const packs = new Map(db.packs.filter((p) => p.drugId === drugId).map((p) => [p.id, p]))
  return db.lots
    .filter((l) => packs.has(l.packId))
    .map((lot) => {
      const pack = packs.get(lot.packId)!
      const value = original(lot, pack)
      return { lot, pack, initial: value, left: value }
    })
}
function rank(a: Balance, b: Balance) {
  return (
    (a.lot.expiry ?? '9999').localeCompare(b.lot.expiry ?? '9999') ||
    Number(a.pack.kind === 'ampoule') - Number(b.pack.kind === 'ampoule') ||
    Number(a.left.mod(packAmount(a.pack)).isZero()) - Number(b.left.mod(packAmount(b.pack)).isZero()) ||
    a.lot.date.localeCompare(b.lot.date) ||
    a.lot.id.localeCompare(b.lot.id)
  )
}

// Выбор партии пользователя обязателен, если он задан. Без выбора сначала уходит
// ближайший срок, при равном сроке — открытый многодозовый флакон перед ампулой.
export function consume(
  bals: Balance[],
  event: Pick<Entry, 'date' | 'batchId' | 'amount'> & { id?: string },
): Debit[] | null {
  const { amount, date, batchId } = event
  if (amount == null || amount <= 0) return null
  const candidates = bals
    .filter((b) => available(b, date) && b.left.gt(0) && (!batchId || b.lot.id === batchId))
    .sort(rank)
  let rest = new Decimal(amount)
  const planned: { b: Balance; take: Decimal; used: Decimal }[] = []
  for (const b of candidates) {
    const used = Decimal.min(b.left, rest)
    const capacity = packAmount(b.pack)
    const take = b.pack.kind === 'ampoule' ? used.div(capacity).ceil().mul(capacity) : used
    if (take.gt(b.left)) continue
    planned.push({ b, take, used })
    rest = rest.sub(used)
    if (rest.isZero()) break
  }
  if (rest.gt(0)) return null
  return planned.map(({ b, take, used }) => {
    b.left = b.left.minus(take)
    return {
      lotId: b.lot.id,
      date,
      amount: used.toNumber(),
      waste: take.minus(used).toNumber(),
      physical: take.div(b.pack.strength).toNumber(),
      entryId: event.id,
    }
  })
}

export function ledger(db: Db, drugId: string, asOf = today()) {
  const balances = initial(db, drugId)
  const lots = new Map(balances.map((b) => [b.lot.id, b]))
  const debits: Debit[] = []
  const events = [
    ...db.entries.filter((e) => e.drugId === drugId && e.state === 'done' && e.debit && e.date <= asOf),
    ...db.disposals.filter((e) => lots.has(e.lotId) && e.date <= asOf),
  ].sort(compareDates)
  for (const e of events) {
    if ('lotId' in e) {
      const b = lots.get(e.lotId)!
      const take = new Decimal(e.quantity).times(b.pack.strength)
      if (e.date < b.lot.date || take.gt(b.left))
        throw Error(`В партии недостаточно запаса для списания за ${fullDate(e.date)}`)
      if (b.pack.kind === 'ampoule' && !take.mod(packAmount(b.pack)).isZero())
        throw Error('Ампулы можно списать только целиком')
      b.left = b.left.minus(take)
      debits.push({
        lotId: e.lotId,
        disposalId: e.id,
        amount: 0,
        date: e.date,
        physical: e.quantity,
        waste: take.toNumber(),
      })
    } else {
      const used = consume(balances, e)
      if (!used)
        throw Error(
          `На ${fullDate(e.date)} не хватает остатка в выбранных партиях. Проверьте дату и количество или сохраните запись без списания.`,
        )
      debits.push(...used)
    }
  }
  return { balances, debits, total: totalLeft(balances, asOf).toNumber() }
}
export type Projection = {
  covered: number
  last: string | null
  shortage: string | null
  missing: string | null
  total: number
  waste: number
  left: number
}
export function project(
  balances: Balance[],
  events: Pick<Entry, 'amount' | 'date' | 'time' | 'batchId'>[],
  asOf = today(),
): Projection {
  const bals = balances.map((b) => ({ ...b }))
  const pending = events.filter((e) => e.date >= asOf).sort(compareDates)
  const result: Projection = {
    covered: 0,
    last: null,
    shortage: null,
    missing: null,
    total: pending.length,
    waste: 0,
    left: totalLeft(bals, asOf).toNumber(),
  }
  for (const e of pending) {
    if (e.amount === null) {
      result.missing = e.date
      break
    }
    const used = consume(bals, e)
    if (!used) {
      result.shortage = e.date
      break
    }
    result.covered++
    result.last = e.date
    result.left = totalLeft(bals, e.date).toNumber()
    result.waste = used.reduce((n, x) => n + x.waste, result.waste)
  }
  return result
}
export function scenario(balances: Balance[], amount: number, from: string, interval: number | null = null) {
  const bals = balances.filter((b) => available(b, from) && b.left.gt(0)).map((b) => ({ ...b }))
  if (!amount || amount < 0 || !Number.isFinite(amount)) return null
  const cap = 10000
  let count = 0,
    last: string | null = null,
    waste = new Decimal(0)
  for (; count < cap; count++) {
    const date = interval ? plusDays(from, count * interval) : from
    if (date.length !== 10 || date > '2199-12-31') break
    const used = consume(bals, { date, amount, batchId: null })
    if (!used) break
    for (const d of used) waste = waste.add(d.waste)
    if (interval) last = date
  }
  return {
    count,
    last,
    limited: count === cap || !!(interval && last && plusDays(last, interval) > '2199-12-31'),
    waste: waste.toNumber(),
    left: totalLeft(bals, last ?? from).toNumber(),
  }
}
export function stockInfo(db: Db, d: Drug, at = today()) {
  const info = ledger(db, d.id, at)
  const events = db.entries.filter((e) => e.drugId === d.id)
  const pending = events.filter((e) => e.state === 'planned' && e.date >= at).sort(compareDates)
  const past = events
    .filter((e) => e.date <= at && e.amount && (e.state === 'done' || e.state === 'recorded'))
    .sort(compareDates)
  const latest = past.at(-1)
  const forecast = project(info.balances, pending, at)
  const overdue = events.filter((e) => e.state === 'planned' && e.date < at)
  const visible = info.balances.filter((b) => available(b, at))
  const expired = info.balances.filter((b) => b.left.gt(0) && b.lot.expiry && b.lot.expiry < at)
  const start = visible.reduce((a, b) => a.add(b.initial), new Decimal(0)).toNumber()
  const byUnit = new Map<string, Decimal>()
  for (const b of visible) {
    const unit = physicalUnit[b.pack.kind]
    byUnit.set(unit, (byUnit.get(unit) ?? new Decimal(0)).add(b.left.div(b.pack.strength)))
  }
  const physical = [...byUnit].map(([u, n]) => `${amountText(n.toNumber())} ${u}`).join(' + ')
  return { ...info, drug: d, pending, latest, forecast, visible, expired, overdue, start, physical }
}
export type StockInfo = ReturnType<typeof stockInfo>
