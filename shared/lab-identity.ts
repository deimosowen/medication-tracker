import { normalize, type Lab } from './model.js'

export function unitKey(s: string) {
  // Normalize typography only. Distinct units must never be converted implicitly.
  return s.trim().replace(/\s/g, '').replace(/мМE\//g, 'мМЕ/').replace(/^cек$/, 'сек')
}
export const indicatorKey = (l: Lab) => (l.code ? l.code : 'text:' + normalize(l.name))

type Suggestion = { code: string; unit: string; ambiguous: boolean }

// Keep only unambiguous defaults for a name, regardless of record order.
// A code selected on an indicator page is explicit and does not go through this lookup.
export function labCatalog(labs: readonly Lab[]) {
  const names = new Map<string, Suggestion>()
  for (const lab of labs) {
    const name = normalize(lab.name)
    const previous = names.get(name)
    if (!previous) {
      names.set(name, { code: lab.code, unit: lab.unit, ambiguous: false })
      continue
    }
    if (previous.ambiguous) continue
    if (lab.code && previous.code && previous.code !== lab.code) {
      names.set(name, { code: '', unit: '', ambiguous: true })
      continue
    }
    if (lab.code) previous.code = lab.code
    if (unitKey(lab.unit) !== unitKey(previous.unit)) previous.unit = ''
  }
  return (name: string) => names.get(normalize(name))
}
