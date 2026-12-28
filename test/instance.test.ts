import { strict as assert } from 'node:assert'
import test from 'node:test'
import ExcelJS from 'exceljs'
import { instanceOptions, parseImportSettings } from '../server/instance.js'
import { applySheet, readSheet } from '../server/sheet.js'
import { validate, changeDb } from '../server/store.js'
import { emptyDb } from '../shared/model.js'
import { journalMoment, setJournalZone } from '../shared/dates.js'

test('Настройки установки не позволяют вставлять разметку и пути', () => {
  const env = instanceOptions({
    MEDLOG_NAME: 'Моя аптечка',
    MEDLOG_NAMESPACE: 'example',
    MEDLOG_DEFAULT_TIME: '08:15',
    MEDLOG_LEGACY_FILE: 'records.json',
  })
  assert.equal(env.name, 'Моя аптечка')
  assert.equal(env.assumedTime, '08:15')
  assert.equal(env.namespace, 'example')
  for (const invalid of [
    { MEDLOG_NAMESPACE: 'x\ninvalid' },
    { MEDLOG_LEGACY_FILE: '../db.json' },
    { MEDLOG_DEFAULT_TIME: '25:00' },
    { MEDLOG_NAME: '"><script>' },
    { MEDLOG_IMPORT_OPTIONS: '{"unknown":true}' },
  ])
    assert.throws(() => instanceOptions(invalid), /Invalid MedLog/)
})
test('Время и день журнала согласованы при переходе через полночь', () => {
  const stamp = new Date('2024-02-29T22:15:00Z')
  try {
    setJournalZone('UTC')
    assert.deepEqual(journalMoment(stamp), { date: '2024-02-29', time: '22:15' })
    setJournalZone('Asia/Tokyo')
    assert.deepEqual(journalMoment(stamp), { date: '2024-03-01', time: '07:15' })
    assert.equal(journalMoment(new Date('2024-02-29T15:00:00Z')).time, '00:00')
  } finally {
    setJournalZone(undefined)
  }
})
test('Смена конфигурации не удваивает импорт и не возвращает удалённые строки', async () => {
  const day = '2024-02-15'
  const wb = new ExcelJS.Workbook()
  wb.addWorksheet('Инструкция').addRow(['Example'])
  const sheet = wb.addWorksheet('Журнал')
  sheet.addRow(['Дата', 'Пример', 'Анализы'])
  sheet.addRow([day, 'Приём', 'Отметка'])
  sheet.addRow(['2024-02-16', '5 мг', 'Отметка'])
  const data = Buffer.from(await wb.xlsx.writeBuffer())
  const db = emptyDb(day)
  const original = parseImportSettings({
    source: 'old',
    sheets: ['журнал'],
    presets: [{ name: 'Пример', aliases: ['Пр.'], form: 'tablet', unit: 'мг', color: 1 }],
  })
  const newer = parseImportSettings({ sheets: ['Журнал'], previousSources: ['old'] })
  applySheet(db, await readSheet(data, db, day, original))
  assert.equal(db.drugs[0].form, 'tablet')
  assert.deepEqual(db.drugs[0].aliases, ['Пр.'])
  assert.equal(db.entries.length, 2)
  assert.equal(db.visits.length, 2)
  const keep = db.entries[0].sourceKey
  changeDb(db, { remove: { entries: [db.entries[1].id], visits: [db.visits[0].id] } })
  const next = await readSheet(data, db, day, newer)
  assert.deepEqual([next.skipped, next.entries.length, next.visits.length, next.drugs.length], [4, 0, 0, 0])
  assert.equal(validate(db, day).entries[0].sourceKey, keep)
  sheet.getCell('B2').value = '2 мг'
  const modified = await readSheet(Buffer.from(await wb.xlsx.writeBuffer()), db, day, newer)
  assert.equal(modified.conflicts.length, 1)
  assert.equal(modified.entries.length, 0)
})
