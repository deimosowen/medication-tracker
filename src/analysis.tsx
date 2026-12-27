import { useState } from 'react'
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ArrowUpRight,
  CalendarDays,
  ChevronRight,
  Clock3,
  Edit3,
  ExternalLink,
  FileUp,
  FlaskConical,
  Info,
  ListFilter,
  LogIn,
  Plus,
  RefreshCw,
  Search,
} from 'lucide-react'
import { type Entry, type Lab, type Visit, newLab, normalize, plural, titles, uid } from '../shared/model'
import { compareDates, fullDate, localDate, plusDays, shortDate, validDay } from '../shared/dates'
import {
  type Indicator,
  categories,
  flagOf,
  groupLabs,
  indicatorKey,
  labFlagTitle,
  nearbyEntries,
  outside,
  parseRef,
  refText,
  unitKey,
} from '../shared/labs'
import {
  Add,
  Button,
  CheckField,
  DateField,
  Dot,
  Empty,
  Field,
  Form,
  Head,
  Hint,
  IconButton,
  LinkButton,
  Modal,
  NoteField,
  Remove,
  Segmented,
  cx,
  fmt,
  remote,
  ownerAccess,
  timeStamp,
  useApp,
  useConfirm,
  type ModalState,
} from './core'
import { LabChart, Spark } from './charts'
import { PdfModal } from './pdf'
import { Comparison } from './comparison'

const resultText = (v: string) => v.replace(/(\d)\.(\d)/g, '$1,$2')
const labRoute = (key: string, record?: string) =>
  'labs/' + encodeURIComponent(key) + (record ? '~' + record : '')
function Flag({ lab }: { lab: Lab }) {
  const flag = flagOf(lab)
  return (
    <span className={cx('flag', flag)}>
      {flag === 'low' ? <ArrowDown size={13} /> : flag === 'high' ? <ArrowUp size={13} /> : null}
      {labFlagTitle[flag]}
    </span>
  )
}
function Value({ lab: l }: { lab: Lab }) {
  return (
    <span className={cx('labValue', outside(l) && 'warnValue')}>
      <b>{resultText(l.value)}</b> <small>{l.unit}</small>
    </span>
  )
}
export function LatestLabs({ selected, onSelect }: { selected: string[] | null; onSelect: () => void }) {
  const { db, nav, open, groups, sync } = useApp()
  const date = groups.reduce((d, g) => (d > g.last.date ? d : g.last.date), '')
  const rows = db.labs.filter((l) => l.date === date)
  const abnormal = rows.filter(outside).length
  const byKey = new Map(groups.map((i) => [i.key, i]))
  const latest =
    selected !== null
      ? selected.flatMap((k) => byKey.get(k) ?? [])
      : groups
          .filter((i) => i.last.date === date)
          .sort((a, b) => Number(outside(b.last)) - Number(outside(a.last)))
          .slice(0, 4)
  return (
    <section className={cx('overviewBox labBox', selected !== null && 'chosenLabs')}>
      <div className="boxHead">
        <h2>{selected === null ? 'Анализы' : 'Мои показатели'}</h2>
        <button
          type="button"
          className="link selectReadings"
          aria-label="Выбрать показатели"
          onClick={onSelect}
        >
          <ListFilter size={16} />
          Выбрать
        </button>
      </div>
      {date || selected !== null ? (
        <>
          {selected === null && (
            <button className="visitLink" type="button" onClick={() => nav('labs/day-' + date)}>
              <FlaskConical size={18} />
              <span>
                <b>{localDate(date)}</b>
                <small>
                  {rows.length} {plural(rows.length, ['результат', 'результата', 'результатов'])}
                  {abnormal > 0 && <em> · {abnormal} вне референса</em>}
                </small>
              </span>
              <ChevronRight size={17} />
            </button>
          )}
          {selected && selected.length === 0 && (
            <p className="readingEmpty">Выберите показатели, чтобы видеть здесь их последние значения.</p>
          )}
          {selected && selected.length > latest.length && (
            <p className="readingEmpty">
              Нет результатов для части выбранных показателей ({selected.length - latest.length}).
            </p>
          )}
          {latest.map((i) => {
            const warn = outside(i.last),
              delta = i.delta
            return (
              <button type="button" className="reading" key={i.key} onClick={() => nav(labRoute(i.key))}>
                <span className="readingName">
                  <b>{i.last.name}</b>
                  {selected !== null && (
                    <small>
                      <time dateTime={i.last.date}>{fullDate(i.last.date)}</time>
                    </small>
                  )}
                  {warn ? (
                    <small className="rangeAlert">{labFlagTitle[flagOf(i.last)]}</small>
                  ) : (
                    selected === null &&
                    delta != null &&
                    i.prev && (
                      <small title={'Предыдущий результат от ' + fullDate(i.prev.date)}>
                        {delta === 0
                          ? 'Без изменений'
                          : (delta > 0 ? '+' : '') + fmt(delta) + ' с ' + shortDate(i.prev.date)}
                      </small>
                    )
                  )}
                </span>
                <Spark rows={i.same} color={warn ? '#d97a43' : '#5669dc'} />
                <Value lab={i.last} />
              </button>
            )
          })}
          <div className="allReadings">
            <LinkButton onClick={() => nav('labs')}>Все анализы</LinkButton>
          </div>
        </>
      ) : (
        <div className="miniEmpty">
          <FlaskConical size={24} />
          <p>
            {ownerAccess
              ? 'Добавьте результаты из ИНВИТРО или введите их вручную, чтобы следить за динамикой.'
              : 'Загрузите бланк PDF или введите результат вручную, чтобы следить за динамикой.'}
          </p>
          <div className="actions">
            {ownerAccess ? (
              <Button onClick={() => void sync()}>Загрузить из ИНВИТРО</Button>
            ) : (
              <Button onClick={() => open({ type: 'pdf' })}>Загрузить PDF</Button>
            )}
            <button type="button" className="link" onClick={() => open({ type: 'lab' })}>
              Вручную
            </button>
          </div>
        </div>
      )}
    </section>
  )
}

function Table({ list, onPick }: { list: Indicator[]; onPick?: (i: Indicator) => void }) {
  const { nav } = useApp()
  return (
    <div className="labTable">
      <div className="ltHead">
        <span>Показатель</span>
        <span>Значение</span>
        <span>Референс</span>
        <span>Статус</span>
        <span>Дата</span>
        <span>Динамика</span>
        <span />
      </div>
      {list.map((i) => (
        <button
          type="button"
          key={i.key}
          className="ltRow"
          onClick={() => (onPick ? onPick(i) : nav(labRoute(i.key)))}
        >
          <span className="ltName">
            <b>{i.last.name}</b>
            <small>
              {i.rows.length} {plural(i.rows.length, ['результат', 'результата', 'результатов'])}
            </small>
          </span>
          <Value lab={i.last} />
          <span className="ltRef">{refText(i.last)}</span>
          <Flag lab={i.last} />
          <span className="ltDate">{fullDate(i.last.date)}</span>
          <Spark rows={i.same} color={outside(i.last) ? '#df7754' : '#4379e9'} />
          <ChevronRight size={16} />
        </button>
      ))}
    </div>
  )
}
export function InvitroLoginButton() {
  const { nav } = useApp()
  return (
    <Button variant="light" className="invLoginAction" onClick={() => nav('invitro')}>
      <LogIn size={17} />
      Войти в ИНВИТРО
    </Button>
  )
}
function LabActions({ date }: { date?: string }) {
  const { open, sync, status } = useApp()
  return (
    <>
      <Button onClick={() => open({ type: 'lab', date })}>
        <Plus size={16} />
        Вручную
      </Button>
      <Button variant={ownerAccess ? 'secondary' : 'primary'} onClick={() => open({ type: 'pdf' })}>
        <FileUp size={17} />
        Из PDF
      </Button>
      {ownerAccess && remote && <InvitroLoginButton />}
      {ownerAccess && (
        <Button variant="primary" onClick={() => void sync()}>
          <RefreshCw size={17} className={status?.running ? 'spin' : ''} />
          {status?.running ? 'Загрузка' : 'Обновить из ИНВИТРО'}
        </Button>
      )}
    </>
  )
}

function LabList() {
  const { db, groups, nav, open, sub, status } = useApp()
  const [query, setQuery] = useState(''),
    [only, setOnly] = useState(false),
    [cat, setCat] = useState('')
  const view = sub === 'compare' || sub === 'dates' ? sub : 'indicators'
  const setView = (mode: string) => nav(mode === 'indicators' ? 'labs' : 'labs/' + mode)
  const dates = [...new Set([...db.visits, ...db.labs].map((l) => l.date))].sort().reverse()
  const matches = (l: Lab) =>
    normalize(l.name + ' ' + l.code).includes(normalize(query)) && (!only || outside(l))
  const filtered = groups.filter((i) => matches(i.last) && (!cat || i.cat.name === cat))
  const results = dates
    .map((date) => ({
      date,
      labs: db.labs.filter((l) => l.date === date),
      visit: db.visits.find((v) => v.date === date),
    }))
    .filter((x) => x.labs.some(matches) || (!only && !query && x.visit))
  return (
    <>
      <Head
        title="Анализы"
        sub={`${db.labs.length} ${plural(db.labs.length, ['результат', 'результата', 'результатов'])} · ${groups.length} ${plural(groups.length, ['показатель', 'показателя', 'показателей'])} · ${dates.length} ${plural(dates.length, ['дата', 'даты', 'дат'])}`}
      >
        <LabActions />
      </Head>
      <div className="toolbar">
        <Segmented
          label="Режим просмотра"
          value={view}
          onValue={setView}
          items={[
            ['indicators', 'По показателям'],
            ['dates', 'По датам'],
            ['compare', 'Сравнить'],
          ]}
        />
        <LinkButton onClick={() => nav('insights')}>Аналитика приёмов</LinkButton>
        {ownerAccess && (
          <button type="button" className="link subtle" onClick={() => open({ type: 'sync' })}>
            <Clock3 size={15} />
            ИНВИТРО ·{' '}
            {remote && status?.running
              ? 'Идёт загрузка…'
              : remote && status?.error
                ? 'Проверить подключение'
                : timeStamp(db.lastSync)}
          </button>
        )}
      </div>
      <section className="panel labList">
        <div className="calTools">
          <label className="search">
            <Search size={17} />
            <input
              type="search"
              aria-label="Найти показатель"
              placeholder="Найти показатель"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <div className="actions filters">
            {view === 'indicators' && (
              <select aria-label="Группа показателей" value={cat} onChange={(e) => setCat(e.target.value)}>
                <option value="">Все группы</option>
                {categories.map((c) => (
                  <option key={c.name}>{c.name}</option>
                ))}
              </select>
            )}
            <CheckField value={only} onValue={setOnly}>
              Вне референса
            </CheckField>
          </div>
        </div>
        {view === 'compare' ? (
          <Comparison query={query} only={only} />
        ) : view === 'indicators' ? (
          filtered.length ? (
            <Table list={filtered} />
          ) : (
            <Empty title="Нет подходящих показателей" sub="Измените фильтры или загрузите результаты." />
          )
        ) : results.length ? (
          results.map(({ date, labs, visit }) => (
            <button className="dateRow" type="button" key={date} onClick={() => nav('labs/day-' + date)}>
              <span className="flaskIcon">
                <FlaskConical size={19} />
              </span>
              <span className="grow">
                <b>{localDate(date)}</b>
                <small>
                  {visit ? 'Есть отметка в календаре' : 'Результаты лаборатории'}
                  {visit?.link ? ' · ссылка на заказ' : ''}
                </small>
              </span>
              <span>
                {labs.length} {plural(labs.length, ['результат', 'результата', 'результатов'])}
              </span>
              <span className={cx('flag', labs.some(outside) ? 'out' : 'unknown')}>
                {labs.filter(outside).length} вне референса
              </span>
              <ChevronRight size={17} />
            </button>
          ))
        ) : (
          <Empty title="Ничего не найдено" />
        )}
      </section>
      <div className="footInfo">
        <Info size={15} />
        Для каждого показателя показан последний результат. Отметки ИНВИТРО взяты из бланка. При ручном вводе
        используются указанные вами границы.
      </div>
    </>
  )
}

function Back() {
  const { nav } = useApp()
  return (
    <button type="button" className="back" onClick={() => nav('labs')}>
      <ArrowLeft size={16} />
      Все анализы
    </button>
  )
}
function Order({ visit }: { visit?: Visit }) {
  return visit?.link ? (
    <a
      className="link"
      href={visit.link}
      referrerPolicy="no-referrer"
      rel="noopener noreferrer"
      target="_blank"
    >
      Заказ ИНВИТРО <ExternalLink size={14} />
    </a>
  ) : null
}
function ContextPanel({ selected }: { selected: Pick<Lab, 'date' | 'time'> }) {
  const { db, nav, byId } = useApp()
  const [window, setWindow] = useState('7')
  const [filter, setFilter] = useState('')
  const days = Number(window)
  const rows = nearbyEntries(db.entries, selected, days).filter((e) => !filter || e.drugId === filter)
  const grouped = new Map<string, Entry[]>()
  for (const entry of rows) {
    const a = grouped.get(entry.drugId) ?? []
    a.push(entry)
    grouped.set(entry.drugId, a)
  }
  return (
    <section className="panel context">
      <div className="sectionTitle">
        <div>
          <h2>Приёмы на дату анализа</h2>
          <small>
            {shortDate(plusDays(selected.date, 1 - days))} — {fullDate(selected.date)}
            {selected.time ? ' · ' + selected.time : ''}
          </small>
        </div>
        <div className="actions filters">
          <select
            aria-label="Сопоставить препарат"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="">Все препараты</option>
            {db.drugs.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
          <Segmented
            value={window}
            onValue={setWindow}
            label="Период до анализа"
            items={[
              ['7', '7 дн.'],
              ['14', '14 дн.'],
              ['30', '30 дн.'],
            ]}
          />
        </div>
      </div>
      {rows.length ? (
        <div className="nearby">
          {[...grouped].map(([id, list]) => {
            const d = byId.get(id)!
            const skips = list.filter((e) => e.state === 'skipped').length
            const actual = list.filter((e) => e.state !== 'skipped')
            const total = actual.reduce((n, e) => n + (e.amount ?? 0), 0)
            const missing = actual.filter((e) => !e.amount).length
            return (
              <details key={id}>
                <summary>
                  <span className="inlineInfo">
                    <Dot drug={d} />
                    <b>{d.name}</b>
                  </span>
                  <span>
                    {actual.length} {plural(actual.length, ['запись', 'записи', 'записей'])}
                    {skips > 0 ? ' · пропущено ' + skips : ''}
                  </span>
                  <span>
                    {total > 0 ? fmt(total) + ' ' + d.unit : '—'}
                    {missing > 0 ? ' · без кол-ва ' + missing : ''}
                  </span>
                  <ChevronRight size={15} />
                </summary>
                {list.map((e) => (
                  <button
                    type="button"
                    className="contextRow"
                    key={e.id}
                    onClick={() => nav('calendar/' + e.date)}
                  >
                    <span>
                      {fullDate(e.date)} {e.time}
                    </span>
                    <span>{titles[e.state]}</span>
                    <span>{e.amount ? fmt(e.amount) + ' ' + d.unit : 'Без количества'}</span>
                    <ArrowUpRight size={15} />
                  </button>
                ))}
              </details>
            )
          })}
        </div>
      ) : (
        <p className="muted">За выбранный период записей нет.</p>
      )}
      <p className="footInfo">
        <Info size={15} />
        Показаны отмеченные приёмы и записи из таблицы. Пропуски исключены из суммы. Запись без времени в день
        анализа могла быть сделана после сдачи. Совпадение по датам не доказывает связь.
      </p>
    </section>
  )
}
function DayLabs({ date }: { date: string }) {
  const { db, nav, open } = useApp()
  const labs = db.labs.filter((l) => l.date === date)
  const visit = db.visits.find((v) => v.date === date)
  const list = groupLabs(labs)
  return (
    <>
      <Back />
      <Head
        title={localDate(date)}
        sub={`${labs.length} ${plural(labs.length, ['результат', 'результата', 'результатов'])} · ${labs.filter(outside).length} вне референса`}
      >
        <Button onClick={() => nav('calendar/' + date)}>
          <CalendarDays size={17} />
          Календарь
        </Button>
        <Add onClick={() => open({ type: 'lab', date })}>Добавить результат</Add>
      </Head>
      <section className="panel labList">
        <div className="sectionTitle">
          <h2>Результаты за день</h2>
          <div className="actions">
            <Order visit={visit} />
            <IconButton
              title="Изменить отметку об анализах"
              onClick={() => open({ type: 'visit', visit, date })}
            >
              <Edit3 size={16} />
            </IconButton>
          </div>
        </div>
        {visit && (
          <p className="muted">
            {visit.label} · {visit.sourceKey ? 'из таблицы' : 'из календаря'}
          </p>
        )}
        {list.length ? (
          <Table list={list} onPick={(g) => nav(labRoute(g.key, g.last.id))} />
        ) : (
          <Empty
            title="Значений за этот день пока нет"
            sub="Загрузите бланк или добавьте показатель вручную."
          >
            <LabActions date={date} />
          </Empty>
        )}
      </section>
      <ContextPanel selected={{ date, time: labs.sort(compareDates)[0]?.time ?? '' }} />
    </>
  )
}
function IndicatorPage({ indicator: g, initial }: { indicator: Indicator; initial?: string }) {
  const { db, nav, open } = useApp()
  const [picked, setPicked] = useState(initial || g.last.id)
  const [period, setPeriod] = useState(
    !initial && g.same.filter((l) => l.date >= plusDays(g.last.date, -365)).length >= 3 ? '365' : 'all',
  )
  const current = g.rows.find((r) => r.id === picked) ?? g.last
  const rows = g.rows.filter((l) => unitKey(l.unit) === unitKey(current.unit))
  const series =
    period === 'all' ? rows : rows.filter((l) => l.date >= plusDays(rows.at(-1)!.date, -Number(period)))
  const visit =
    db.visits.find((v) => v.id === current.visitId) ?? db.visits.find((v) => v.date === current.date)
  const metric = groupLabs(rows.slice(0, rows.indexOf(current) + 1))[0]
  const units = [...new Set(g.rows.map((l) => unitKey(l.unit)))]
  const pick = (id: string) => {
    setPicked(id)
    const e = g.rows.find((r) => r.id === id)
    if (!series.some((r) => r.id === id) && e) setPeriod('all')
  }
  return (
    <>
      <Back />
      <Head
        title={current.name}
        sub={
          g.cat.name +
          ' · ' +
          g.rows.length +
          ' ' +
          plural(g.rows.length, ['измерение', 'измерения', 'измерений'])
        }
      >
        <Button onClick={() => nav('labs/day-' + current.date)}>
          <FlaskConical size={16} />
          Все за {shortDate(current.date)}
        </Button>
        <Add onClick={() => open({ type: 'lab', indicator: g })}>Результат</Add>
      </Head>
      <section className="panel detailPanel">
        <div className="sectionTitle">
          <div>
            <small>
              Выбранная дата · {fullDate(current.date)} {current.time}
            </small>
            <div className="valueBig">
              <Value lab={current} />
              <Flag lab={current} />
            </div>
          </div>
          <div className="actions filters">
            {units.length > 1 && (
              <select
                aria-label="Единицы"
                value={unitKey(current.unit)}
                onChange={(e) => pick(g.rows.filter((l) => unitKey(l.unit) === e.target.value).at(-1)!.id)}
              >
                {units.map((u) => (
                  <option key={u} value={u}>
                    {u || 'Без единицы'}
                  </option>
                ))}
              </select>
            )}
            <Segmented
              value={period}
              onValue={setPeriod}
              label="Период графика"
              items={[
                ['90', '90 дней'],
                ['365', 'Год'],
                ['all', 'Всё время'],
              ]}
            />
          </div>
        </div>
        <div className="metricRef">
          <span>Референс · {refText(current)}</span>
          {metric.delta != null && metric.prev && (
            <span>
              Изменение с {fullDate(metric.prev.date)} ·{' '}
              <b>
                {metric.delta > 0 ? '+' : ''}
                {fmt(metric.delta)} {current.unit}
              </b>
            </span>
          )}
          <Order visit={visit} />
        </div>
        <LabChart rows={series} selected={picked} onPick={pick} />
        {units.length > 1 && (
          <Hint>
            У показателя несколько единиц. На графике и в изменении учитываются только результаты в выбранной
            единице.
          </Hint>
        )}
        {current.comment && (
          <details className="labComment">
            <summary>Комментарий лаборатории</summary>
            <p>{current.comment}</p>
          </details>
        )}
      </section>
      <ContextPanel selected={current} />
      <section className="panel">
        <div className="sectionTitle">
          <div>
            <h2>История измерений</h2>
            <small>Выберите строку, чтобы сопоставить результат с приёмами препаратов</small>
          </div>
        </div>
        <div className="historyLabs">
          {[...g.rows].reverse().map((l) => (
            <div key={l.id} className={cx('historyLab', l.id === current.id && 'picked')}>
              <button type="button" aria-pressed={l.id === current.id} onClick={() => pick(l.id)}>
                <span>
                  <b>{fullDate(l.date)}</b>
                  <small>
                    {l.origin === 'invitro' ? 'ИНВИТРО' : l.origin === 'pdf' ? 'Бланк PDF' : 'Вручную'}{' '}
                    {l.time}
                  </small>
                </span>
                <Value lab={l} />
                <span className="ltRef">{refText(l)}</span>
                <Flag lab={l} />
              </button>
              {l.origin !== 'invitro' ? (
                <IconButton title="Редактировать результат" onClick={() => open({ type: 'lab', lab: l })}>
                  <Edit3 size={16} />
                </IconButton>
              ) : (
                <IconButton title="Все результаты за день" onClick={() => nav('labs/day-' + l.date)}>
                  <CalendarDays size={16} />
                </IconButton>
              )}
            </div>
          ))}
        </div>
      </section>
    </>
  )
}
export function Analysis() {
  const { sub, groups } = useApp()
  if (sub.startsWith('day-') && validDay(sub.slice(4))) return <DayLabs date={sub.slice(4)} />
  const [key, id] = sub.split('~')
  const group = groups.find((g) => g.key === key)
  if (group) return <IndicatorPage key={sub} indicator={group} initial={id} />
  return <LabList />
}

function LabForm({ lab, date, indicator }: { lab?: Lab; date?: string; indicator?: Indicator }) {
  const { at, db, groups, save } = useApp()
  const confirm = useConfirm()
  const [l, setLab] = useState<Lab>(
    lab ?? {
      ...newLab(date ?? at),
      code: indicator?.last.code ?? '',
      name: indicator?.last.name ?? '',
      unit: indicator?.last.unit ?? '',
    },
  )
  const patch = (p: Partial<Lab>) => setLab({ ...l, ...p })
  const changeName = (name: string) => {
    const match = groups.find((g) => normalize(g.last.name) === normalize(name))
    patch({ name, code: match?.last.code ?? '', unit: match?.last.unit ?? l.unit })
  }
  const submit = () => {
    const visits = db.visits.filter((v) => v.date === l.date)
    const row = { ...l, ...parseRef(l.ref), visitId: visits.length === 1 ? visits[0].id : null }
    if (!row.name.trim() || !row.value.trim()) throw Error('Заполните показатель и значение')
    if (
      db.labs.some(
        (x) =>
          x.id !== l.id &&
          x.date === l.date &&
          x.time === l.time &&
          indicatorKey(x) === indicatorKey(row) &&
          unitKey(x.unit) === unitKey(l.unit) &&
          x.value.trim() === l.value.trim(),
      )
    )
      throw Error('Такой результат уже сохранён')
    return save({ put: { labs: [row] } }, 'Результат сохранён')
  }
  const del = lab && (
    <Remove
      onRemove={() =>
        confirm('Удалить результат?', lab.name + ' · ' + fullDate(lab.date), () =>
          save({ remove: { labs: [lab.id] } }, 'Результат удалён'),
        )
      }
    />
  )
  return (
    <Modal
      title={lab ? 'Изменить результат' : 'Добавить результат'}
      sub="Перенесите значение и референс из бланка"
    >
      <Form onSave={submit} side={del}>
        <div className="formGrid">
          <Field label="Показатель" wide>
            <input
              value={l.name}
              required
              list="labList"
              autoComplete="off"
              onChange={(e) => changeName(e.target.value)}
            />
            <datalist id="labList">
              {groups.map((g) => (
                <option key={g.key}>{g.last.name}</option>
              ))}
            </datalist>
          </Field>
          <DateField label="Дата сдачи" max={at} value={l.date} onValue={(date) => patch({ date })} />
          <Field label="Время">
            <input type="time" value={l.time} onChange={(e) => patch({ time: e.target.value })} />
          </Field>
          <Field label="Результат">
            <input
              required
              value={l.value}
              onChange={(e) => patch({ value: e.target.value })}
              placeholder="Число или текст"
            />
          </Field>
          <Field label="Единица">
            <input value={l.unit} onChange={(e) => patch({ unit: e.target.value })} />
          </Field>
          <Field label="Референс" hint="Интервал или ограничение">
            <input
              value={l.ref}
              placeholder="Например, 2,5 – 5"
              onChange={(e) => patch({ ref: e.target.value })}
            />
          </Field>
          <Field label="Отметка в бланке">
            <select
              value={l.flag === true ? 'out' : 'auto'}
              onChange={(e) => patch({ flag: e.target.value === 'out' ? true : null })}
            >
              <option value="auto">По границам</option>
              <option value="out">Вне референса</option>
            </select>
          </Field>
          <NoteField label="Комментарий" value={l.comment} onValue={(comment) => patch({ comment })} />
        </div>
      </Form>
    </Modal>
  )
}
function VisitForm({ visit, date }: { visit?: Visit; date?: string }) {
  const { save, db, at, open, nav } = useApp()
  const confirm = useConfirm()
  const [v, setV] = useState<Visit>(
    visit ?? { id: uid(), date: date ?? at, label: 'Анализы', link: '', sourceKey: '' },
  )
  const submit = () => {
    if (db.visits.some((x) => x.date === v.date && x.id !== v.id))
      throw Error('В этот день уже есть отметка об анализах')
    return save({ put: { visits: [v] } }, 'Отметка сохранена')
  }
  const del = visit && (
    <Remove
      onRemove={() =>
        confirm('Удалить отметку?', fullDate(visit.date) + '. Результаты анализов сохранятся.', () =>
          save({ remove: { visits: [visit.id] } }),
        )
      }
    />
  )
  return (
    <Modal title="Отметка об анализах">
      <Form onSave={submit} side={del}>
        <DateField label="Дата сдачи" value={v.date} onValue={(date) => setV({ ...v, date })} />
        <Field label="Описание">
          <input required value={v.label} onChange={(e) => setV({ ...v, label: e.target.value })} />
        </Field>
        <Field label="Ссылка на заказ ИНВИТРО">
          <input
            type="url"
            value={v.link}
            placeholder="Необязательно"
            onChange={(e) => setV({ ...v, link: e.target.value })}
          />
        </Field>
        {v.date <= at && (
          <div className="actions">
            <Button onClick={() => open({ type: 'lab', date: v.date })}>
              <Plus size={16} />
              Ввести результат
            </Button>
            {db.labs.some((l) => l.date === v.date) && (
              <Button onClick={() => nav('labs/day-' + v.date)}>Результаты за день</Button>
            )}
          </div>
        )}
      </Form>
    </Modal>
  )
}
export function LabModals({ data }: { data: Extract<ModalState, { type: 'lab' | 'visit' | 'pdf' }> }) {
  switch (data.type) {
    case 'lab':
      return <LabForm {...data} />
    case 'visit':
      return <VisitForm {...data} />
    case 'pdf':
      return <PdfModal />
  }
}
