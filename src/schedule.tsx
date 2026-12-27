import { useMemo, useState } from 'react'
import { Decimal } from 'decimal.js'
import {
  ArrowLeftRight,
  CalendarPlus,
  Check,
  ChevronLeft,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  Clock3,
  FlaskConical,
  History,
  Minus,
  NotebookPen,
  Pencil,
  PackagePlus,
  Plus,
  RotateCcw,
  SkipForward,
  SlidersHorizontal,
} from 'lucide-react'
import {
  type Entry,
  type Change,
  formTitle,
  newEntry,
  parseNumber,
  physicalUnit,
  plural,
  titles,
  uid,
} from '../shared/model'
import {
  type Repeat,
  compareDates,
  datesFor,
  firstOfMonth,
  firstOfWeek,
  fullDate,
  localDate,
  plusDays,
  shortDate,
  validDay,
  weekDay,
} from '../shared/dates'
import { balanceText, consume } from '../shared/stock'
import { entryBalances, recentAmounts } from '../shared/entry-tools'
import { QuickPicks, CopyReview, EditorBack, doseLabel } from './quick'
import {
  Add,
  Button,
  CheckField,
  CurrentDayButton,
  DateField,
  Dot,
  DrugIcon,
  DrugSelect,
  Empty,
  Field,
  Form,
  Head,
  Hint,
  IconButton,
  Modal,
  NoteField,
  Num,
  Remove,
  Segmented,
  cap,
  cx,
  fmt,
  inputNum,
  message,
  numeric,
  styleFor,
  useApp,
  useConfirm,
  type ModalState,
  browserKey,
} from './core'

const weekdays = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']
export function EntryLine({
  e,
  showDate = false,
  agenda = false,
}: {
  e: Entry
  showDate?: boolean
  agenda?: boolean
}) {
  const { byId, open, save, toast, at, db, stocks } = useApp()
  const d = byId.get(e.drugId)!
  const dose = doseLabel(
    stocks.find((s) => s.drug.id === d.id)!,
    e,
  )
  const edit = () => open({ type: 'entry', entry: e })
  const quick = async (state: Entry['state']) => {
    const row = { ...e, state, debit: false }
    try {
      await save(
        { put: { entries: [row] } },
        state === 'skipped' ? 'Пропущено без списания' : 'Отметка снята',
        { put: { entries: [e] } },
      )
    } catch (err) {
      toast(message(err))
    }
  }
  return (
    <div className={cx('entryLine', e.state)}>
      <button type="button" className="entryMain" onClick={edit} title="Изменить запись">
        {agenda && (
          <span className="agendaTime">{e.time || <Clock3 size={16} aria-label="Без времени" />}</span>
        )}
        <DrugIcon drug={d} size={agenda ? 40 : 42} />
        <span className="entryInfo">
          <b>
            {d.name}
            {agenda && e.time && <time className="agendaInlineTime">{e.time}</time>}
          </b>
          <small>
            {[showDate ? shortDate(e.date) : '', agenda ? '' : e.time, agenda ? '' : formTitle[d.form], dose]
              .filter(Boolean)
              .join(' · ')}
          </small>
          {(e.site || e.note) && (
            <span className="entryNote">{[e.site, e.note].filter(Boolean).join(' · ')}</span>
          )}
        </span>
      </button>
      <div className="rowActions">
        {e.state === 'planned' ? (
          <>
            {e.date <= at ? (
              <Button
                className="compact"
                variant="success"
                onClick={() => open({ type: 'entry', action: 'done', entry: e })}
              >
                <Check size={16} />
                Отметить
              </Button>
            ) : e.amount == null ? (
              <Button className="compact" variant="light" onClick={edit}>
                Указать количество
              </Button>
            ) : (
              <span className="stateBadge planned">
                <Clock3 size={15} />
                По плану
              </span>
            )}
            <button
              type="button"
              className="skipButton"
              aria-label={`Пропустить · ${d.name}`}
              onClick={() => void quick('skipped')}
            >
              <SkipForward size={15} />
              Пропустить
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className={cx('stateBadge', e.state)}
              onClick={edit}
              title={
                e.debit
                  ? 'Списано из запаса'
                  : e.state === 'done' && e.date === db.asOf
                    ? 'Уже учтено в начальном остатке'
                    : 'Без списания'
              }
            >
              {e.state === 'done' ? (
                <CircleCheck size={15} />
              ) : e.state === 'skipped' ? (
                <Minus size={15} />
              ) : (
                <History size={15} />
              )}
              {titles[e.state]}
            </button>
            {e.state === 'skipped' ? (
              <IconButton title="Вернуть в план" onClick={() => void quick('planned')}>
                <RotateCcw size={16} />
              </IconButton>
            ) : null}
          </>
        )}
        <IconButton title={`Изменить · ${d.name}`} onClick={edit}>
          <Pencil size={15} />
        </IconButton>
      </div>
    </div>
  )
}
export function DayEvents({ short = false, date }: { short?: boolean; date?: string }) {
  const { db, day: chosen, open, nav } = useApp()
  const day = date ?? chosen
  const labs = db.labs.filter((l) => l.date === day)
  const visit = db.visits.find((v) => v.date === day)
  const notes = db.notes.filter((n) => n.date === day)
  return (
    <>
      {(visit || labs.length > 0) && (
        <button type="button" className="detailLink labLine" onClick={() => nav('labs/day-' + day)}>
          <FlaskConical size={18} />
          <span>
            Анализы ·{' '}
            {labs.length
              ? `${labs.length} ${plural(labs.length, ['результат', 'результата', 'результатов'])}`
              : 'отметка в календаре'}
          </span>
          <ChevronRight size={17} />
        </button>
      )}
      {notes.map((n) => (
        <button
          type="button"
          key={n.id}
          className="detailLink"
          onClick={() => open({ type: 'note', note: n })}
        >
          <NotebookPen size={17} />
          <span>
            {[
              n.time,
              n.note,
              n.weight && n.weight + ' кг',
              n.sys && n.sys + '/' + n.dia,
              n.pulse && n.pulse + ' уд/мин',
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
          <ChevronRight size={17} />
        </button>
      ))}
      {!short && (
        <div className="inlineLinks">
          <button type="button" className="link" onClick={() => open({ type: 'visit', date: day, visit })}>
            <FlaskConical size={15} />
            {visit ? 'Отметка об анализах' : 'Добавить анализы'}
          </button>
          <button type="button" className="link" onClick={() => open({ type: 'note', date: day })}>
            <NotebookPen size={15} />
            Запись в дневник
          </button>
        </div>
      )}
    </>
  )
}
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

type EntryAction = Extract<ModalState, { type: 'entry' }>

function DaySheet({ date, filter, picking }: { date: string; filter?: string; picking?: boolean }) {
  const { db, at, open, byId, stocks } = useApp()
  const entries = db.entries.filter((e) => e.date === date).sort(compareDates)
  const canAdd = db.drugs.some((d) => !d.archived)
  const choices = stocks
    .filter(
      (s) =>
        !s.drug.archived &&
        s.drug.id !== filter &&
        !entries.some((e) => e.drugId === s.drug.id) &&
        !recentAmounts(db.entries, s.drug.id, date, at).length,
    )
    .slice(0, 4)
  const add = (id: string) => open({ type: 'entry', date, drugId: id })
  const weekday = cap(localDate(date, { weekday: 'long' }))
  const existing = entries.length > 0 && (
    <details className="sheetExisting" open={picking}>
      <summary>
        Записи за день <span>· {entries.length}</span>
        <ChevronDown size={17} />
      </summary>
      {entries.map((e) => (
        <EntryLine key={e.id} e={e} />
      ))}
    </details>
  )
  return (
    <Modal title={localDate(date)} sub={date === at ? 'Сегодня · ' + weekday : weekday}>
      <div className="modalContent daySheet" key={date + String(!!picking)}>
        {picking && existing}
        {filter && byId.has(filter) && !byId.get(filter)!.archived && (
          <Button variant="light" onClick={() => add(filter)}>
            <Plus size={16} />
            Добавить · {byId.get(filter)!.name}
          </Button>
        )}
        <QuickPicks date={date} all />
        <div className="chooseDrug">
          <h3>{entries.length ? 'Ещё один приём' : 'Новый приём'}</h3>
          {canAdd ? (
            <>
              {!!choices.length && (
                <div className="chooseGrid">
                  {choices.map(({ drug: d, physical, balances }) => (
                    <button type="button" className="pickDrug" key={d.id} onClick={() => add(d.id)}>
                      <DrugIcon drug={d} size={34} />
                      <span>
                        <b>{d.name}</b>
                        <small>{balances.length ? physical || 'Нет в наличии' : formTitle[d.form]}</small>
                      </span>
                      <Plus size={16} />
                    </button>
                  ))}
                </div>
              )}
              <DrugSelect value="" onValue={add} placeholder="Выбрать из справочника" />
            </>
          ) : (
            <Button onClick={() => open({ type: 'drug' })}>
              <Plus size={15} />
              Создать препарат
            </Button>
          )}
        </div>
        {!picking && existing}
        <div className="sheetLinks">
          <DayEvents date={date} />
          <div className="inlineLinks pickerExtras">
            {canAdd && (
              <button
                type="button"
                className="link"
                onClick={() => open({ type: 'entry', date, repeat: true })}
              >
                <CalendarPlus size={16} />
                Расписание
              </button>
            )}
            {canAdd && (
              <button type="button" className="link" onClick={() => open({ type: 'stock' })}>
                <PackagePlus size={16} />
                Пополнить запас
              </button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  )
}

export function EntryModal({ data }: { data: EntryAction }) {
  const { at } = useApp()
  const date = data.date ?? at
  if (data.copyIds?.length) return <CopyReview date={date} ids={data.copyIds} />
  if (data.pickDay || (!data.entry && !data.drugId && !data.repeat))
    return <DaySheet date={date} filter={data.drugId} picking={data.pickDay} />
  return <EntryForm key={data.entry?.id ?? data.drugId ?? 'repeat'} data={data} />
}

function EntryForm({ data }: { data: EntryAction }) {
  const { db, at, byId, open, save, stocks, setDay } = useApp()
  const confirm = useConfirm()
  const row = data.entry
  const [drugId, setDrug] = useState(row?.drugId || data.drugId || '')
  const [date, setDate] = useState(row?.date ?? data.date ?? at)
  const [time, setTime] = useState(row?.time ?? '')
  const preset = data.presetId
    ? db.entries.find(
        (e) =>
          e.id === data.presetId &&
          e.drugId === drugId &&
          e.date <= date &&
          e.date <= at &&
          (e.state === 'done' || e.state === 'recorded'),
      )
    : undefined
  const [amount, setAmount] = useState(inputNum(row ? row.amount : preset?.amount))
  const [conversionError, setConversionError] = useState('')
  const [measure, setMeasure] = useState<'base' | 'physical'>('base')
  const [site, setSite] = useState(row?.site ?? '')
  const [note, setNote] = useState(row?.note ?? '')
  const [state, setState] = useState<Entry['state']>(
    data.action === 'done' ? 'done' : (row?.state ?? 'planned'),
  )
  const [kind, setKind] = useState<Repeat['type']>(data.repeat ? 'every' : 'once')
  const [until, setUntil] = useState(plusDays(date, 27)),
    [interval, setInterval] = useState('1'),
    [days, setDays] = useState([weekDay(date)])
  const [batch, setBatch] = useState(row?.batchId ?? '')
  const [debit, setDebit] = useState(
    row?.state === 'done' ? row.debit : !(row?.sourceKey && row.originalDate === db.asOf),
  )
  const [rest, setRest] = useState(false)
  const drug = byId.get(drugId)
  const otherSeries = row?.series
    ? db.entries.filter((x) => x.series === row.series && x.date > row.date && x.state === 'planned')
    : []
  const repeats = !row && state === 'planned' && kind !== 'once'
  const repeatResult = useMemo(() => {
    try {
      return {
        dates: datesFor({
          type: repeats ? kind : 'once',
          from: date,
          until,
          interval: Number(interval),
          weekdays: days,
        }),
        error: '',
      }
    } catch (e) {
      return { dates: [], error: message(e) }
    }
  }, [date, until, days, interval, kind, repeats])
  const existing = useMemo(
    () =>
      new Set(
        db.entries
          .filter((e) => e.drugId === drugId && e.time === time && e.state !== 'skipped' && e.id !== row?.id)
          .map((e) => e.date),
      ),
    [db, drugId, time, row],
  )
  const duplicates = repeatResult.dates.filter((d) => existing.has(d))
  const [allowDup, setAllowDup] = useState(false)
  const stock = stocks.find((s) => s.drug.id === drugId)
  const current = useMemo(
    () => entryBalances(db, drugId, date, time, at, row?.id),
    [date, time, drugId, at, db, row],
  )
  const recent = useMemo(
    () => recentAmounts(db.entries, drugId, date, at, row?.id),
    [db, drugId, date, at, row],
  )
  const [details, setDetails] = useState(!!(site || note))
  const [showHistory, setShowHistory] = useState(false)
  const canDebit = date >= db.asOf && !!stock?.balances.length && state === 'done'
  const choices = current.filter((b) => !batch || b.lot.id === batch)
  const packs =
    drug && !stock?.balances.length ? db.packs.filter((p) => p.drugId === drug.id && !p.archived) : []
  const pack = choices[0]?.pack ?? (packs.length === 1 ? packs[0] : undefined)
  const physical = pack ? physicalUnit[pack.kind] : ''
  const convertible =
    pack &&
    physical.replace(/\.$/, '') !== drug?.unit &&
    choices.every((b) => b.pack.strength === pack.strength && physicalUnit[b.pack.kind] === physical)

  const inPieces = !!convertible && measure === 'physical'
  const amountInput = parseNumber(amount)
  const amountN =
    amountInput != null && inPieces ? new Decimal(amountInput).mul(pack!.strength).toNumber() : amountInput
  const altAmount =
    convertible && amountInput != null
      ? inPieces
        ? new Decimal(amountInput).times(pack.strength)
        : new Decimal(amountInput).div(pack.strength)
      : null
  const exact = altAmount === null || (altAmount.decimalPlaces() <= 6 && altAmount.abs().lte(1e9))
  const altText = altAmount === null ? '' : inputNum(altAmount.toDecimalPlaces(6).toNumber())
  const baseValue = inPieces ? altText : amount
  const volumeValue = inPieces ? amount : altText
  const changeQuantity = (v: string, unit: 'base' | 'physical') => {
    setConversionError('')
    setMeasure(unit)
    setAmount(v)
  }
  const keepBase = () => {
    if (measure === 'base') return true
    if (!convertible || !exact || (amount.trim() && amountInput === null)) {
      setConversionError('Проверьте количество. Для смены партии или даты нужен точный пересчёт.')
      return false
    }
    changeQuantity(baseValue, 'base')
    return true
  }
  const changeDate = (d: string) => {
    if (!keepBase()) return
    setDate(d)
    setAllowDup(false)
    if (d > at && state === 'done') changeState('planned')
    if (validDay(d) && d > until) setUntil(plusDays(d, 27))
  }
  const changeTime = (value: string) => {
    if (!keepBase()) return
    setTime(value)
    setAllowDup(false)
  }
  const otherTimes =
    !row && !repeats && !duplicates.length && drugId
      ? db.entries
          .filter((e) => e.drugId === drugId && e.date === date && e.state !== 'skipped')
          .sort(compareDates)
      : []
  const usage =
    canDebit && debit && amountN
      ? consume(
          current.map((b) => ({ ...b })),
          { date, batchId: batch || null, amount: amountN },
        )
      : null
  const changeState = (s: Entry['state']) => {
    setState(s)
    if (s !== 'planned') setRest(false)
  }
  const submit = async () => {
    if (!drug) throw Error('Выберите препарат')
    if (repeatResult.error) throw Error(repeatResult.error)
    if (state === 'done' && date > at) throw Error('Будущий приём ещё нельзя отметить выполненным')
    const raw = numeric(amount, 'empty')
    if (measure === 'physical' && !convertible)
      throw Error(
        'Для этой даты нет однозначного размера упаковки. Выберите партию или введите количество в единицах препарата.',
      )
    if (inPieces && !exact)
      throw Error(
        'Для записи нужно точное количество в базовых единицах. Проверьте объём или введите количество напрямую.',
      )
    const qty = raw == null ? null : inPieces ? numeric(baseValue) : raw
    const charge = canDebit && debit
    if (charge && !qty) throw Error('Для списания укажите количество или отключите списание')
    if (charge && !usage) throw Error('Для списания не хватает остатка в выбранной партии')
    if (!row && !repeats && duplicates.length && !allowDup)
      throw Error('Подтвердите повторную запись или измените время')
    const dates =
      repeats && !allowDup ? repeatResult.dates.filter((d) => !existing.has(d)) : repeatResult.dates
    if (!dates.length) throw Error('Такие записи уже есть в календаре')
    const series = repeats ? uid() : (row?.series ?? null)
    const put = dates.map((d): Entry => ({
      ...(row ?? newEntry(drug.id, d)),
      drugId: drug.id,
      date: d,
      time,
      amount: qty,
      site: drug.form === 'injection' ? site : '',
      note,
      state,
      series,
      batchId: charge || state === 'planned' ? batch || null : null,
      debit: charge,
    }))
    if (rest && state === 'planned')
      put.push(
        ...otherSeries.map((e) => ({
          ...e,
          time,
          amount: qty,
          drugId: drug.id,
          site,
          note,
          batchId: batch || null,
        })),
      )
    const reverse: Change = row
      ? { put: { entries: [row, ...(rest ? otherSeries : [])] } }
      : { remove: { entries: put.map((r) => r.id) } }
    await save(
      { put: { entries: put } },
      put.length > 1
        ? `Сохранено записей · ${put.length}`
        : charge
          ? 'Выполнено · запас пересчитан'
          : state === 'skipped'
            ? 'Пропущено без списания'
            : 'Запись сохранена',
      reverse,
    )
    setDay(dates[0])
  }
  const options: [Entry['state'], string][] = [['planned', 'План']]
  if (date <= at) options.push(['done', 'Выполнено'])
  options.push(['skipped', 'Пропуск'])
  if (row?.state === 'recorded') options.push(['recorded', 'Из таблицы'])
  const del = () => {
    if (!row) return
    const ids = [row, ...(rest ? otherSeries : [])].map((e) => e.id)
    confirm(
      ids.length > 1 ? 'Удалить записи серии?' : 'Удалить запись?',
      `${drug?.name}, ${fullDate(row.date)}. ${ids.length > 1 ? 'Записей к удалению — ' + ids.length + '. ' : ''}${row.debit ? 'Количество вернётся в запас. ' : ''}${row.sourceKey ? 'Исходная таблица останется без изменений.' : ''}`,
      () => save({ remove: { entries: ids } }, 'Записи удалены'),
    )
  }
  return (
    <Modal
      title={
        data.action === 'done'
          ? 'Отметить выполнение'
          : row
            ? 'Изменить приём'
            : data.repeat
              ? 'Новое расписание'
              : 'Добавить приём'
      }
      sub={
        row?.source
          ? `В таблице · ${row.source}${row.originalDate ? ' · ' + fullDate(row.originalDate) : ''}`
          : undefined
      }
    >
      <Form
        onSave={submit}
        submit={
          repeats
            ? 'Добавить в календарь'
            : state === 'done' && canDebit && debit
              ? 'Сохранить и списать'
              : 'Сохранить'
        }
        side={
          row ? (
            <Remove onRemove={del} label={rest ? 'Удалить серию' : 'Удалить'} />
          ) : !data.repeat ? (
            <EditorBack date={validDay(date) ? date : at} />
          ) : null
        }
      >
        <Segmented items={options} value={state} onValue={changeState} label="Статус приёма" />

        <div className="editWhen">
          <div className="entrySelect">
            {drug && <DrugIcon drug={drug} size={38} />}
            <DrugSelect
              value={drugId}
              onValue={(id) => {
                setDrug(id)
                setBatch('')
                changeQuantity('', 'base')
                setAllowDup(false)
                setShowHistory(false)
              }}
            />
          </div>
          <DateField label={repeats ? 'Начало' : 'Дата'} value={date} onValue={changeDate} />
        </div>
        {!db.drugs.some((d) => !d.archived) && !drug && (
          <Button onClick={() => open({ type: 'drug' })}>
            <Plus size={15} />
            Добавить препарат
          </Button>
        )}
        {otherTimes.length > 0 && (
          <small className="sameDay">
            В этот день уже есть {otherTimes.length === 1 ? 'запись' : 'записи'} ·{' '}
            {otherTimes
              .map((e) => (e.time || 'без времени') + ' (' + titles[e.state].toLowerCase() + ')')
              .join(', ')}
          </small>
        )}
        <div className="entryClock">
          <label>
            <Clock3 size={16} />
            Время
            <input type="time" aria-label="Время" value={time} onChange={(e) => changeTime(e.target.value)} />
          </label>
          {date === at && (
            <button
              type="button"
              className="timePick"
              onClick={() => changeTime(new Date().toTimeString().slice(0, 5))}
            >
              Сейчас
            </button>
          )}
          {recent[0]?.time && !row && recent[0].time !== time && (
            <button
              type="button"
              className="timePick"
              title={'Время из записи за ' + fullDate(recent[0].date)}
              onClick={() => changeTime(recent[0].time)}
            >
              <History size={14} />
              {recent[0].time}
            </button>
          )}
        </div>
        <div className="doseWorkspace">
          {recent.length > 0 && (
            <div className="amountHistory">
              <div className="quickTitle">
                <h3>Из прошлых записей</h3>
                {recent.length > 2 && (
                  <button type="button" className="link" onClick={() => setShowHistory(!showHistory)}>
                    {showHistory ? 'Свернуть' : 'Все варианты'}
                  </button>
                )}
              </div>
              <div className="historyPills">
                {recent.slice(0, showHistory ? 4 : 2).map((e) => (
                  <button
                    type="button"
                    key={e.id}
                    aria-pressed={e.amount === amountN}
                    onClick={() => changeQuantity(inputNum(e.amount), 'base')}
                  >
                    <b>
                      {fmt(e.amount)} {drug?.unit}
                    </b>
                    {convertible && new Decimal(e.amount!).div(pack.strength).decimalPlaces() <= 6 && (
                      <span>
                        {' '}
                        · {fmt(new Decimal(e.amount!).div(pack.strength).toNumber())} {physical}
                      </span>
                    )}
                    <small>{fullDate(e.date)}</small>
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className={cx('doseFields', !!convertible && 'converted')}>
            <Field label={'Количество' + (inPieces && !exact ? ' ≈' : '')}>
              <Num
                id="entry-qty"
                aria-label="Количество"
                value={baseValue}
                onValue={(v) => changeQuantity(v, 'base')}
                onFocus={(e) => e.target.select()}
                placeholder="Не указано"
                suffix={drug?.unit}
                required={canDebit && debit && !inPieces}
              />
            </Field>
            {convertible && (
              <>
                <ArrowLeftRight size={19} aria-hidden />
                <Field
                  label={
                    (physical === 'мл' ? 'Объём' : physical === 'табл.' ? 'Таблеток' : 'Штук') +
                    (!exact && !inPieces ? ' ≈' : '')
                  }
                >
                  <Num
                    id="entry-volume"
                    value={volumeValue}
                    onValue={(v) => changeQuantity(v, 'physical')}
                    onFocus={(e) => e.target.select()}
                    placeholder="Не указано"
                    suffix={physical}
                    required={canDebit && debit && inPieces}
                  />
                </Field>
              </>
            )}
          </div>
          {convertible && (
            <small className="strengthNote">
              {packs.length === 1
                ? 'По упаковке из справочника'
                : physical === 'мл'
                  ? 'Концентрация'
                  : 'Содержание'}{' '}
              · {fmt(pack.strength)} {drug?.unit}/{physical}
              {!exact && !inPieces
                ? ' · Объём показан приблизительно. Исходное количество сохранится точно.'
                : ''}
            </small>
          )}
          {inPieces && !exact && (
            <small className="red" role="alert">
              Пересчёт выходит за допустимую точность. Уточните количество.
            </small>
          )}
          {conversionError && (
            <small className="red" role="alert">
              {conversionError}
            </small>
          )}
        </div>
        {!row && state === 'planned' && (
          <>
            <Field label="Повторять">
              <select value={kind} onChange={(e) => setKind(e.target.value as Repeat['type'])}>
                <option value="once">Один раз</option>
                <option value="every">С интервалом в днях</option>
                <option value="week">По дням недели</option>
              </select>
            </Field>
            {repeats && (
              <div className="repeatBox">
                <div className="formGrid">
                  {kind === 'every' ? (
                    <Field label="Интервал, дней">
                      <input
                        type="number"
                        min={1}
                        max={3660}
                        required
                        value={interval}
                        onChange={(e) => setInterval(e.target.value)}
                      />
                    </Field>
                  ) : null}
                  <DateField label="По дату включительно" value={until} min={date} onValue={setUntil} />
                </div>
                {kind === 'week' && (
                  <div className="weekPick">
                    {weekdays.map((d, i) => (
                      <button
                        type="button"
                        key={d}
                        aria-pressed={days.includes(i)}
                        onClick={() => setDays(days.includes(i) ? days.filter((x) => x !== i) : [...days, i])}
                      >
                        {d}
                      </button>
                    ))}
                  </div>
                )}
                {repeatResult.error ? (
                  <small className="red">{repeatResult.error}</small>
                ) : (
                  <small>
                    Будет добавлено · {repeatResult.dates.length - (allowDup ? 0 : duplicates.length)}. Даты ·{' '}
                    {repeatResult.dates
                      .filter((d) => allowDup || !existing.has(d))
                      .slice(0, 5)
                      .map(shortDate)
                      .join(', ')}
                    {repeatResult.dates.length > 5 ? '…' : ''}
                  </small>
                )}
              </div>
            )}
          </>
        )}
        {!row && duplicates.length > 0 && (
          <Hint tone="warn">
            <CheckField value={allowDup} onValue={setAllowDup}>
              {repeats
                ? `Добавить и совпадающие записи (${duplicates.length}). По умолчанию пропускаем.`
                : 'Уже есть запись с таким временем. Добавить ещё одну.'}
            </CheckField>
          </Hint>
        )}
        {canDebit && (
          <CheckField value={debit} onValue={setDebit}>
            Списать из запаса
          </CheckField>
        )}
        {(current.length > 1 || batch) && state !== 'recorded' && state !== 'skipped' && (
          <Field
            label="Партия"
            hint={
              current.length > 1 && !batch
                ? 'Сначала ближайший срок годности, затем открытые флаконы.'
                : undefined
            }
          >
            <select
              value={batch}
              onChange={(e) => {
                if (keepBase()) setBatch(e.target.value)
              }}
            >
              <option value="">Автоматически</option>
              {current.map((b) => (
                <option key={b.lot.id} value={b.lot.id}>
                  {b.pack.name ? b.pack.name + ' · ' : ''}
                  {b.pack.kind === 'ampoule' ? 'Ампулы · ' : ''}
                  {balanceText(b)} · {fmt(b.pack.strength)} {drug?.unit}/{physicalUnit[b.pack.kind]} ·{' '}
                  {fullDate(b.lot.date)}
                  {b.lot.note ? ' · ' + b.lot.note.slice(0, 32) : ''}
                </option>
              ))}
              {batch && !current.some((b) => b.lot.id === batch) && (
                <option value={batch}>Партия недоступна на эту дату</option>
              )}
            </select>
          </Field>
        )}
        {choices.length > 1 && !convertible && physical.replace(/\.$/, '') !== drug?.unit && (
          <small>Чтобы вводить количество в мл или штуках, выберите конкретную партию.</small>
        )}
        {canDebit &&
          debit &&
          amountN != null &&
          amountN > 0 &&
          (usage ? (
            <Hint tone="info">
              Будет списано ·{' '}
              {usage
                .map((u) => {
                  const pack = current.find((b) => b.lot.id === u.lotId)!.pack
                  return (
                    (pack.kind === 'ampoule' ? 'ампула · ' : '') +
                    fmt(u.physical) +
                    ' ' +
                    physicalUnit[pack.kind] +
                    (u.waste ? ' (включая остаток ' + fmt(u.waste) + ' ' + drug?.unit + ')' : '')
                  )
                })
                .join(', ')}
              .
            </Hint>
          ) : (
            <Hint tone="warn">Не хватает запаса. Проверьте партию или отключите списание.</Hint>
          ))}
        {state === 'done' && (!canDebit || !debit) && (
          <Hint>
            Запись сохранится без списания.{' '}
            {row?.sourceKey && row.originalDate === db.asOf && !row.debit
              ? 'Этот приём уже учтён в начальном остатке.'
              : date < db.asOf
                ? 'Дата раньше начала учёта запасов.'
                : ''}
          </Hint>
        )}
        {state === 'skipped' && <Hint>Пропуск не расходует запас и не сдвигает другие даты.</Hint>}
        <div className="extraFields">
          <button
            type="button"
            className="expandEntry"
            aria-expanded={details}
            onClick={() => setDetails(!details)}
          >
            <NotebookPen size={16} />
            {drug?.form === 'injection' ? 'Место инъекции и заметка' : 'Заметка'} <ChevronDown size={16} />
          </button>
          {details && (
            <div className="formGrid">
              {drug?.form === 'injection' && (
                <Field label="Место инъекции" wide>
                  <input
                    value={site}
                    onChange={(e) => setSite(e.target.value)}
                    maxLength={120}
                    placeholder="Необязательно"
                    list="sites"
                  />
                  <datalist id="sites">
                    {[...new Set(db.entries.map((e) => e.site).filter(Boolean))].map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </datalist>
                </Field>
              )}
              <NoteField value={note} onValue={setNote} />
            </div>
          )}
        </div>
        {state === 'planned' && otherSeries.length > 0 && (
          <CheckField value={rest} onValue={setRest}>
            Применить изменения и к следующим запланированным записям серии ({otherSeries.length}). Их даты
            сохранятся.
          </CheckField>
        )}
      </Form>
    </Modal>
  )
}
