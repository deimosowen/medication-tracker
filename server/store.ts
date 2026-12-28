import { instance } from './instance.js'
import fs from 'node:fs'
import path from 'node:path'
import {
  type Db,
  type Change,
  type Collection,
  dbSchema,
  emptyDb,
  normalize,
  schemas,
  uid,
} from '../shared/model.js'
import { today } from '../shared/dates.js'
import { ledger } from '../shared/stock.js'
import { linkVisits } from '../shared/labs.js'

function assert(ok: unknown, msg: string): asserts ok {
  if (!ok) throw Error(msg)
}
const collections = Object.keys(schemas) as Collection[]
export function validate(data: unknown, at = today()): Db {
  const result = dbSchema.safeParse(data)
  if (!result.success) {
    const issue = result.error.issues[0]
    throw Error(`Проверьте данные (${issue.path.join('.')}). ${issue.message}`)
  }
  const db = result.data
  for (const key of collections) {
    const rows = db[key]
    assert(new Set(rows.map((r) => r.id)).size === rows.length, 'В копии есть повторяющиеся идентификаторы')
  }
  const drugs = new Map(db.drugs.map((d) => [d.id, d]))
  const packs = new Map(db.packs.map((p) => [p.id, p]))
  const lots = new Map(db.lots.map((l) => [l.id, l]))
  const visits = new Map(db.visits.map((v) => [v.id, v.date]))
  const names = new Set<string>()
  for (const d of db.drugs)
    for (const n of [d.name, ...d.aliases]) {
      assert(!names.has(normalize(n)), 'Препарат с таким названием или сокращением уже есть')
      names.add(normalize(n))
    }
  for (const p of db.packs) {
    assert(drugs.has(p.drugId), 'Не найден препарат для упаковки')
    if (p.kind === 'tablet' || p.kind === 'piece')
      assert(Number.isInteger(p.size), 'Размер упаковки указывайте в целых штуках')
    if (drugs.get(p.drugId)!.unit === 'мл' && ['vial', 'ampoule'].includes(p.kind))
      assert(p.strength === 1, 'При учёте в мл коэффициент равен 1')
  }
  for (const l of db.lots) {
    const p = packs.get(l.packId)
    assert(p, 'Не найдена упаковка партии')
    assert(l.date <= at, 'Поступление можно внести за сегодня или прошлую дату')
    assert(!l.expiry || l.expiry >= l.date, 'Проверьте срок годности и дату поступления')
    assert(
      l.open < p.size,
      'Остаток открытой упаковки должен быть меньше целой. Добавьте целую упаковку в количество.',
    )
    assert(!(p.kind === 'ampoule' && l.open !== 0), 'Для ампул укажите количество целых штук')
  }
  for (const e of db.entries) {
    assert(drugs.has(e.drugId), 'Не найден препарат для записи')
    assert(e.state !== 'done' || e.date <= at, 'Будущий приём можно только запланировать или пропустить')
    assert(e.state !== 'recorded' || e.sourceKey, 'У записи из таблицы нет источника')
    assert(
      !e.debit || (e.date >= db.asOf && e.state === 'done' && e.amount !== null),
      'Нельзя списать запас до начала учёта или без выполненного приёма с количеством',
    )
    if (e.batchId) {
      const lot = lots.get(e.batchId)
      assert(lot && packs.get(lot.packId)?.drugId === e.drugId, 'Проверьте партию препарата для записи')
    }
  }
  for (const a of db.disposals) assert(lots.has(a.lotId) && a.date <= at, 'Проверьте дату и партию списания')
  for (const l of db.labs)
    assert(!l.visitId || visits.get(l.visitId) === l.date, 'Проверьте связь результата с датой анализов')
  const keys = [...db.entries, ...db.visits].map((r) => r.sourceKey).filter(Boolean)
  assert(new Set(keys).size === keys.length, 'Повторный импорт одной записи')
  const synced = db.labs.filter((l) => l.origin === 'invitro').map((l) => JSON.stringify([l.order, l.code]))
  assert(new Set(synced).size === synced.length, 'В анализах ИНВИТРО есть повторяющиеся строки')
  for (const id of new Set(db.packs.map((p) => p.drugId))) ledger(db, id, at)
  return db
}

export function changeDb(db: Db, change: Change) {
  assert(change && typeof change === 'object' && (change.put || change.remove), 'Изменения не переданы')
  for (const name of [...Object.keys(change.put ?? {}), ...Object.keys(change.remove ?? {})])
    assert(Object.hasOwn(schemas, name), 'Неизвестный тип записи')
  for (const key of collections) {
    const puts = change.put?.[key] ?? [],
      remove = change.remove?.[key] ?? []
    assert(Array.isArray(puts) && Array.isArray(remove), 'Некорректный список изменений')
    if (!puts.length && !remove.length) continue
    const map = new Map<string, Db[Collection][number]>(db[key].map((r) => [r.id, r]))
    for (const id of remove) {
      const row = map.get(id)
      assert(row, 'Запись уже отсутствует')
      if ('origin' in row) assert(row.origin !== 'invitro', 'Исходный результат ИНВИТРО нельзя удалить')
      if ('sourceKey' in row && row.sourceKey) db.ignoredKeys.push(row.sourceKey)
      map.delete(id)
    }
    for (const row of puts) {
      assert(row && typeof row.id === 'string', 'Не передан идентификатор записи')
      const before = map.get(row.id)
      if ('origin' in row)
        assert(
          row.origin !== 'invitro' && !(before && 'origin' in before && before.origin === 'invitro'),
          'Исправьте результат в личном кабинете и обновите данные',
        )
      if (key === 'drugs' && before && 'unit' in before && 'unit' in row && row.unit !== before.unit) {
        assert(
          !db.packs.some((p) => p.drugId === row.id) &&
            !db.entries.some((e) => e.drugId === row.id && e.amount != null),
          'В этой единице уже есть данные. Создайте отдельный препарат, чтобы сохранить историю.',
        )
      }
      if (
        key === 'packs' &&
        before &&
        'kind' in before &&
        'kind' in row &&
        db.lots.some((l) => l.packId === row.id)
      ) {
        assert(
          row.drugId === before.drugId &&
            row.kind === before.kind &&
            row.size === before.size &&
            row.strength === before.strength,
          'Упаковка уже используется в остатках. Добавьте новый вариант в справочник.',
        )
      }
      if (key === 'entries' && before && 'source' in before && 'source' in row && before.sourceKey) {
        assert(
          before.source === row.source &&
            before.sourceKey === row.sourceKey &&
            row.originalDate === before.originalDate,
          'Нельзя менять исходный текст таблицы',
        )
      }
      map.set(row.id, row)
    }
    Object.assign(db, { [key]: [...map.values()] })
  }
  if (change.put?.visits || change.remove?.visits || change.put?.labs) linkVisits(db)
}

export class Store {
  readonly dir: string
  readonly file: string
  db: Db
  constructor(dir: string) {
    this.dir = dir
    this.file = path.join(dir, instance.legacyFile)
    fs.mkdirSync(path.join(dir, 'backups'), { recursive: true })
    if (fs.existsSync(this.file)) {
      this.db = validate(JSON.parse(fs.readFileSync(this.file, 'utf8')))
    } else this.db = emptyDb()
  }
  commit(expected: number, fn: (draft: Db) => void, reason: 'restore' | 'sync' | 'sheet' | 'edit' = 'edit') {
    if (this.db.rev !== expected)
      throw Object.assign(
        Error('В другой вкладке данные изменились. Обновите страницу и повторите действие.'),
        { status: 409 },
      )
    const draft = structuredClone(this.db)
    fn(draft)
    draft.rev = this.db.rev + 1
    const data = validate(draft)
    const temp = this.file + '.' + uid() + '.tmp'
    if (fs.existsSync(this.file)) {
      const backup = path.join(
        this.dir,
        'backups',
        reason === 'edit' ? `day-${today()}.json` : `before-${reason}-${Date.now()}.json`,
      )
      if (!fs.existsSync(backup)) fs.copyFileSync(this.file, backup, fs.constants.COPYFILE_EXCL)
    }
    try {
      fs.writeFileSync(temp, JSON.stringify(data), { encoding: 'utf8', flush: true, flag: 'wx' })
      fs.renameSync(temp, this.file)
    } finally {
      if (fs.existsSync(temp)) fs.unlinkSync(temp)
    }
    this.db = data
    return data
  }
  change(rev: number, cmd: Change) {
    return this.commit(rev, (d) => changeDb(d, cmd))
  }
  restore(rev: number, data: unknown) {
    const clean = validate(data)
    return this.commit(rev, (d) => Object.assign(d, clean), 'restore')
  }
}
