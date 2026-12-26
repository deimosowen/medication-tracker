import { strict as assert } from 'node:assert'
import test from 'node:test'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import ExcelJS from 'exceljs'
import { applySheet, readSheet } from '../server/sheet.js'
import { Store, changeDb, validate } from '../server/store.js'
import { emptyDb, isOrderLink, newLab, newEntry } from '../shared/model.js'
import {
  mapCabinet,
  mergeCabinet,
  flagOf,
  exactValue,
  groupLabs,
  nearbyEntries,
  parseRef,
} from '../shared/labs.js'
import { readTextPages, type Mark } from '../shared/pdf.js'
const at = '2025-01-03'
async function example() {
  const wb = new ExcelJS.Workbook()
  wb.addWorksheet('Instructions').addRow(['Example workbook'])
  const ws = wb.addWorksheet('Приёмы')
  ws.addRow(['Дата', 'Энантат', 'Пример Б', 'Таблетки', 'Анализы'])
  ws.addRow([
    new Date('2025-01-01'),
    '10 мг проп',
    '20мг',
    '0,25 мг',
    { text: 'Анализы', hyperlink: 'https://lk3.invitro.ru/orders/abc' },
  ])
  ws.addRow([new Date('2025-01-02'), '- ', '-', 'Приём'])
  ws.addRow(['03.01.2025', '20 мг энка', '30 мг', null, 'анализы'])
  ws.addRow([new Date('2025-01-04'), 'Приём', null, 'ошибка'])
  return Buffer.from(await wb.xlsx.writeBuffer())
}
test('Импорт сохраняет дату, варианты, исходный текст, разделяет отметки и результаты', async () => {
  const db = emptyDb(at)
  const data = await example()
  const p = await readSheet(data, db, at)
  assert.equal(p.dates, 4)
  assert.equal(p.entries.length, 7)
  assert.equal(p.unrecognized.length, 1)
  assert.deepEqual(
    p.drugs.map((d) => d.name),
    ['Пропионат', 'Пример Б', 'Таблетки', 'Энантат'],
  )
  assert.deepEqual(
    p.entries.map((e) => e.amount),
    [10, 20, 0.25, null, 20, 30, null],
  )
  assert.equal(p.entries[2].source, '0,25 мг')
  assert.equal(p.entries[2].state, 'recorded')
  assert.equal(p.entries.at(-1)?.state, 'planned')
  assert.ok(p.entries.every((e) => !e.debit))
  assert.equal(p.visits.length, 2)
  assert.equal(p.visits[0].link, 'https://lk3.invitro.ru/orders/abc')
  assert.equal(p.visits[1].link, '')
  applySheet(db, p)
  assert.equal(db.labs.length, 0)
  assert.doesNotThrow(() => validate(db, at))
  const again = await readSheet(data, db, at)
  assert.deepEqual([again.entries.length, again.visits.length, again.skipped], [0, 0, 9])
  const removed = db.entries[0]
  changeDb(db, { remove: { entries: [removed.id] } })
  assert.equal((await readSheet(data, db, at)).entries.length, 0)
  db.entries[0].source = 'прошлая версия'
  assert.equal((await readSheet(data, db, at)).conflicts.length, 1)
})
test('Чужие файлы и неправильные заголовки не изменяют базу', async () => {
  const db = emptyDb(at)
  await assert.rejects(readSheet(Buffer.from('not xlsx'), db))
  const wb = new ExcelJS.Workbook()
  wb.addWorksheet('таблица').addRow(['Номер', 'Дата'])
  await assert.rejects(readSheet(Buffer.from(await wb.xlsx.writeBuffer()), db), /Дата/)
  assert.equal(db.drugs.length, 0)
})
test('Ссылки на заказы разрешены только на двух адресах ИНВИТРО', () => {
  assert.equal(isOrderLink('https://www.invitro.ru/profile/orders/123-45/'), true)
  for (const s of [
    'http://lk3.invitro.ru/orders/1',
    'https://lk3.invitro.ru.evil.invalid/orders/0',
    'https://www.invitro.ru/other',
    'javascript:void(0)',
    'https://name@lk3.invitro.ru/orders/0',
  ])
    assert.equal(isOrderLink(s), false)
})
const raw = {
  inz: '1',
  time: '2025-01-03T08:30:00',
  code: 'AA',
  shortName: 'Тестовый показатель',
  value: '2,5',
  unit: 'г/л',
  refMin: '1',
  refMax: '3',
  refText: '1 - 3',
  outbound: false,
  laboratoryComment: 'примечание',
}
test('ИНВИТРО. Повторный заказ обновляется, ручные записи остаются', () => {
  const db = emptyDb(at)
  db.visits.push({ id: 'day', date: at, label: 'Анализы', link: '', sourceKey: '' })
  db.labs.push({ ...newLab(at), name: 'Вручную', value: '10' })
  assert.equal(mergeCabinet(db, mapCabinet([raw, raw])).added, 1)
  const id = db.labs[1].id
  assert.equal(db.labs[1].visitId, 'day')
  assert.equal(db.labs[1].comment, 'примечание')
  assert.equal(mergeCabinet(db, mapCabinet([raw])).same, 1)
  assert.equal(mergeCabinet(db, mapCabinet([{ ...raw, value: '3,5', outbound: true }])).updated, 1)
  assert.equal(db.labs.length, 2)
  assert.equal(db.labs[1].id, id)
  assert.equal(flagOf(db.labs[1]), 'high')
  assert.throws(() => changeDb(db, { remove: { labs: [id] } }), /нельзя удалить/)
  assert.throws(() => changeDb(db, { put: { labs: [{ ...db.labs[1], origin: 'manual' }] } }))
  assert.equal(db.labs[0].value, '10')
})
test('Неизвестный ответ кабинета или неоднозначный дубль прерывает загрузку', () => {
  assert.throws(() => mapCabinet({ oops: 1 }))
  assert.throws(() => mapCabinet([raw, { ...raw, value: '' }]))
  assert.throws(() => mapCabinet([{ ...raw, time: '2025-02-29' }]))
  assert.throws(() => mergeCabinet(emptyDb(at), mapCabinet([raw, { ...raw, value: '3' }])))
})
test('Строгий предел, односторонние границы, знак сравнения и отсутствие референса', () => {
  assert.deepEqual(parseRef('0,1 – 2.5'), { low: 0.1, high: 2.5 })
  assert.deepEqual(parseRef('< 5'), { low: null, high: 5 })
  const base = { ...newLab(at), name: 'A', value: '5' }
  assert.equal(flagOf(base), 'unknown')
  assert.equal(flagOf({ ...base, ref: '< 5' }), 'high')
  assert.equal(flagOf({ ...base, ref: '≤ 5' }), 'normal')
  assert.equal(flagOf({ ...base, low: 6 }), 'low')
  assert.equal(flagOf({ ...base, value: '> 5', flag: true }), 'out')
  assert.equal(flagOf({ ...base, ref: 'СМ.КОММ', low: 0, high: 0 }), 'unknown')
  assert.equal(exactValue('> 1,01'), null)
  assert.equal(exactValue('ОТРИЦ.'), null)
  assert.equal(exactValue('12,34'), 12.34)
})
test('Иные единицы не попадают в сравнение, значения с ограничением не дают разницу', () => {
  const a = mapCabinet([raw])[0]
  const b = { ...a, date: '2025-01-04', value: '300', unit: 'мг/л' }
  const c = { ...a, date: '2025-01-05', value: '3' }
  let g = groupLabs([a, b, c])[0]
  assert.equal(g.same.length, 2)
  assert.equal(g.delta, 0.5)
  g = groupLabs([a, b, { ...c, value: '<3' }])[0]
  assert.equal(g.delta, null)
})
test('Окно сопоставления не включает будущие, плановые и слишком старые записи', () => {
  const rows = ['2024-12-27', '2024-12-28', at, at, at, '2025-01-04'].map((date, i) => ({
    ...newEntry('a', date),
    time: i === 3 ? '10:01' : '',
    state: i === 4 ? ('planned' as const) : ('done' as const),
  }))
  const result = nearbyEntries(rows, { date: at, time: '10:00' }, 7)
  assert.deepEqual(
    result.map((e) => e.date),
    [at, '2024-12-28'],
  )
})
test('Бланк с колонкой предыдущих результатов. Звёздочка и текстовый комментарий', () => {
  const row = (y: number, values: [number, string][]): Mark[] => values.map(([x, text]) => ({ x, y, text }))
  const page = [
    ...row(750, [
      [20, 'ИНЗ:'],
      [160, '1234'],
    ]),
    ...row(730, [
      [20, 'Дата взятия образца:'],
      [165, '03.01.2025 09:00'],
    ]),
    ...row(660, [
      [22, 'Исследование'],
      [135, 'Результат'],
      [206, 'Предыдущий'],
      [322, 'Единицы'],
      [379, 'Референсные'],
      [459, 'Комментарий'],
    ]),
    ...row(634, [
      [22, 'Пример'],
      [135, '0,1*'],
      [206, '100'],
      [322, 'мг'],
      [379, '1 - 2'],
      [453, 'Первая'],
    ]),
    ...row(624, [[453, 'строка']]),
  ]
  const extracted = readTextPages([page], [])
  assert.equal(extracted.date, at)
  assert.equal(extracted.time, '09:00')
  assert.equal(extracted.rows[0].flag, true)
  assert.equal(extracted.rows[0].value, '0,1')
  assert.equal(extracted.rows[0].comment, 'Первая строка')
  assert.equal(extracted.rows[0].order, '1234')
  assert.throws(() => readTextPages([[]], []), /текстом/)
})
test('Атомарное сохранение, проверка версии, отказ при некорректном восстановлении и резервная копия', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'medlog-test-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const store = new Store(dir)
  const first = await readSheet(await example(), store.db, at)
  store.commit(0, (db) => applySheet(db, first))
  const copy = structuredClone(store.db)
  assert.throws(() => store.change(0, { put: { entries: [] } }), /другой вкладке/)
  const e = store.db.entries[0]
  assert.throws(() => store.change(1, { put: { entries: [{ ...e, amount: -8 }] } }))
  assert.equal(store.db.rev, 1)
  store.change(1, { remove: { entries: [e.id] } })
  assert.equal(new Store(dir).db.entries.length, 6)
  assert.throws(() => store.restore(2, { entries: [] }))
  assert.equal(store.db.entries.length, 6)
  store.restore(2, copy)
  assert.equal(new Store(dir).db.entries.length, 7)
  assert.equal(store.db.rev, 3)
  assert.ok(fs.readdirSync(path.join(dir, 'backups')).some((f) => f.startsWith('before-restore-')))
})
test('Одинаковый результат PDF с номером заказа получает код из кабинета без дубля', () => {
  const db = emptyDb(at)
  const l = mapCabinet([raw])[0]
  db.labs.push({ ...l, origin: 'pdf', value: '2.50', code: '', comment: '' })
  assert.equal(mergeCabinet(db, mapCabinet([raw])).updated, 1)
  assert.equal(db.labs.length, 1)
  assert.equal(db.labs[0].origin, 'invitro')
  assert.equal(db.labs[0].id, l.id)
  assert.equal(db.labs[0].comment, raw.laboratoryComment)
  assert.equal(mergeCabinet(db, mapCabinet([raw])).same, 1)
  for (const different of [
    { order: '' },
    { order: '2' },
    { value: '>2.5' },
    { value: '2.6' },
    { unit: 'мг/л' },
    { date: '2025-01-02' },
  ]) {
    const other = emptyDb(at)
    other.labs.push({ ...l, ...different, origin: 'pdf' })
    assert.equal(mergeCabinet(other, mapCabinet([raw])).added, 1)
    assert.equal(other.labs.length, 2)
  }
})
test('Связь с календарём обновляется при переносе отметки и сохраняет исходные результаты', () => {
  const db = emptyDb(at)
  mergeCabinet(db, mapCabinet([raw]))
  const v = { id: 'v', date: at, label: 'Сдача', link: '', sourceKey: '' }
  changeDb(db, { put: { visits: [v] } })
  assert.equal(db.labs[0].visitId, 'v')
  changeDb(db, { put: { visits: [{ ...v, date: '2025-01-02' }] } })
  assert.equal(db.labs[0].visitId, null)
  assert.equal(db.labs[0].date, at)
  mergeCabinet(db, mapCabinet([{ ...raw, time: '2025-01-02T08:30:00' }]))
  assert.equal(db.labs[0].visitId, 'v')
  changeDb(db, { remove: { visits: ['v'] } })
  assert.equal(db.labs[0].visitId, null)
  assert.equal(db.labs[0].origin, 'invitro')
  assert.doesNotThrow(() => validate(db, at))
})
