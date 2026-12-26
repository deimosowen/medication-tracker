import { type Db } from './model.js'
import { estradiolStats } from './estradiol.js'
import { analyzeTestosterone, defaults, type Preferences } from './testosterone.js'

export type QualityFact = { id: string; count: number; total: number }
// Only labels from this dictionary and aggregate counts can reach the model.
export const factLabels: Record<string, string> = {
  sparse: 'Анализы без точного сопоставления с журналом',
  gap: 'Недостающие похожие наблюдения для выбранного утра',
  limits: 'Результаты только с границей измерения',
  before: 'Анализы без записей в периоде',
  unknown: 'Анализы с неясным порядком или количеством',
  mixed: 'Анализы после разных эфиров в одном периоде',
  imports: 'Сопоставления с записями из исходной таблицы',
  unresolved: 'Сопоставления с незакрытыми планами',
  trials: 'Недостающие строгие проверки на прошлых датах',
  error: 'Проверки, где простой повтор был не хуже модели',
  tablets: 'Анализы второго показателя без предшествующих записей таблеток',
  timing: 'Анализы с неизвестным временем таблетки в день сдачи',
}
export function qualityFacts(db: Db, day: string, at: string, prefs: Preferences = defaults) {
  const r = analyzeTestosterone(db, day, at, prefs)
  const prior = r.rows.filter((row) => row.lab.date < day)
  const e = estradiolStats(db)
  const facts: QualityFact[] = []
  function add(id: string, count: number, total = prior.length) {
    if (count > 0) facts.push({ id, count, total })
  }
  add('sparse', prior.length - r.history.length)
  if (r.context) add('gap', 3 - r.similar.length, 3)
  add('limits', prior.filter((row) => row.reason === 'limit').length)
  add('before', prior.filter((row) => ['before', 'gap'].includes(row.reason)).length)
  add('unknown', prior.filter((row) => ['unknown', 'timing'].includes(row.reason)).length)
  add('mixed', prior.filter((row) => row.reason === 'mixed').length)
  add('imports', r.history.filter((row) => row.context.imported).length, r.history.length)
  add('unresolved', prior.filter((row) => row.reason === 'plan').length)
  if (r.context) add('trials', 5 - r.verified.count, 5)
  add('error', r.trials.filter((t) => t.error >= t.naive).length, r.trials.length)
  add('tablets', e.total - e.matched, e.total)
  add('timing', e.uncertain, e.total)
  return facts
}
