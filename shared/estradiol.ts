import { compareDates, latestFirst, plusDays, today } from './dates.js'
import { exactValue, unitKey } from './labs.js'
import { normalize, type Db, type Entry } from './model.js'

export type HistoryWindow = 7 | 14 | 30

type Timing = 'before' | 'uncertain' | 'after'
function timing(entry: Entry, date: string, time: string): Timing {
  if (entry.date < date) return 'before'
  // В журнале точность до минуты. Даже одинаковые отметки не задают порядок событий.
  if (!entry.time || !time || entry.time === time) return 'uncertain'
  return entry.time < time ? 'before' : 'after'
}

export function estradiolHistory(db: Db, period: HistoryWindow = 14, at = today()) {
  const drugIds = new Set(
    db.drugs
      .filter((d) => [d.name, ...d.aliases].some((name) => /^анастр[ао]зол$/.test(normalize(name))))
      .map((d) => d.id),
  )
  const byDay = new Map<string, Entry[]>()
  for (const e of db.entries) {
    if (!drugIds.has(e.drugId) || (e.state !== 'done' && e.state !== 'recorded')) continue
    const entries = byDay.get(e.date)
    if (entries) entries.push(e)
    else byDay.set(e.date, [e])
  }
  for (const entries of byDay.values()) entries.sort(compareDates)

  return db.labs
    .filter((lab) => lab.date <= at && lab.code === '62E2' && unitKey(lab.unit) === 'пмоль/л')
    .sort(latestFirst)
    .map((lab) => {
      // Период состоит из календарных дней, последний день — дата забора крови.
      const days = Array.from({ length: period }, (_, i) => {
        const date = plusDays(lab.date, i + 1 - period)
        const records = (byDay.get(date) ?? []).map((entry) => ({
          entry,
          timing: timing(entry, lab.date, lab.time),
        }))
        return {
          date,
          records,
          before: records.some((r) => r.timing === 'before'),
          uncertain: records.some((r) => r.timing === 'uncertain'),
        }
      })
      return {
        lab,
        exact: exactValue(lab.value),
        days,
        dayCount: days.filter((d) => d.before).length,
        uncertain: days.some((d) => d.uncertain),
      }
    })
}

// Категории могут пересекаться, если кроме записи с неизвестным временем есть более ранние.
export function estradiolStats(db: Db) {
  const rows = estradiolHistory(db)
  return {
    total: rows.length,
    matched: rows.filter((row) => row.dayCount > 0).length,
    uncertain: rows.filter((row) => row.uncertain).length,
  }
}
