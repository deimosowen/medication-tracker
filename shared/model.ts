import { z } from 'zod'
import { today, validDay } from './dates.js'

export const units = ['мг', 'ед', 'МЕ', 'мкг', 'г', 'мл', 'шт'] as const
export const kinds = ['vial', 'ampoule', 'tablet', 'piece'] as const
export const forms = ['injection', 'tablet', 'other'] as const
export const states = ['planned', 'done', 'skipped', 'recorded'] as const
export const titles = { planned: 'По плану', done: 'Выполнено', skipped: 'Пропущено', recorded: 'Из таблицы' }
export const kindTitle = {
  vial: 'Бочонок',
  ampoule: 'Ампула',
  tablet: 'Упаковка таблеток',
  piece: 'Упаковка',
}
export const formTitle = { injection: 'Инъекция', tablet: 'Таблетка', other: 'Другое' }
export const physicalUnit = { vial: 'мл', ampoule: 'мл', tablet: 'табл.', piece: 'шт.' }
export const day = z.string().refine(validDay, 'Проверьте дату')
const time = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$|^$/, 'Проверьте время')
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,120}$/, 'Неверный идентификатор')
const text = z.string().trim().max(4000)
const name = z.string().trim().min(1, 'Заполните название').max(180)
const positive = z
  .number()
  .positive('Количество должно быть больше нуля')
  .lte(1e9)
  .refine((n) => n >= 0.000001, 'Допустимо до 6 знаков после запятой')
const zero = z.number().nonnegative().lte(1e9)
const dateTime = { date: day, time }
const drug = z.object({
  id,
  name,
  form: z.enum(forms),
  unit: z.enum(units),
  color: z.number().int().min(0).max(9),
  aliases: z.array(z.string().trim().min(1).max(180)).max(20).default([]),
  archived: z.boolean().default(false),
  note: text.default(''),
})
const pack = z.object({
  id,
  drugId: id,
  kind: z.enum(kinds),
  size: positive,
  strength: positive,
  name: text.default(''),
  archived: z.boolean().default(false),
})
const lot = z
  .object({
    id,
    packId: id,
    date: day,
    count: z.number().int().min(0).max(1e6),
    open: zero,
    expiry: day.nullable(),
    note: text,
  })
  .refine((l) => l.count > 0 || l.open > 0, 'Укажите целые упаковки или остаток открытой')
const entry = z.object({
  id,
  ...dateTime,
  drugId: id,
  amount: positive.nullable(),
  state: z.enum(states),
  note: text,
  site: text.default(''),
  batchId: id.nullable().default(null),
  debit: z.boolean().default(false),
  series: id.nullable().default(null),
  source: text.default(''),
  sourceKey: text.default(''),
  originalDate: day.optional(),
})
const disposal = z.object({ id, lotId: id, date: day, quantity: positive, note: text })
export function isOrderLink(s: string) {
  try {
    const u = new URL(s)
    return (
      u.protocol === 'https:' &&
      !u.username &&
      !u.password &&
      !u.port &&
      ((u.hostname === 'lk3.invitro.ru' && /^\/orders\/[\w-]+\/?$/.test(u.pathname)) ||
        (u.hostname === 'www.invitro.ru' && /^\/profile\/orders\/[\w-]+\/?$/.test(u.pathname)))
    )
  } catch {
    return false
  }
}
const visit = z.object({
  id,
  date: day,
  label: name,
  link: z
    .string()
    .max(2000)
    .refine((s) => !s || isOrderLink(s), 'Недопустимая ссылка на ИНВИТРО'),
  sourceKey: text.default(''),
})
const lab = z
  .object({
    id,
    ...dateTime,
    code: text,
    name,
    value: z.string().trim().min(1, 'Укажите результат').max(600),
    unit: z.string().trim().max(120),
    low: z.number().nullable(),
    high: z.number().nullable(),
    ref: text,
    flag: z.boolean().nullable(),
    comment: z.string().trim().max(24000),
    order: text,
    origin: z.enum(['manual', 'invitro', 'pdf']),
    visitId: id.nullable().default(null),
  })
  .refine(
    (l) => l.low == null || l.high == null || l.low <= l.high,
    'Проверьте границы референсного интервала',
  )
const note = z
  .object({
    id,
    ...dateTime,
    note: text,
    weight: positive.nullable(),
    sys: positive.nullable(),
    dia: positive.nullable(),
    pulse: positive.nullable(),
  })
  .refine((n) => (n.sys === null) === (n.dia === null), 'Укажите оба значения давления')
  .refine((n) => n.note || n.weight || n.sys || n.pulse, 'Заполните хотя бы одно поле')
export const schemas = {
  drugs: drug,
  packs: pack,
  lots: lot,
  entries: entry,
  disposals: disposal,
  visits: visit,
  labs: lab,
  notes: note,
}
export const dbSchema = z.object({
  schema: z.literal(1),
  rev: z.number().int().nonnegative(),
  createdAt: z.string(),
  asOf: day,
  drugs: z.array(drug).max(2000),
  packs: z.array(pack).max(10000),
  lots: z.array(lot).max(50000),
  entries: z.array(entry).max(150000),
  disposals: z.array(disposal).max(100000),
  visits: z.array(visit).max(50000),
  labs: z.array(lab).max(150000),
  notes: z.array(note).max(100000),
  ignoredKeys: z.array(text).default([]),
  lastImport: z.string().nullable(),
  lastSync: z.string().nullable(),
})
export type Db = z.infer<typeof dbSchema>
export type Drug = z.infer<typeof drug>
export type Pack = z.infer<typeof pack>
export type Lot = z.infer<typeof lot>
export type Entry = z.infer<typeof entry>
export type Visit = z.infer<typeof visit>
export type Lab = z.infer<typeof lab>
export type Note = z.infer<typeof note>
export type Disposal = z.infer<typeof disposal>
export type Kind = Pack['kind']
export type Collection = keyof typeof schemas
export type Change = { put?: Partial<Pick<Db, Collection>>; remove?: Partial<Record<Collection, string[]>> }
export const uid = () => globalThis.crypto.randomUUID() as string
export const emptyDb = (asOf = today()): Db => ({
  schema: 1,
  rev: 0,
  createdAt: new Date().toISOString(),
  asOf,
  drugs: [],
  packs: [],
  lots: [],
  entries: [],
  disposals: [],
  visits: [],
  labs: [],
  notes: [],
  ignoredKeys: [],
  lastImport: null,
  lastSync: null,
})
export const newEntry = (drugId: string, date = today()): Entry => ({
  id: uid(),
  drugId,
  date,
  time: '',
  amount: null,
  state: 'planned',
  debit: false,
  batchId: null,
  note: '',
  site: '',
  series: null,
  source: '',
  sourceKey: '',
})
export const newLab = (date = today()): Lab => ({
  id: uid(),
  date,
  time: '',
  code: '',
  name: '',
  value: '',
  unit: '',
  low: null,
  high: null,
  ref: '',
  flag: null,
  comment: '',
  order: '',
  origin: 'manual',
  visitId: null,
})
export const normalize = (s: string) => s.toLowerCase().replaceAll('ё', 'е').replace(/\s+/g, ' ').trim()
export function parseNumber(v: unknown) {
  const s = String(v ?? '')
    .trim()
    .replace(',', '.')
  return /^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(s) && Number.isFinite(+s) ? +s : null
}
export const amountText = (n: number | null | undefined) =>
  n == null ? '' : n.toLocaleString('ru-RU', { maximumFractionDigits: 6 })
export const packText = (p: Pack, d: Pick<Drug, 'unit'>) =>
  `${amountText(p.size)} ${physicalUnit[p.kind]} × ${amountText(p.strength)} ${d.unit}/${physicalUnit[p.kind]}`
export function plural(n: number, forms: [string, string, string]) {
  const i = Math.abs(n)
  return i % 10 === 1 && i % 100 !== 11
    ? forms[0]
    : i % 10 >= 2 && i % 10 <= 4 && !(i % 100 >= 12 && i % 100 <= 14)
      ? forms[1]
      : forms[2]
}
export const intakeLabel = (n: number) => plural(n, ['приём', 'приёма', 'приёмов'])
