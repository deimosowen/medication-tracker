import test from 'node:test'
import assert from 'node:assert/strict'
import { emptyDb, newEntry, newLab, type Lab, type Visit } from '../shared/model.js'
import { groupLabs, labDelta, linkVisits, mergeCabinet, nearbyByDrug } from '../shared/labs.js'
import { visitForResult, visitIndex } from '../shared/lab-visits.js'
import { labCatalog } from '../shared/lab-identity.js'
import { readTextPages, reviewPdf, type Mark } from '../shared/pdf.js'

const date = '2025-03-10'
const lab = (changes: Partial<Lab> = {}): Lab => ({
  ...newLab(date),
  name: 'Проба',
  unit: 'мг/л',
  value: '2',
  ...changes,
})
const mark = (id: string): Visit => ({
  id,
  date,
  label: id,
  sourceKey: '',
  link: 'https://lk3.invitro.ru/orders/' + id,
})

test('Один визит определяется по дате, при нескольких нужна проверенная связь', () => {
  const db = emptyDb(date)
  const a = mark('a')
  const b = mark('b')
  const record = lab()
  db.labs.push(record)
  db.visits.push(a)
  assert.equal(visitForResult(db.visits, record), a)
  linkVisits(db)
  assert.equal(record.visitId, 'a')
  db.visits.push(b)
  assert.equal(visitForResult(db.visits, record), a)
  linkVisits(db)
  assert.equal(record.visitId, null)
  for (const visits of [
    [a, b],
    [b, a],
  ]) {
    assert.equal(visitIndex(visits).get(date), null)
    assert.equal(visitForResult(visits, record), undefined)
    assert.equal(visitForResult(visits, { date, visitId: 'b' }), b)
  }
  assert.equal(visitForResult([a], { date, visitId: 'b' }), undefined)
  assert.equal(visitForResult([a], { date: '2025-03-11', visitId: 'a' }), undefined)
  const incoming = lab({ code: 'A', order: '123', origin: 'invitro' })
  mergeCabinet(db, [incoming])
  assert.equal(db.labs.at(-1)?.visitId, null)
  db.visits = [b]
  linkVisits(db)
  assert.ok(db.labs.every((r) => r.visitId === 'b'))
})

test('Для изменения нужны два точных значения одного показателя с известной общей единицей', () => {
  const cases: [Partial<Lab>, Partial<Lab>, number | null][] = [
    [{}, { value: '3,5', unit: 'мг / л' }, 1.5],
    [{ value: '2,5' }, { value: '2.5' }, 0],
    [{ unit: '' }, { unit: '', value: '3' }, null],
    [{ unit: ' ' }, { unit: ' ', value: '3' }, null],
    [{}, { unit: 'г/л' }, null],
    [{}, { value: '<3' }, null],
    [{ value: '>2' }, {}, null],
    [{ value: 'Отриц.' }, {}, null],
  ]
  for (const [left, right, expected] of cases) {
    const a = lab({ ...left, date: '2025-03-09' })
    const b = lab(right)
    assert.equal(labDelta(a, b), expected)
    assert.equal(groupLabs([b, a])[0].delta, expected)
  }
  assert.equal(labDelta(lab({ code: 'A' }), lab({ code: 'B' })), null)
})

const pdfPage: Mark[] = [
  { x: 10, y: 680, text: 'Исследование' },
  { x: 120, y: 680, text: 'Результат' },
  { x: 210, y: 680, text: 'Единицы' },
  { x: 10, y: 620, text: 'Проба' },
  { x: 120, y: 620, text: '2' },
  { x: 210, y: 620, text: 'мг/л' },
]

test('PDF и ручной ввод не назначают код по позиции записи в журнале', () => {
  const a = lab({ code: 'A', date: '2025-02-01' })
  const b = lab({ code: 'B', name: ' ПРОБА ', date: '2025-02-02' })
  for (const history of [
    [a, b],
    [b, a],
  ]) {
    assert.deepEqual(labCatalog(history)('проба'), { code: '', unit: '', ambiguous: true })
    const report = readTextPages([pdfPage], history)
    assert.equal(report.rows[0].code, '')
    const preview = reviewPdf({ ...report, date }, history, [])
    assert.equal(preview.rows[0].ambiguous, true)
    assert.equal(preview.selected[0].code, '')
    assert.equal(preview.selected[0].date, date)
  }
  const bothUnits = [a, { ...a, unit: 'г/л' }]
  assert.deepEqual(labCatalog(bothUnits)('проба'), { code: 'A', unit: '', ambiguous: false })
  const report = readTextPages([pdfPage], [a])
  assert.equal(report.rows[0].code, 'A')
  report.rows[0].name = 'Другой'
  assert.equal(reviewPdf({ ...report, date }, [a], []).selected[0].code, '')
})

test('Повторяющиеся строки PDF, правки и исключения учитываются до сохранения', () => {
  const a = lab()
  const b = lab({ value: '3' })
  const report = { rows: [a, b], date }
  const preview = reviewPdf(report, [], [])
  assert.equal(preview.rows[1].differs, true)
  assert.deepEqual(
    preview.selected.map((l) => l.id),
    [a.id],
  )
  assert.deepEqual(
    reviewPdf(report, [], [a.id]).selected.map((l) => l.id),
    [b.id],
  )
  const prior = reviewPdf(report, [lab({ value: '2,0' })], [])
  assert.equal(prior.rows[0].differs, false)
  assert.equal(prior.selected.length, 0)
})

test('Два кода в одном заказе не подменяют исходный PDF без кода', () => {
  for (const codes of [
    ['A', 'B'],
    ['B', 'A'],
  ]) {
    const db = emptyDb(date)
    const original = lab({ origin: 'pdf', order: '123' })
    db.labs.push(original)
    const incoming = codes.map((code) => lab({ code, order: '123', origin: 'invitro' }))
    const result = mergeCabinet(db, incoming)
    assert.equal(result.added, 2)
    assert.equal(original.origin, 'pdf')
    assert.equal(original.code, '')
    assert.equal(mergeCabinet(db, incoming).same, 2)
  }
})

test('Сравнение и карточка используют одни итоги по фактам, пропускам и неизвестным количествам', () => {
  const entry = newEntry('a', date)
  const groups = nearbyByDrug(
    [
      { ...entry, state: 'done', amount: 2 },
      { ...entry, state: 'done', time: '11:00', amount: 10 },
      { ...entry, state: 'skipped', amount: 4 },
      { ...entry, state: 'recorded', amount: null },
      { ...entry, state: 'planned', amount: 2 },
    ],
    { date, time: '09:00' },
    7,
  )
  const { list, ...totals } = groups.get('a')!
  assert.equal(list.length, 3)
  assert.deepEqual(totals, { count: 2, skipped: 1, amount: 2, missing: 1 })
})
