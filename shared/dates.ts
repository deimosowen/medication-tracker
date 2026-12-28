export function isoLocal(d = new Date()) {
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-')
}
// Calendar days and the "now" button share the installation's wall clock.
// A bare server process uses its own local time, as does a standalone browser fixture.
let configuredClock: Intl.DateTimeFormat | undefined
export function setJournalZone(zone: string | undefined) {
  configuredClock = zone
    ? new Intl.DateTimeFormat('en-GB', {
        timeZone: zone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      })
    : undefined
}
export function journalMoment(d = new Date()) {
  if (!configuredClock) return { date: isoLocal(d), time: d.toTimeString().slice(0, 5) }
  const data = Object.fromEntries(configuredClock.formatToParts(d).map(({ type, value }) => [type, value]))
  return { date: [data.year, data.month, data.day].join('-'), time: data.hour + ':' + data.minute }
}
export const today = () => journalMoment().date
export const dayMs = (s: string) => Date.parse(s + 'T00:00:00Z')
export const validDay = (s: string) =>
  /^(?:19|20|21)\d{2}-\d{2}-\d{2}$/.test(s) &&
  Number.isFinite(dayMs(s)) &&
  new Date(dayMs(s)).toISOString().slice(0, 10) === s
export const plusDays = (s: string, n: number) => new Date(dayMs(s) + n * 86400000).toISOString().slice(0, 10)
export const daysApart = (a: string, b: string) => Math.round((dayMs(b) - dayMs(a)) / 86400000)
export const weekDay = (s: string) => (new Date(dayMs(s)).getUTCDay() + 6) % 7
export const firstOfWeek = (s: string) => plusDays(s, -weekDay(s))
export function firstOfMonth(s: string, delta = 0) {
  const d = new Date(dayMs(s.slice(0, 7) + '-01'))
  d.setUTCMonth(d.getUTCMonth() + delta)
  return d.toISOString().slice(0, 10)
}
export function localDate(
  s: string,
  options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long', year: 'numeric' },
) {
  return new Date(dayMs(s))
    .toLocaleDateString('ru-RU', { ...options, timeZone: 'UTC' })
    .replace(/\s*г\.$/, '')
}
export const shortDate = (s: string) => localDate(s, { day: 'numeric', month: 'short' }).replace(/\.$/, '')
export const fullDate = (s: string) => s.split('-').reverse().join('.')
export const compareDates = (a: { date: string; time?: string }, b: { date: string; time?: string }) =>
  (a.date + (a.time || '')).localeCompare(b.date + (b.time || ''))
export const latestFirst = (a: { date: string; time?: string }, b: { date: string; time?: string }) =>
  compareDates(b, a)

export type Repeat = {
  type: 'once' | 'every' | 'week'
  from: string
  until: string
  interval: number
  weekdays: number[]
}
export function datesFor(repeat: Repeat): string[] {
  const { type, from, until, interval, weekdays } = repeat
  if (!validDay(from)) throw Error('Выберите дату')
  if (type === 'once') return [from]
  if (!validDay(until) || until < from) throw Error('Дата окончания не может быть раньше начала')
  if (daysApart(from, until) > 3660) throw Error('Один период ограничен десятью годами')
  if (type === 'every' && (!Number.isInteger(interval) || interval < 1))
    throw Error('Укажите интервал в целых днях')
  if (type === 'week' && !weekdays.length) throw Error('Выберите дни недели')
  const result: string[] = []
  for (let i = 0; i <= daysApart(from, until); i += type === 'every' ? interval : 1) {
    const d = plusDays(from, i)
    if (type === 'every' || weekdays.includes(weekDay(d))) result.push(d)
  }
  if (!result.length) throw Error('В этом периоде нет выбранных дней недели')
  return result
}
