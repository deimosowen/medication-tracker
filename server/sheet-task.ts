import type { ImportSettings } from './instance.js'
import { readSheet } from './sheet.js'
import type { Db } from '../shared/model.js'

// A short-lived parser receives one workbook and its caller's journal over IPC.
process.once(
  'message',
  async ({ input, db, options }: { input: Buffer; db: Db; options: ImportSettings }) => {
    try {
      const data = await readSheet(input, db, undefined, options)
      if (Buffer.byteLength(JSON.stringify(data)) > 10 * 1024 * 1024) throw Error('Слишком большая таблица.')
      process.send?.({ data })
    } catch (e) {
      const allowed =
        e instanceof Error &&
        /^(Не удалось прочитать|В ячейке|На листе|Слишком большая таблица|После названий|Названия колонок)/.test(
          e.message,
        )
      process.send?.({ error: allowed ? e.message : 'Проверьте содержимое таблицы.' })
    }
  },
)
