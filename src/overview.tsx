import { useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  CalendarDays,
  CalendarPlus,
  Check,
  ChevronLeft,
  ChevronRight,
  HeartPulse,
  NotebookPen,
  ListFilter,
  Plus,
  SlidersHorizontal,
  TriangleAlert,
} from 'lucide-react'
import {
  compareDates,
  firstOfWeek,
  fullDate,
  latestFirst,
  localDate,
  plusDays,
  shortDate,
  validDay,
} from '../shared/dates'
import { type Entry, intakeLabel } from '../shared/model'
import {
  Add,
  Button,
  IconButton,
  Modal,
  Segmented,
  Hint,
  message,
  cap,
  cx,
  fmt,
  useApp,
  browserKey,
} from './core'
import { IndicatorPicker } from './indicators'
import { LevelSummary } from './level'
import { usePreferences } from './preferences'
import { type Dashboard, type Versioned } from '../shared/preferences'
import { isTotalTestosterone, identify } from '../shared/testosterone'
import { LatestLabs } from './analysis'
import { StockCards } from './inventory'
import { QuickPicks, doseLabel } from './quick'
import { DayEvents, EntryLine } from './schedule'

const weekdays = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']

// Only layout preferences are stored on this device. All journal content stays in the app.
const settingsKey = browserKey('overview-layout-v1')
const initial = { labsFirst: false, diary: true, moreDays: false }
type Settings = typeof initial
function preferences(): Settings | null {
  try {
    const saved = JSON.parse(localStorage.getItem(settingsKey) || 'null')
    if (!saved) return null
    return {
      labsFirst: saved?.labsFirst === true,
      diary: saved?.diary !== false,
      moreDays: saved?.moreDays === true,
    }
  } catch {
    return null
  }
}

function PlanProgress({ entries }: { entries: Entry[] }) {
  const count = entries.length
  const handled = entries.filter((e) => e.state !== 'planned').length
  const skipped = entries.filter((e) => e.state === 'skipped').length
  if (!count) return null
  return (
    <div
      className="dayProgress"
      role="img"
      aria-label={`Отмечено ${handled} из ${count}, пропущено ${skipped}`}
    >
      <svg viewBox="0 0 70 70" fill="none" strokeWidth="5" aria-hidden="true">
        <circle cx="35" cy="35" r="31" stroke="#ffffff30" />
        {handled > 0 && (
          <circle
            cx="35"
            cy="35"
            r="31"
            stroke={skipped ? '#ffcc96' : '#7cead5'}
            pathLength="100"
            strokeDasharray={(100 * handled) / count + ' 100'}
            strokeLinecap="round"
          />
        )}
        {skipped > 0 && skipped < handled && (
          <circle
            cx="35"
            cy="35"
            r="31"
            stroke="#7cead5"
            pathLength="100"
            strokeDasharray={(100 * (handled - skipped)) / count + ' 100'}
            strokeLinecap="round"
          />
        )}
      </svg>
      <span>
        {handled}
        <i>/{count}</i>
      </span>
    </div>
  )
}

function relative(day: string, at: string) {
  if (day === at) return 'Сегодня'
  if (day === plusDays(at, 1)) return 'Завтра'
  if (day === plusDays(at, -1)) return 'Вчера'
  return cap(localDate(day, { weekday: 'long' }))
}

function Week({ entries }: { entries: Entry[] }) {
  const { db, day, at, setDay, open, nav } = useApp()
  const dates = useMemo(() => {
    const first = firstOfWeek(day)
    return Array.from({ length: 7 }, (_, i) => plusDays(first, i))
  }, [day])
  const shift = (weeks: number) => {
    const target = plusDays(day, weeks * 7)
    if (validDay(target)) setDay(target)
  }
  const swipe = useRef<{ x: number; y: number } | null>(null)
  const left = entries.filter((e) => e.state === 'planned').length
  const skipped = entries.filter((e) => e.state === 'skipped').length
  const labDays = new Set([...db.visits, ...db.labs].map((l) => l.date))
  const date = localDate(day, {
    day: 'numeric',
    month: 'long',
    ...(day.slice(0, 4) !== at.slice(0, 4) ? { year: 'numeric' } : {}),
  })
  return (
    <div className="dayPanel">
      <svg className="dayLines" viewBox="0 0 600 200" preserveAspectRatio="none" aria-hidden="true">
        {Array.from({ length: 16 }, (_, i) => (
          <path
            key={i}
            d={`M ${65 + i * 8} 230 C 290 ${130 - i * 10} 390 ${257 - i * 11} 630 ${36 - i * 11}`}
          />
        ))}
      </svg>
      <div className="dayHeader">
        <div>
          <h2>
            <button
              type="button"
              className="openCalendar"
              onClick={() => nav('calendar/' + day)}
              title="Открыть календарь"
            >
              <span>
                {relative(day, at)}, {date}
              </span>
              <CalendarDays size={19} />
            </button>
          </h2>
          <div className="dayStatus" aria-live="polite">
            {!entries.length
              ? 'Нет приёмов на этот день'
              : left
                ? `${left} ${intakeLabel(left)} по плану`
                : 'Все записи отмечены'}
            {skipped > 0 && ' · Пропущено ' + skipped}
          </div>
        </div>
        <PlanProgress entries={entries} />
        {!entries.length && (
          <IconButton
            title={'Добавить за ' + shortDate(day)}
            className="emptyAdd"
            onClick={() => open({ type: 'entry', date: day })}
          >
            <Plus size={24} />
          </IconButton>
        )}
      </div>
      <div
        className="week"
        onTouchStart={(e) => {
          const t = e.touches[0]
          swipe.current = e.touches.length === 1 ? { x: t.clientX, y: t.clientY } : null
        }}
        onTouchCancel={() => {
          swipe.current = null
        }}
        onTouchEnd={(e) => {
          const t = e.changedTouches[0],
            start = swipe.current
          swipe.current = null
          if (!start || !t) return
          const dx = t.clientX - start.x,
            dy = t.clientY - start.y
          if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.6) shift(dx < 0 ? 1 : -1)
        }}
      >
        <IconButton title="Предыдущая неделя" onClick={() => shift(-1)}>
          <ChevronLeft size={18} />
        </IconButton>
        {dates.map((d, i) => {
          const list = db.entries.filter((e) => e.date === d)
          const planned = list.some((e) => e.state === 'planned')
          const skipped = list.every((e) => e.state === 'skipped')
          const label = [
            list.length ? list.length + ' ' + intakeLabel(list.length) : '',
            labDays.has(d) ? 'Анализы' : '',
          ]
            .filter(Boolean)
            .join(' · ')
          return (
            <button
              key={d}
              type="button"
              className={cx('weekItem', at === d && 'current')}
              aria-pressed={day === d}
              aria-current={at === d ? 'date' : undefined}
              aria-label={localDate(d)}
              title={[fullDate(d), label].filter(Boolean).join(' · ')}
              disabled={!validDay(d)}
              aria-description={label || undefined}
              onClick={() => {
                setDay(d)
                open({ type: 'entry', date: d, pickDay: true })
              }}
            >
              {weekdays[i]}
              <b>{Number(d.slice(8))}</b>
              <span>
                {!!list.length && <i className={skipped ? 'skipped' : planned ? 'planned' : 'done'} />}
                {labDays.has(d) && <i className="hasLab" />}
              </span>
            </button>
          )
        })}
        <IconButton title="Следующая неделя" onClick={() => shift(1)}>
          <ChevronRight size={18} />
        </IconButton>
      </div>
    </div>
  )
}
function Schedule() {
  const { db, day, at, open, nav, setDay } = useApp()
  const entries = db.entries.filter((e) => e.date === day).sort(compareDates)
  const overdue = db.entries.filter((e) => e.state === 'planned' && e.date < at).sort(latestFirst)
  const create = () => open({ type: 'entry', date: day })
  const active = db.drugs.some((d) => !d.archived)
  return (
    <section className="overviewBox todayBox" aria-label="Приёмы">
      <Week entries={entries} />
      <div className="agenda">
        {day !== at && (
          <div className="restoreToday">
            <button type="button" className="link" onClick={() => setDay(at)}>
              <CalendarDays size={16} />К сегодняшнему дню
            </button>
            <button type="button" className="link" onClick={create}>
              <Plus size={16} />
              Приём
            </button>
          </div>
        )}
        {entries.map((e) => (
          <EntryLine key={e.id} e={e} agenda />
        ))}
        {!entries.length && !active && (
          <div className="intro">
            <h3>Добавьте первый препарат</h3>
            <p>Укажите форму и единицы измерения. Упаковки и остатки можно добавить позже.</p>
            <Add onClick={() => open({ type: 'drug' })}>Создать препарат</Add>
          </div>
        )}
        <DayEvents short />
        <QuickPicks key={day} date={day} />
        {active && !entries.length && day === at && (
          <button type="button" className="manualAdd" onClick={create}>
            <Plus size={17} />
            Выбрать препарат
          </button>
        )}
        {overdue.length > 0 && (
          <button
            type="button"
            className="detailLink attention"
            onClick={() => nav('calendar/' + overdue[0].date)}
          >
            <TriangleAlert size={16} />
            <span>Без отметки в прошлом · {overdue.length}</span>
            <ChevronRight size={17} />
          </button>
        )}
      </div>
    </section>
  )
}

function Upcoming({ more }: { more: boolean }) {
  const { day, at, db, open, nav, setDay, byId, stocks } = useApp()
  const planned = db.entries
    .filter((e) => e.state === 'planned' && e.date > day && e.date >= at)
    .sort(compareDates)
  const dates = [...new Set(planned.map((e) => e.date))].slice(0, more ? 4 : 2)
  const start = day < at ? at : day
  if (!db.drugs.some((d) => !d.archived)) return null
  const repeat = () => open({ type: 'entry', date: start, repeat: true })
  return (
    <section className="overviewBox upcomingBox">
      <div className="boxHead">
        <h2>Ближайшие дни</h2>
        <button type="button" className="link" onClick={() => nav('calendar/' + (dates[0] || start))}>
          Календарь
          <ChevronRight size={16} />
        </button>
      </div>
      {dates.map((d, index) => {
        const list = planned.filter((e) => e.date === d)
        const missing = list.filter((e) => e.amount == null)
        const e = list[0]
        const text = list.map((e) => byId.get(e.drugId)!.name).join(', ')
        const label = missing.length
          ? list.length === 1
            ? 'Без количества'
            : 'Без количества — ' + missing.length
          : list.length === 1
            ? doseLabel(
                stocks.find((s) => s.drug.id === e.drugId)!,
                e,
              )
            : list.length + ' ' + intakeLabel(list.length)
        return (
          <button
            className={cx('upcomingRow', index === 0 && 'nextEvent')}
            type="button"
            key={d}
            onClick={() => {
              setDay(d)
              open({ type: 'entry', date: d, pickDay: true })
            }}
          >
            <span className="dateTile">
              <strong>{Number(d.slice(8))}</strong>
              {localDate(d, { month: 'short' }).replace(/\.$/, '')}
            </span>
            <span className="planDetails">
              <b>{text}</b>
              <small>
                {relative(d, at)}
                {d.slice(0, 4) !== at.slice(0, 4) ? ' ' + d.slice(0, 4) : ''}
                {e.time && list.length === 1 ? ' в ' + e.time : ''}
                {' · '}
                <span className={missing.length ? 'needsAmount' : ''}>{label}</span>
              </small>
            </span>
            <ChevronRight size={17} />
          </button>
        )
      })}
      {!dates.length && (
        <button type="button" className="startRepeat" onClick={repeat}>
          <CalendarPlus size={22} />
          <span>
            <b>Создать расписание</b>
            <small>Выберите даты или интервал повторения</small>
          </span>
          <ArrowRight size={17} />
        </button>
      )}
    </section>
  )
}

function DiaryPreview() {
  const { db, nav, open, day } = useApp()
  const note = [...db.notes].sort(latestFirst)[0]
  if (!note) return null
  return (
    <section className="overviewBox diaryPreview">
      <div className="boxHead">
        <h2>Самочувствие</h2>
        <button type="button" className="link" onClick={() => nav('diary')}>
          Дневник
          <ChevronRight size={16} />
        </button>
      </div>
      <div className="diaryBar">
        <button type="button" className="lastReading" onClick={() => open({ type: 'note', note })}>
          <HeartPulse size={22} />
          <span>
            <b>
              {[
                note.weight && fmt(note.weight) + ' кг',
                note.sys && note.dia && note.sys + '/' + note.dia + ' мм рт. ст.',
                note.pulse && note.pulse + ' уд/мин',
              ]
                .filter(Boolean)
                .join(' · ') || note.note}
            </b>
            <small>
              {localDate(note.date)}
              {note.time && ' · ' + note.time}
            </small>
          </span>
        </button>
        <IconButton title="Записать самочувствие" onClick={() => open({ type: 'note', date: day })}>
          <Plus size={19} />
        </IconButton>
      </div>
    </section>
  )
}
type EditorProps = {
  prefs: Settings
  apply: (s: Settings) => void
  close: () => void
  autoLevel: boolean
  source: Versioned<Dashboard>
  save: (v: Dashboard, rev: number) => Promise<Versioned<Dashboard>>
  busy: boolean
  pick: () => void
}
function EditLayout({ prefs, apply, close, autoLevel, source, save, busy, pick }: EditorProps) {
  const [next, setNext] = useState(prefs)
  const [level, setLevel] = useState(source.value.showLevel)
  const [error, setError] = useState('')
  const confirm = async () => {
    setError('')
    try {
      if (level !== source.value.showLevel) await save({ ...source.value, showLevel: level }, source.rev)
      apply(next)
    } catch (e) {
      setError(message(e))
    }
  }
  return (
    <Modal
      title="Настроить обзор"
      size="small"
      onClose={() => {
        if (!busy) close()
      }}
    >
      <div className="modalContent layoutSettings">
        <div className="sharedSettings">
          <h3>На всех устройствах</h3>
          <label className="levelToggle">
            <span>Оценка тестостерона</span>
            <input
              type="checkbox"
              role="switch"
              checked={level ?? autoLevel}
              disabled={busy}
              onChange={(e) => setLevel(e.target.checked)}
            />
          </label>
          <button type="button" className="link" onClick={pick} disabled={busy}>
            <ListFilter size={17} />
            Выбрать показатели анализов
            <ChevronRight size={16} />
          </button>
        </div>
        <h3>Что показывать первым</h3>
        <Segmented
          label="Порядок разделов"
          items={[
            ['stock', 'Запасы'],
            ['labs', 'Анализы'],
          ]}
          value={next.labsFirst ? 'labs' : 'stock'}
          onValue={(v) => setNext({ ...next, labsFirst: v === 'labs' })}
        />
        <h3>Ближайшие дни с приёмами</h3>
        <Segmented
          label="Дни с приёмами"
          items={[
            ['two', 'Два дня'],
            ['four', 'Четыре дня'],
          ]}
          value={next.moreDays ? 'four' : 'two'}
          onValue={(v) => setNext({ ...next, moreDays: v === 'four' })}
        />
        <label>
          <input
            type="checkbox"
            checked={next.diary}
            onChange={(e) => setNext({ ...next, diary: e.target.checked })}
          />
          Последняя запись в дневнике
        </label>
        <small>Порядок разделов, число дней и видимость дневника сохраняются в этом браузере.</small>
        {error && (
          <div role="alert">
            <Hint tone="warn">{error}</Hint>
          </div>
        )}
      </div>
      <div className="modalFoot">
        <Button
          variant="plain"
          disabled={busy}
          onClick={() => {
            setNext(initial)
            setLevel(null)
          }}
        >
          Сбросить
        </Button>
        <Button variant="primary" onClick={confirm} disabled={busy}>
          <Check size={17} />
          Применить
        </Button>
      </div>
    </Modal>
  )
}

export function Home() {
  const { open, day, toast, db, sub, nav } = useApp()
  const [stored, setPrefs] = useState(preferences)
  const [layout, edit] = useState(false)
  const [picker, pick] = useState(false)
  const editing = layout || sub === 'layout'
  const picking = picker || sub === 'indicators'
  const { snapshot, problem, busy, save, reload } = usePreferences('overview', !editing && !picking)
  const autoLevel = useMemo(
    () => db.labs.some(isTotalTestosterone) || db.drugs.some((d) => !d.archived && identify(d)),
    [db],
  )
  const showLevel = snapshot && (snapshot.value.showLevel ?? autoLevel)
  const selected = snapshot?.value.indicators ?? null
  const prefs = stored ?? { ...initial, labsFirst: !!selected?.length }
  const closeLayout = () => {
    edit(false)
    if (sub === 'layout') nav('home')
  }
  const closePicker = () => {
    pick(false)
    if (sub === 'indicators') nav('home')
  }
  const apply = (value: Settings) => {
    setPrefs(value)
    closeLayout()
    try {
      localStorage.setItem(settingsKey, JSON.stringify(value))
    } catch {
      toast('Браузер запретил сохранение. Вид изменён до закрытия страницы.')
    }
  }
  const labs = snapshot && <LatestLabs selected={selected} onSelect={() => pick(true)} />
  return (
    <>
      <header className="overviewHead">
        <h1>Обзор</h1>
        <div className="actions">
          <IconButton title="Настроить обзор" disabled={!snapshot} onClick={() => edit(true)}>
            <SlidersHorizontal size={19} />
          </IconButton>
          <Button title="Запись в дневник" onClick={() => open({ type: 'note', date: day })}>
            <NotebookPen size={17} />
            <span>Запись в дневник</span>
          </Button>
          <Add onClick={() => open({ type: 'entry', date: day })}>Добавить приём</Add>
        </div>
      </header>
      {problem && (
        <div className="overviewProblem">
          <Hint tone="warn">
            Настройки обзора не загружены. {problem}{' '}
            <button type="button" className="link" onClick={reload}>
              Повторить
            </button>
          </Hint>
        </div>
      )}
      <div className={cx('overviewGrid', prefs.labsFirst && 'labsFirst')}>
        <div className="agendaColumn">
          <Schedule />
          <Upcoming more={prefs.moreDays} />
          {prefs.diary && <DiaryPreview />}
        </div>
        <div className="overviewRail">
          {showLevel && <LevelSummary />}
          {prefs.labsFirst && labs}
          <StockCards />
          {!prefs.labsFirst && labs}
        </div>
      </div>
      {editing && snapshot && (
        <EditLayout
          prefs={prefs}
          apply={apply}
          autoLevel={autoLevel}
          source={snapshot}
          save={save}
          busy={busy}
          close={closeLayout}
          pick={() => pick(true)}
        />
      )}
      {picking && snapshot && (
        <IndicatorPicker source={snapshot} save={save} busy={busy} close={closePicker} />
      )}
    </>
  )
}
