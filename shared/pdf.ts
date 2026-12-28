import { type Lab, newLab } from './model.js'
import { matchesLab, parseRef, sameResult } from './labs.js'
import { labCatalog } from './lab-identity.js'
import { validDay } from './dates.js'

export type Mark = { x: number; y: number; text: string }
function byRow(items: Mark[]) {
  const buckets: Mark[][] = []
  for (const item of [...items].sort((a, b) => b.y - a.y || a.x - b.x)) {
    const row = buckets.at(-1)
    if (!row || Math.abs(row[0].y - item.y) > 3) buckets.push([item])
    else row.push(item)
  }
  return buckets.map((row) => row.sort((a, b) => a.x - b.x))
}
function joined(row: Mark[]) {
  return row
    .map((t) => t.text.trim())
    .join(' ')
    .trim()
}
export function readTextPages(pages: Mark[][], existing: Lab[] = []) {
  let date = '',
    time = '',
    order = ''
  const results: Lab[] = []
  let missingPages = 0,
    ambiguous = 0
  for (const page of pages) {
    const lines = byRow(page.filter((it) => it.text.trim()))
    const sample = lines.map(joined).find((s) => /дата\s+взятия\s+(?:образца|материала)/i.test(s))
    const found = sample?.match(/(\d\d)\.(\d\d)\.(\d{4})(?:\s+(\d\d:\d\d))?/)
    const num = lines
      .map(joined)
      .find((s) => /^ИНЗ\s*:/i.test(s))
      ?.match(/ИНЗ\s*:\s*([0-9-]+)/i)?.[1]
    if (found) {
      const iso = `${found[3]}-${found[2]}-${found[1]}`
      if (date && date !== iso) throw Error('В бланке несколько дат. Загружайте заказы отдельно.')
      if (validDay(iso)) {
        date = iso
        time = found[4] ?? ''
      }
    }
    if (num && order && num !== order) throw Error('Обнаружены разные номера заказов. Разделите бланки.')
    if (num) order = num
    const header = lines.find(
      (r) => r.some((it) => /^исследование$/i.test(it.text)) && r.some((it) => /^результат$/i.test(it.text)),
    )
    if (!header) {
      missingPages++
      continue
    }
    const x = (re: RegExp) => header.find((t) => re.test(t.text))?.x ?? Infinity
    const result = x(/^результат$/i),
      prev = x(/^предыдущ/i),
      unit = x(/^единиц/i),
      ref = x(/^референс/i),
      comment = x(/^комментар/i)
    if (!Number.isFinite(result) || !Number.isFinite(Math.min(prev, unit, ref, comment))) {
      missingPages++
      continue
    }
    const right = Math.min(prev, unit, ref, comment)
    let last: Lab | undefined
    let lastY = 0
    for (const row of lines) {
      const y = row[0].y
      if (y >= header[0].y - 12) continue
      const whole = joined(row)
      if (
        /^(?:исполнитель|динамику результатов|внимание|результаты исследований|\* результат|м\.п\.|стр\.)/i.test(
          whole,
        )
      )
        break
      const col = (lo: number, hi: number) => joined(row.filter((t) => t.x >= lo - 7 && t.x < hi - 7))
      const name = col(-Infinity, result)
      const raw = col(result, right)
      const label = col(unit, Math.min(ref, comment))
      const refText = col(ref, comment)
      const note = col(comment, Infinity)
      if (!raw && last && lastY - y < 14 && lastY > y) {
        if (name && name.length < 80) last.name += ' ' + name
        if (note) last.comment += (last.comment ? ' ' : '') + note
        if (refText) {
          last.ref += ' ' + refText
          Object.assign(last, parseRef(last.ref))
        }
        lastY = y
        continue
      }
      if (!raw || /^[.\-–]+$/.test(raw)) continue
      if (
        !name ||
        name.length > 150 ||
        raw.length > 100 ||
        !/^(?:[<>≤≥+-]?\s*[\d.,]+|[а-яa-z][а-яa-z0-9 .()-]*)\s*\**$/i.test(raw)
      ) {
        ambiguous++
        continue
      }
      const l = {
        ...newLab(date),
        date,
        time,
        order,
        name,
        value: raw.replace(/\*/g, '').trim(),
        unit: label,
        ref: refText,
        ...parseRef(refText),
        flag: raw.includes('*') ? true : null,
        comment: note,
        origin: 'pdf' as const,
      }
      results.push(l)
      last = l
      lastY = y
    }
  }
  if (!results.length)
    throw Error('Не удалось найти таблицу с текстом. Для скана или другого бланка используйте ручной ввод.')
  const lookup = labCatalog(existing)
  return {
    date,
    time,
    order,
    missingPages,
    ambiguous,
    rows: results.map((l) => ({ ...l, date, time, order, code: lookup(l.name)?.code ?? '' })),
  }
}

export function reviewPdf(
  report: Pick<ReturnType<typeof readTextPages>, 'rows' | 'date'>,
  existing: Lab[],
  excluded: string[],
) {
  // Resolve edited names against current history. Never use a stale code from extraction.
  const lookup = labCatalog(existing)
  const excludedIds = new Set(excluded)
  const selected: Lab[] = []
  const rows = report.rows.map((raw) => {
    const match = lookup(raw.name)
    const lab = { ...raw, date: report.date, code: match?.code ?? '', ...parseRef(raw.ref) }
    const matches = (other: Lab) => !(match?.ambiguous && other.code) && matchesLab(other, lab)
    const duplicate = existing.find(matches) ?? selected.find(matches)
    const included = !duplicate && !excludedIds.has(lab.id)
    if (included) selected.push(lab)
    return {
      duplicate,
      differs: !!duplicate && !sameResult(duplicate, lab),
      ambiguous: !!match?.ambiguous,
      included,
    }
  })
  return { rows, selected }
}
