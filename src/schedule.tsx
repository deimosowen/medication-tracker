import { useState } from 'react'
import {
  CalendarPlus,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  Clock3,
  FlaskConical,
  History,
  NotebookPen,
  Plus,
  SkipForward,
  SlidersHorizontal,
} from 'lucide-react'
import { type Entry, titles } from '../shared/model'
import {
  compareDates,
  firstOfMonth,
  firstOfWeek,
  fullDate,
  localDate,
  plusDays,
  shortDate,
  validDay,
  weekDay,
} from '../shared/dates'
import { doseLabel } from './quick'
import { DayEvents, EntryLine } from './entry-list'
import { Dot, IconButton, Button, Add, Head, Empty, Segmented, DrugSelect, CurrentDayButton } from './ui'
import { useApp } from './app-model'
import { styleFor, cx, cap, fmt, weekdays } from './format'
import { browserKey } from './session'

export { EntryLine, DayEvents } from './entry-list'

export function Calendar() {
  const { day, at, setDay, db, open, byId, nav, stocks } = useApp()
  const [filter, setFilter] = useState(''),
    [mode, setMode] = useState<'grid' | 'list' | 'week'>(() => {
      try {
        const view = localStorage.getItem(browserKey('calendar-view-v1'))
        return view === 'week' || view === 'list' ? view : 'grid'
      } catch {
        return 'grid'
      }
    })
  const week = mode === 'week'
  const monday = firstOfWeek(day)
  const sunday = plusDays(monday, 6)
  const inWeek = Array.from({ length: 7 }, (_, i) => plusDays(monday, i))
  const [state, setState] = useState('')
  const [filtersVisible, showFilters] = useState(false)
  const month = firstOfMonth(day)
  const first = firstOfWeek(month)
  const last = plusDays(firstOfMonth(day, 1), -1)
  const end = plusDays(last, 6 - weekDay(last))
  const dates: string[] = []
  for (let d = first; d <= end; d = plusDays(d, 1)) dates.push(d)
  const entries = db.entries
    .filter((e) => (!filter || e.drugId === filter) && (!state || e.state === state))
    .sort(compareDates)
  const visits = new Set([...db.visits, ...db.labs].map((l) => l.date))
  const notes = new Set(db.notes.map((l) => l.date))
  const events = new Map<string, Entry[]>()
  for (const e of entries) {
    if (!events.has(e.date)) events.set(e.date, [])
    events.get(e.date)!.push(e)
  }
  const go = (step: number) => {
    if (week) {
      const target = plusDays(day, step * 7)
      if (validDay(target)) setDay(target)
      return
    }
    const s = firstOfMonth(day, step)
    if (validDay(s)) setDay(s.slice(0, 7) === at.slice(0, 7) ? at : s)
  }
  const chooseDay = (value: string) => {
    setDay(value)
    open({ type: 'entry', date: value, drugId: filter, pickDay: true })
  }
  const chosen = events.get(day) ?? []
  const listed = dates.filter(
    (d) => d >= month && d <= last && (events.has(d) || visits.has(d) || notes.has(d)),
  )
  return (
    <>
      <Head
        title="Календарь"
        sub={
          week
            ? (monday.slice(0, 4) === sunday.slice(0, 4) ? shortDate(monday) : localDate(monday)) +
              ' – ' +
              localDate(sunday)
            : 'Нажмите на дату, чтобы добавить приём'
        }
      >
        <Button
          onClick={() => open({ type: 'entry', date: day < at ? at : day, drugId: filter, repeat: true })}
        >
          <CalendarPlus size={18} />
          Расписание
        </Button>
        <Add onClick={() => open({ type: 'entry', date: day, drugId: filter })}>Добавить приём</Add>
      </Head>
      <section className="panel calendarPanel">
        <div className="calTools">
          <div className="actions">
            <IconButton title={week ? 'Предыдущая неделя' : 'Предыдущий месяц'} onClick={() => go(-1)}>
              <ChevronLeft size={18} />
            </IconButton>
            {week ? (
              <label className="monthPick weekRange">
                {monday.slice(0, 7) === sunday.slice(0, 7) ? Number(monday.slice(8)) : shortDate(monday)} –{' '}
                {shortDate(sunday)}
                <input
                  type="date"
                  aria-label="Неделя с выбранной датой"
                  value={day}
                  onChange={(e) => {
                    if (validDay(e.target.value)) setDay(e.target.value)
                  }}
                />
              </label>
            ) : (
              <label className="monthPick">
                {cap(localDate(month, { month: 'long', year: 'numeric' }))}
                <input
                  type="month"
                  aria-label="Выбрать месяц"
                  value={month.slice(0, 7)}
                  onChange={(e) => {
                    if (validDay(e.target.value + '-01')) setDay(e.target.value + '-01')
                  }}
                />
              </label>
            )}
            <IconButton title={week ? 'Следующая неделя' : 'Следующий месяц'} onClick={() => go(1)}>
              <ChevronRight size={18} />
            </IconButton>
            <CurrentDayButton />
          </div>
          <div className={cx('actions filters monthFilters', filtersVisible && 'expanded')}>
            <Button
              className="compact mobileFilters"
              aria-expanded={filtersVisible}
              onClick={() => showFilters(!filtersVisible)}
              variant={filter || state ? 'light' : 'secondary'}
            >
              <SlidersHorizontal size={15} />
              Фильтры{filter || state ? ' · ' + [filter, state].filter(Boolean).length : ''}
            </Button>
            <DrugSelect all value={filter} onValue={setFilter} />
            <select aria-label="Статус" value={state} onChange={(e) => setState(e.target.value)}>
              <option value="">Все статусы</option>
              {Object.entries(titles).map(([v, t]) => (
                <option key={v} value={v}>
                  {t}
                </option>
              ))}
            </select>
            <Segmented
              label="Вид календаря"
              value={mode}
              onValue={(value) => {
                setMode(value)
                try {
                  localStorage.setItem(browserKey('calendar-view-v1'), value)
                } catch {
                  /* Private browsing can block storage. */
                }
              }}
              items={[
                ['grid', 'Месяц'],
                ['week', 'Неделя'],
                ['list', 'Список'],
              ]}
            />
          </div>
        </div>
        {week ? (
          <div className="weekSchedule">
            {inWeek.map((d) => {
              const rows = events.get(d) ?? []
              const extra = visits.has(d) || notes.has(d)
              return (
                <button
                  key={d}
                  className="weekRow"
                  type="button"
                  disabled={!validDay(d)}
                  aria-label={localDate(d)}
                  aria-current={d === at ? 'date' : undefined}
                  aria-pressed={d === day}
                  aria-description={rows
                    .map((e) => [e.time, byId.get(e.drugId)?.name, titles[e.state]].filter(Boolean).join(' '))
                    .join(', ')}
                  onClick={() => chooseDay(d)}
                >
                  <span className="weekStamp">
                    <b>{shortDate(d)}</b>
                    <small>{d === at ? 'Сегодня' : cap(localDate(d, { weekday: 'long' }))}</small>
                  </span>
                  <span className="weekEvents">
                    {rows.map((e) => {
                      const drug = byId.get(e.drugId)!
                      return (
                        <span
                          key={e.id}
                          className={cx('weekEvent', e.state)}
                          style={styleFor(drug)}
                          title={titles[e.state]}
                        >
                          <Dot drug={drug} />
                          {e.time && <time>{e.time}</time>}
                          <b>{drug.name}</b>
                          <span>
                            {doseLabel(
                              stocks.find((s) => s.drug.id === e.drugId)!,
                              e,
                            )}
                          </span>
                          {e.state === 'done' ? (
                            <CircleCheck size={15} />
                          ) : e.state === 'planned' ? (
                            <Clock3 size={14} />
                          ) : e.state === 'skipped' ? (
                            <SkipForward size={14} />
                          ) : (
                            <History size={14} />
                          )}
                        </span>
                      )
                    })}
                    {extra && (
                      <span className="weekExtras">
                        {visits.has(d) && (
                          <span>
                            <FlaskConical size={14} />
                            Анализы
                          </span>
                        )}
                        {notes.has(d) && (
                          <span>
                            <NotebookPen size={14} />
                            Дневник
                          </span>
                        )}
                      </span>
                    )}
                    {!rows.length && !extra && (
                      <small>{filter || state ? 'Нет совпадений' : 'Нет записей'}</small>
                    )}
                  </span>
                  <Plus size={18} />
                </button>
              )
            })}
          </div>
        ) : mode === 'grid' ? (
          <>
            <div className="monthGrid">
              {weekdays.map((d) => (
                <div key={d} className="dow">
                  {d}
                </div>
              ))}
              {dates.map((d) => {
                const rows = events.get(d) ?? []
                return (
                  <button
                    type="button"
                    key={d}
                    className={cx('calDay', d === at && 'current', (d < month || d > last) && 'off')}
                    aria-label={localDate(d)}
                    title={'Открыть день и добавить приём · ' + fullDate(d)}
                    aria-pressed={d === day}
                    onClick={() => chooseDay(d)}
                  >
                    <span className="calTop">
                      <b>{parseInt(d.slice(-2))}</b>
                      <span>
                        <Plus className="calPlus" size={15} />
                        {notes.has(d) && <NotebookPen size={13} />}
                        {visits.has(d) && <FlaskConical size={14} />}
                      </span>
                    </span>
                    <span className="calEvents">
                      {rows.slice(0, 3).map((e) => (
                        <span
                          className={cx('calEvent', e.state)}
                          key={e.id}
                          style={styleFor(byId.get(e.drugId)!)}
                        >
                          <Dot drug={byId.get(e.drugId)!} />
                          <span>{byId.get(e.drugId)!.name}</span>
                          {e.amount != null && (
                            <em>
                              {fmt(e.amount)} {byId.get(e.drugId)!.unit}
                            </em>
                          )}
                          {e.state === 'done' && <Check size={12} />}
                        </span>
                      ))}
                      {rows.length > 3 && <small>+{rows.length - 3}</small>}
                    </span>
                  </button>
                )
              })}
            </div>
            <div className="legend">
              <span>
                <Check size={13} />
                Выполнено
              </span>
              <span>
                <i className="plannedKey" />
                План
              </span>
              <span>
                <s>Пропущено</s>
              </span>
              <span>
                <FlaskConical size={14} />
                Анализы
              </span>
              <span>
                <NotebookPen size={13} />
                Дневник
              </span>
            </div>
          </>
        ) : (
          <div className="monthlyList">
            {!listed.length && <Empty title="Нет событий в этом месяце" />}
            {listed.map((d) => (
              <div key={d} className="listDay">
                <div className="dayCaption">
                  <h3>{cap(localDate(d, { weekday: 'short', day: 'numeric', month: 'long' }))}</h3>
                  <div className="actions">
                    {visits.has(d) && (
                      <button type="button" className="link" onClick={() => nav('labs/day-' + d)}>
                        Анализы
                      </button>
                    )}
                    {notes.has(d) && (
                      <button className="link" type="button" onClick={() => nav('diary')}>
                        Дневник
                      </button>
                    )}
                    <IconButton
                      title={'Добавить за ' + shortDate(d)}
                      onClick={() => open({ type: 'entry', date: d, drugId: filter })}
                    >
                      <Plus size={16} />
                    </IconButton>
                  </div>
                </div>
                {(events.get(d) ?? []).map((e) => (
                  <EntryLine key={e.id} e={e} />
                ))}
              </div>
            ))}
          </div>
        )}
      </section>
      {mode === 'grid' && (
        <section className="panel dayDetails">
          <div className="sectionTitle">
            <h2>{cap(localDate(day, { weekday: 'long', day: 'numeric', month: 'long' }))}</h2>
            <Button className="compact" onClick={() => open({ type: 'entry', date: day, drugId: filter })}>
              <Plus size={16} />
              Приём
            </Button>
          </div>
          {chosen.map((e) => (
            <EntryLine key={e.id} e={e} />
          ))}
          {!chosen.length && (
            <p className="muted">
              {filter || state ? 'Нет записей по выбранным фильтрам.' : 'На этот день приёмов нет.'}
            </p>
          )}
          <DayEvents />
        </section>
      )}
    </>
  )
}
