import { type Change, type Drug, type Entry } from './model.js'

type Values = Pick<Entry, 'amount' | 'time' | 'note' | 'site' | 'state' | 'batchId' | 'debit'>
type Target =
  | { kind: 'create'; rows: Entry[]; series: string | null }
  | { kind: 'edit'; row: Entry; date: string; following: Entry[] }

export function followingPlans(entries: Entry[], row?: Entry): Entry[] {
  return row?.series
    ? entries.filter((e) => e.series === row.series && e.date > row.date && e.state === 'planned')
    : []
}

// New row IDs and series IDs are allocated by the caller, outside the pure change builder.
export function buildEntryChange(
  target: Target,
  drug: Pick<Drug, 'id' | 'form'>,
  values: Values,
): { change: Change; reverse: Change; count: number } {
  const debit = values.state === 'done' && values.debit
  const apply = (entry: Entry): Entry => ({
    ...entry,
    drugId: drug.id,
    time: values.time,
    amount: values.amount,
    site: drug.form === 'injection' ? values.site : '',
    note: values.note,
    state: values.state,
    batchId: debit || values.state === 'planned' ? values.batchId : null,
    debit,
  })
  if (target.kind === 'create') {
    const entries = target.rows.map((row) => ({ ...apply(row), series: target.series }))
    return {
      change: { put: { entries } },
      reverse: { remove: { entries: entries.map((row) => row.id) } },
      count: entries.length,
    }
  }

  const following = values.state === 'planned' ? followingPlans(target.following, target.row) : []
  const entries = [{ ...apply(target.row), date: target.date }, ...following.map(apply)]
  return {
    change: { put: { entries } },
    reverse: { put: { entries: [target.row, ...following] } },
    count: entries.length,
  }
}
