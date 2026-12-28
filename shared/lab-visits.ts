import type { Lab, Visit } from './model.js'

// Missing dates have no visit, null means several visits share a date.
export function visitIndex(visits: readonly Visit[]) {
  const index = new Map<string, Visit | null>()
  for (const visit of visits) index.set(visit.date, index.has(visit.date) ? null : visit)
  return index
}

// An explicit reference must still belong to the same date. Never substitute a different order.
export function visitForResult(visits: readonly Visit[], result: Pick<Lab, 'date' | 'visitId'>) {
  if (result.visitId) return visits.find((v) => v.id === result.visitId && v.date === result.date)
  return visitIndex(visits).get(result.date) ?? undefined
}
