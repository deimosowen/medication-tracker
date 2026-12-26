import fs from 'node:fs'
import path from 'node:path'
import { Store } from '../server/store.js'
import { readSheet, applySheet } from '../server/sheet.js'
import { mapCabinet, mergeCabinet } from '../shared/labs.js'
import { ledger } from '../shared/stock.js'
import { normalize, uid, type Kind } from '../shared/model.js'
import { today } from '../shared/dates.js'

const [input, params] = process.argv.slice(2)
if (!input) throw Error('Укажите путь к исходному XLSX.')
const root = path.resolve(process.env.DATA_DIR ?? 'data/store')
const store = new Store(root)
if (store.db.rev !== 0) throw Error('База уже существует. Воспользуйтесь импортом в разделе «Данные».')
type Setup = {
  asOf: string
  doneOnStart?: boolean
  stock?: { drug: string; kind: Kind; size: number; strength: number; count: number; open?: number }[]
}
const settings: Setup = params ? JSON.parse(fs.readFileSync(params, 'utf8')) : { asOf: today() }
const preview = await readSheet(fs.readFileSync(input), store.db, settings.asOf)
if (preview.conflicts.length || preview.unrecognized.length)
  throw Error('Не все ячейки удалось прочитать. Проверьте файл в приложении.')
const pending = path.join(path.dirname(root), 'cabinet-pending.json')
const labs = fs.existsSync(pending) ? mapCabinet(JSON.parse(fs.readFileSync(pending, 'utf8'))) : []
store.commit(
  0,
  (db) => {
    db.asOf = settings.asOf
    applySheet(db, preview)
    if (settings.doneOnStart)
      for (const e of db.entries) {
        if (e.date === settings.asOf && e.amount !== null) {
          e.state = 'done'
          e.debit = false
        }
      }
    for (const s of settings.stock ?? []) {
      const d = db.drugs.find((d) => normalize(d.name) === normalize(s.drug))
      if (!d) throw Error('Не найден препарат из начальных остатков')
      const p = {
        id: uid(),
        drugId: d.id,
        kind: s.kind,
        size: s.size,
        strength: s.strength,
        name: '',
        archived: false,
      }
      db.packs.push(p)
      db.lots.push({
        id: uid(),
        packId: p.id,
        date: settings.asOf,
        expiry: null,
        count: s.count,
        open: s.open ?? 0,
        note: 'Начальный остаток. Уже учтены отмеченные приёмы за день.',
      })
    }
    if (labs.length) mergeCabinet(db, labs)
  },
  'sheet',
)
const { db } = new Store(root)
const stock = [...new Set(db.packs.map((p) => p.drugId))].map((id) => ledger(db, id).total)
console.log({
  dates: preview.dates,
  drugs: db.drugs.length,
  entries: db.entries.length,
  matchedDays: new Set(db.labs.map((l) => l.visitId).filter(Boolean)).size,
  visits: db.visits.length,
  links: db.visits.filter((v) => v.link).length,
  labs: db.labs.length,
  stock,
})
