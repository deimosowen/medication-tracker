import { instance, type ImportSettings } from './instance.js'
import ExcelJS from 'exceljs'
import {
  type Db,
  type Drug,
  type Entry,
  type Visit,
  uid,
  newEntry,
  normalize,
  parseNumber,
  isOrderLink,
} from '../shared/model.js'
import { today, validDay } from '../shared/dates.js'
import { linkVisits } from '../shared/labs.js'

export interface Preview {
  drugs: Drug[]
  entries: Entry[]
  visits: Visit[]
  skipped: number
  conflicts: string[]
  unrecognized: string[]
  dates: number
}
function asDate(cell: ExcelJS.Cell) {
  const v = cell.value
  if (v instanceof Date && Number.isFinite(v.valueOf())) return v.toISOString().slice(0, 10)
  const t = cell.text.trim()
  const date = t.replace(/^(\d\d)\.(\d\d)\.(\d{4})$/, '$3-$2-$1')
  return validDay(date) ? date : ''
}
const skipMark = /^(?:[-–—−]+|нет)?$/i
function parseEntry(raw: string, header: string) {
  const prop = /(?:^|\s)проп(?:ионат)?(?:\s|$)/i.test(raw)
  const name =
    prop && normalize(header) === 'энантат'
      ? 'Пропионат'
      : prop && normalize(header) === 'мастерон'
        ? 'Мастерон пропионат'
        : header
  const txt = raw.replace(/(?:^|\s)(проп(?:ионат)?|энка)(?=\s|$)/gi, ' ').trim()
  const match = /^(\d+(?:[.,]\d+)?)\s*(мг|ед|МЕ|мл|мкг|г|шт)\.?$/i.exec(txt)
  const amount = match ? parseNumber(match[1]) : null
  const unit = match
    ? match[2].toLowerCase() === 'ме'
      ? 'МЕ'
      : (match[2].toLowerCase() as Drug['unit'])
    : null
  return { name, unit, amount, known: (!!match && !!amount) || /^при[её]м$/i.test(txt) }
}
export function identifyDrug(
  name: string,
  unit: Drug['unit'] | null,
  index: number,
  options: ImportSettings = instance.imports,
): Drug {
  const k = normalize(name)
  const preset = options.presets.find((p) => normalize(p.name) === k)
  if (preset)
    return {
      ...preset,
      name,
      aliases: [...preset.aliases],
      id: uid(),
      unit: unit ?? preset.unit,
      note: '',
      archived: false,
    }
  const form = /^(анастразол|анастрозол)$/.test(k)
    ? 'tablet'
    : /^(энантат|пропионат|мастерон( пропионат)?)$/.test(k)
      ? 'injection'
      : 'other'
  return {
    id: uid(),
    name,
    unit: unit ?? (form === 'other' ? 'шт' : 'мг'),
    form,
    color: index % 10,
    aliases: [],
    note: '',
    archived: false,
  }
}
export async function readSheet(
  input: Buffer,
  db: Db,
  asOf = today(),
  options: ImportSettings = instance.imports,
): Promise<Preview> {
  const workbook = new ExcelJS.Workbook()
  try {
    await workbook.xlsx.load(input as unknown as ExcelJS.Buffer)
  } catch {
    throw Error('Не удалось прочитать XLSX. Сохраните таблицу в формате Microsoft Excel.')
  }
  const tabs = new Map(workbook.worksheets.map((s) => [normalize(s.name), s]))
  const sheet =
    [...options.sheets, 'Приёмы'].map((name) => tabs.get(normalize(name))).find(Boolean) ??
    workbook.worksheets[0]
  if (!sheet || normalize(sheet.getCell('A1').text) !== 'дата')
    throw Error('В ячейке A1 ожидается заголовок «Дата»')
  if (sheet.rowCount > 30000 || sheet.columnCount > 120) throw Error('Слишком большая таблица для импорта')
  const preview: Preview = {
    drugs: [],
    entries: [],
    visits: [],
    skipped: 0,
    conflicts: [],
    unrecognized: [],
    dates: 0,
  }
  const drugs = new Map<string, Drug>()
  for (const d of db.drugs) for (const n of [d.name, ...d.aliases]) drugs.set(normalize(n), d)
  // Match previous keys for imported rows and deletion markers without rewriting stored IDs.
  const known = new Set([...options.previousSources, 'medication'])
  const keyOf = (value: string) => {
    const sep = value.indexOf('|')
    return sep > 0 && known.has(value.slice(0, sep)) ? options.source + value.slice(sep) : value
  }
  const existing = new Map(db.entries.filter((e) => !!e.sourceKey).map((e) => [keyOf(e.sourceKey), e]))
  const visits = new Map(db.visits.map((v) => [keyOf(v.sourceKey), v]))
  const ignored = new Set(db.ignoredKeys.map(keyOf))
  const headers: string[] = []
  sheet.getRow(1).eachCell((c, i) => {
    headers[i] = c.text.trim()
  })
  const labColumn = headers.findIndex((h) => h && /^анализы$/i.test(h))
  if (labColumn < 3) throw Error('После названий препаратов нужна колонка «Анализы»')
  const names = headers.slice(2, labColumn).map((h) => normalize(h || ''))
  if (new Set(names).size !== names.length) throw Error('Названия колонок препаратов должны быть разными')
  for (let i = 2; i <= sheet.rowCount; i++) {
    const row = sheet.getRow(i)
    if (!row.hasValues) continue
    const date = asDate(row.getCell(1))
    if (!date || !validDay(date)) {
      preview.unrecognized.push(`A${i} · проверьте дату`)
      continue
    }
    preview.dates++
    for (let j = 2; j <= labColumn; j++) {
      const c = row.getCell(j)
      const raw = c.text.trim()
      if (skipMark.test(raw)) continue
      const head = headers[j]
      if (!head) {
        preview.unrecognized.push(`${c.address} · нет заголовка`)
        continue
      }
      const sourceKey = `${options.source}|${date}|${normalize(head)}`
      if (ignored.has(sourceKey)) {
        preview.skipped++
        continue
      }
      if (j === labColumn) {
        if (visits.has(sourceKey)) {
          preview.skipped++
          continue
        }
        const link = c.value && typeof c.value === 'object' && 'hyperlink' in c.value ? c.value.hyperlink : ''
        const visit = { id: uid(), date, label: raw, link: isOrderLink(link) ? link : '', sourceKey }
        visits.set(sourceKey, visit)
        preview.visits.push(visit)
        continue
      }
      const prev = existing.get(sourceKey)
      if (prev) {
        if (prev.source === raw) preview.skipped++
        else
          preview.conflicts.push(`${c.address} · ${head}, ${date} · было «${prev.source}», в файле «${raw}»`)
        continue
      }
      const { name, unit, amount, known } = parseEntry(raw, head)
      if (!known) {
        preview.unrecognized.push(`${c.address} · ${head} · ${raw}`)
        continue
      }
      const k = normalize(name)
      let drug = drugs.get(k)
      if (!drug) {
        drug = identifyDrug(name, unit, drugs.size, options)
        drug.aliases = drug.aliases.filter((a) => !drugs.has(normalize(a)))
        drugs.set(k, drug)
        for (const alias of drug.aliases) drugs.set(normalize(alias), drug)
        preview.drugs.push(drug)
      }
      if (unit && drug.unit !== unit) {
        preview.conflicts.push(`${c.address} · ${head} · в файле ${unit}, в справочнике ${drug.unit}`)
        continue
      }
      const event: Entry = {
        ...newEntry(drug.id, date),
        amount,
        state: date < asOf ? 'recorded' : 'planned',
        source: raw,
        sourceKey,
        originalDate: date,
      }
      preview.entries.push(event)
      existing.set(sourceKey, event)
    }
  }
  return preview
}
export function applySheet(db: Db, preview: Preview) {
  db.drugs.push(...preview.drugs)
  db.entries.push(...preview.entries)
  db.visits.push(...preview.visits)
  linkVisits(db)
  db.lastImport = new Date().toISOString()
}
