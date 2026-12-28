import { useMemo, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  CalendarDays,
  ChartNoAxesCombined,
  ChevronLeft,
  ChevronRight,
  Clock3,
  FlaskConical,
  Info,
  LoaderCircle,
  LockKeyhole,
  SlidersHorizontal,
  Sparkles,
  Syringe,
} from 'lucide-react'
import { fullDate, plusDays, shortDate, validDay } from '../shared/dates'
import { plural, amountText } from '../shared/model'
import { readValue } from '../shared/labs'
import {
  analyzeTestosterone,
  defaults,
  reasonLabels,
  type Observation,
  type TestosteroneReport,
  type Preferences,
} from '../shared/testosterone'
import type { Insights as InsightResult } from '../shared/contracts'
import { factLabels } from '../shared/quality'
import {
  Button,
  CheckField,
  Empty,
  Head,
  IconButton,
  Hint,
  api,
  message,
  remote,
  ownerAccess,
  useApp,
} from './core'
import { EstradiolPanel } from './estradiol'
import './insights.css'
import { LevelPanel } from './level'

const nmol = (x: number) => x.toLocaleString('ru-RU', { maximumFractionDigits: 1, minimumFractionDigits: 1 })
const days = (x: number) => x + ' ' + plural(x, ['день', 'дня', 'дней'])
const tabs = [
  { id: '', title: 'Сейчас', icon: Clock3 },
  { id: 'history', title: 'Сравнение', icon: ChartNoAxesCombined },
  { id: 'estradiol', title: 'Эстрадиол и анастрозол', icon: FlaskConical },
  { id: 'qwen', title: 'Разбор Qwen', icon: Sparkles },
].filter((tab) => (!remote && ownerAccess) || tab.id !== 'qwen')

export function Insights() {
  const { db, at, sub, nav } = useApp()
  const [picked, setPicked] = useState('')
  const day = picked || at
  const setDay = (s: string) => {
    if (validDay(s)) setPicked(s)
  }
  const [prefs, setPrefs] = useState<Preferences>(defaults)
  const report = useMemo(() => analyzeTestosterone(db, day, at, prefs), [db, day, at, prefs])
  const tab = tabs.find((t) => t.id === sub)?.id || ''
  return (
    <>
      <Head
        title="Аналитика"
        sub={
          tab === ''
            ? 'Оценка общего тестостерона по времени инъекций'
            : 'Сопоставление анализов с записями о приёмах'
        }
      >
        {(tab === 'history' || tab === 'qwen') && (
          <div className="iaDates">
            <IconButton title="На день раньше" onClick={() => setDay(plusDays(day, -1))}>
              <ChevronLeft />
            </IconButton>
            <input
              aria-label="Дата оценки"
              type="date"
              value={day}
              onChange={(e) => setDay(e.target.value)}
            />
            <IconButton title="На день позже" onClick={() => setDay(plusDays(day, 1))}>
              <ChevronRight />
            </IconButton>
            <Button variant="light" onClick={() => setPicked('')}>
              Сегодня
            </Button>
          </div>
        )}
      </Head>
      <div className="iaRoot">
        <nav className="iaNav" aria-label="Разделы аналитики">
          {tabs.map(({ id, title, icon: Icon }) => (
            <a
              key={id}
              href={'#/insights' + (id ? '/' + id : '')}
              aria-current={tab === id ? 'page' : undefined}
            >
              <Icon size={17} />
              {title}
            </a>
          ))}
        </nav>
        {ownerAccess && remote && sub === 'qwen' && (
          <Hint>
            Разбор Qwen доступен в приложении на компьютере. Здесь можно посмотреть расчёты и сравнить
            результаты.
          </Hint>
        )}
        {tab === '' ? (
          <LevelPanel />
        ) : tab === 'estradiol' ? (
          <>
            <div className="iaNotice">
              <Info size={18} />
              <span>
                Здесь видна последовательность приёмов и анализов. По этим совпадениям нельзя определить,
                когда принимать анастрозол или как менять дозу. Схему обсудите с врачом.
              </span>
            </div>
            <EstradiolPanel />
          </>
        ) : tab === 'qwen' ? (
          <QwenPanel key={[db.rev, day, prefs.imported, prefs.morning].join('/')} day={day} prefs={prefs} />
        ) : (
          <>
            <div className="iaCompare">
              <Morning report={report} day={day} />
              <Plot report={report} day={day} />
            </div>
            <details className="iaPrefs">
              <summary>
                <SlidersHorizontal size={16} />
                Параметры сравнения <ChevronRight size={15} />
              </summary>
              <div className="iaCheck">
                <CheckField value={prefs.morning} onValue={(morning) => setPrefs({ ...prefs, morning })}>
                  При неполном времени считать, что в день сдачи кровь взяли до инъекции
                </CheckField>
                <CheckField value={prefs.imported} onValue={(imported) => setPrefs({ ...prefs, imported })}>
                  Учитывать инъекции со статусом «Из таблицы»
                </CheckField>
              </div>
              <p>
                Если время обоих событий указано, используем его. При одинаковом времени порядок неизвестен.
                Выбранное утро всегда считаем до инъекций этого дня. Параметры действуют до выхода из
                аналитики.
              </p>
            </details>
            <Validation report={report} day={day} />
            <History
              report={report}
              day={day}
              setDay={(s) => {
                setDay(s)
                window.scrollTo(0, 0)
              }}
            />
            <div className="iaFooter">
              <span>
                Экспериментальная оценка не заменяет измерение в лаборатории. Не используйте её для изменения
                терапии.
              </span>
              {ownerAccess && !remote && (
                <button type="button" className="link" onClick={() => nav('insights/qwen')}>
                  <Sparkles size={16} />
                  Разбор Qwen
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </>
  )
}

function Morning({ report: r, day }: { report: TestosteroneReport; day: string }) {
  const { nav, at } = useApp()
  const c = r.context
  return (
    <section className="panel iaMorning" aria-label="Оценка на утро">
      <div className="iaKicker">
        <Clock3 size={16} />
        Утро · {fullDate(day)}
      </div>
      <div aria-live="polite">
        {r.actual.length > 0 && (
          <button className="iaActual" onClick={() => nav('labs/day-' + day)}>
            Анализ · {r.actual.map((o) => o.lab.value + ' ' + o.lab.unit).join(', ')}{' '}
            <ArrowUpRight size={15} />
          </button>
        )}
        {r.estimate === null ? (
          <h2>Недостаточно данных для сравнения по дням</h2>
        ) : (
          <>
            <h2>Оценка по истории</h2>
            <strong className="iaNumber">
              ≈ {nmol(r.estimate)} <small>нмоль/л</small>
            </strong>
          </>
        )}
        {c && (
          <p>
            {days(c.lag)} с последней инъекции по календарю.{' '}
            {r.sameLag
              ? `При таком интервале найдено точных анализов — ${r.sameLag}.`
              : 'При таком интервале нет точных анализов с тем же эфиром.'}
          </p>
        )}
        {day > at && (
          <p>
            Для будущей даты предполагается, что новых инъекций до неё не будет. Планы не считаются
            выполненными.
          </p>
        )}
      </div>
      {c && (
        <button type="button" className="iaInjection" onClick={() => nav('calendar/' + c.lastDate)}>
          <Syringe size={19} />
          <span>
            <b>
              {c.ester} · {amountText(c.amount)} мг
            </b>
            <small>
              {fullDate(c.lastDate)} · за 14 дней {amountText(c.sum)} мг
            </small>
          </span>
          <ChevronRight size={17} />
        </button>
      )}
      {r.blockers.length > 0 ? (
        <ul className="iaIssues">
          {r.blockers.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      ) : (
        <div className="iaIssues">
          Медиана трёх результатов
          <div className="actions">
            {r.neighbors.map(({ lab }) => (
              <button className="link" onClick={() => nav('labs/day-' + lab.date)} key={lab.id}>
                {fullDate(lab.date)}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="iaLast">
        <button className="link" type="button" onClick={() => nav('calendar/' + day)}>
          <CalendarDays size={16} />
          Открыть день
        </button>
      </div>
    </section>
  )
}

type Point = Observation & { context: NonNullable<Observation['context']>; n: number }
function Plot({ report: r, day }: { report: TestosteroneReport; day: string }) {
  const { nav } = useApp()
  const [active, select] = useState('')
  const points = r.rows.filter(
    (row): row is Point =>
      row.lab.date < day &&
      row.context !== null &&
      row.n !== null &&
      (row.reason === 'ok' || row.reason === 'limit'),
  )
  const last = points.find((p) => p.lab.id === active) ?? points.at(-1)
  const step = (direction: number) => {
    if (last) select(points[(points.indexOf(last) + direction + points.length) % points.length].lab.id)
  }
  const maxY = Math.max(1, Math.ceil(points.reduce((m, p) => Math.max(m, p.n), 0) / 4)) * 4
  const end = points.reduce((m, p) => Math.max(m, p.context.lag), Math.max(5, r.context?.lag ?? 0))
  const left = (x: number) => `${((x + 0.5) / (end + 1)) * 100}%`
  const top = (n: number) => `${(1 - n / maxY) * 100}%`
  const limits = points.some((p) => p.reason === 'limit')
  const prop = points.some((p) => p.context.ester === 'Пропионат')
  const shown = r.rows.filter((row) => row.lab.date < day).length
  return (
    <section className="panel iaChart">
      <div className="sectionTitle">
        <div>
          <h2>Общий тестостерон</h2>
          <small>
            Точных сопоставлений до {shortDate(day)} · {r.history.length} из {shown}
          </small>
        </div>
        <span className="iaUnit">нмоль/л</span>
      </div>
      {!last ? (
        <Empty
          title="Нет точек для сравнения"
          sub="Проверьте записи инъекций, единицы измерения и дату анализа."
        />
      ) : (
        <>
          <div className="iaLegend">
            {points.some((p) => p.context.ester === 'Энантат') && (
              <span>
                <i />
                Энантат
              </span>
            )}
            {prop && (
              <span>
                <i className="iaProp" />
                Пропионат
              </span>
            )}
            {limits && <span>↕ Граница</span>}
            {r.context && (
              <span>
                <i className="iaMark" />
                Выбранный интервал
              </span>
            )}
          </div>
          <div className="iaPlot" role="group" aria-label="Результаты по интервалам после инъекций">
            {Array.from({ length: 5 }, (_, i) => (
              <div className="iaRule" key={i} style={{ top: top((i * maxY) / 4) }}>
                <span>{(i * maxY) / 4}</span>
              </div>
            ))}
            {r.context && (
              <i className="iaInterval" style={{ left: left(r.context.lag), width: `${85 / (end + 1)}%` }} />
            )}
            {Array.from({ length: end + 1 }, (_, x) => (
              <span className="iaTick" style={{ left: left(x) }} key={x}>
                {x}
              </span>
            ))}
            {points.map((p) => {
              const { lab, n, context: c } = p
              const title = `${fullDate(lab.date)} · ${lab.value} нмоль/л · ${c.ester} · ${days(c.lag)}`
              const Limit = ['>', '≥'].includes(readValue(lab.value).sign) ? ArrowUp : ArrowDown
              return (
                <button
                  key={lab.id}
                  aria-pressed={p === last}
                  className={'iaPoint' + (c.ester === 'Пропионат' ? ' iaProp' : '')}
                  title={title}
                  aria-label={title}
                  style={{ left: left(c.lag), top: top(n) }}
                  onClick={() => select(lab.id)}
                >
                  {p.reason === 'limit' ? <Limit size={18} strokeWidth={3} /> : <i />}
                </button>
              )
            })}
          </div>
          <div className="iaAxis">Дни после инъекции по календарю</div>
          <div className="iaPointInfo" aria-live="polite">
            <div>
              <b>{last.lab.value} нмоль/л</b> · {fullDate(last.lab.date)}
              <small>
                {last.context.ester} · {amountText(last.context.amount)} мг · {days(last.context.lag)} до
                анализа
              </small>
            </div>
            <div className="actions">
              {points.length > 1 && (
                <>
                  <IconButton title="Предыдущая точка" onClick={() => step(-1)}>
                    <ChevronLeft size={16} />
                  </IconButton>
                  <IconButton title="Следующая точка" onClick={() => step(1)}>
                    <ChevronRight size={16} />
                  </IconButton>
                </>
              )}
              <button className="link" onClick={() => nav('labs/day-' + last.lab.date)}>
                К анализу <ArrowUpRight size={15} />
              </button>
            </div>
          </div>
        </>
      )}
    </section>
  )
}

function Validation({ report: r, day }: { report: TestosteroneReport; day: string }) {
  const stats = r.report
  return (
    <section className="panel iaValidation">
      <div className="sectionTitle">
        <div>
          <h2>Проверка на прошлых датах</h2>
          <small>Каждый раз скрываем результат и используем только более ранние анализы.</small>
        </div>
        <span className="iaPill">
          {stats.count} {plural(stats.count, ['проверка', 'проверки', 'проверок'])}
        </span>
      </div>
      {stats.mae !== null && stats.naive !== null ? (
        <div className="iaValidationGrid">
          <div>
            <b>Средняя абсолютная ошибка</b>
            <small>Чем меньше, тем точнее. Здесь учтены и непохожие наблюдения с тем же эфиром.</small>
          </div>
          <div className="iaBars">
            {[
              ['По трём ближайшим', stats.mae],
              ['По последнему анализу', stats.naive],
            ].map(([label, n]) => (
              <div key={label}>
                <span>{label}</span>
                <div>
                  <i style={{ width: `${(Number(n) / Math.max(stats.mae!, stats.naive!, 0.01)) * 100}%` }} />
                </div>
                <b>{nmol(Number(n))} нмоль/л</b>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <p>Для первой проверки нужны хотя бы четыре точных анализа с одним эфиром до {fullDate(day)}.</p>
      )}
      {stats.count > 0 && (
        <details className="iaMethod">
          <summary>
            Ошибки по датам <ChevronRight size={15} />
          </summary>
          <p>Отклонение от измерения в нмоль/л. Меньшее отклонение выделено жирным.</p>
          <div className="iaTrials">
            <span>Дата</span>
            <span>Три ближайших</span>
            <span>Последний анализ</span>
          </div>
          {r.trials
            .slice()
            .reverse()
            .map(({ row, error, naive }) => (
              <div key={row.lab.id} className="iaTrials">
                <span>{fullDate(row.lab.date)}</span>
                <span>{error < naive ? <b>{nmol(error)}</b> : nmol(error)}</span>
                <span>{naive < error ? <b>{nmol(naive)}</b> : nmol(naive)}</span>
              </div>
            ))}
        </details>
      )}
      <details className="iaMethod">
        <summary>
          Как устроен расчёт <ChevronRight size={15} />
        </summary>
        <p>
          Учитываем общий тестостерон в нмоль/л и инъекции энантата или пропионата в мг. Сравниваем отдельно
          для каждого эфира. Период составляет 14 календарных дней, включая день анализа. Это технический
          выбор для сравнения записей.
        </p>
        <p>
          Для проверки берём медиану трёх наиболее близких результатов. Разница в один день по весу равна 25%
          разницы в количестве за последний день инъекций или сумме за период. Точки со знаками неравенства не
          считаем точными значениями.
        </p>
        <p>
          Для оценки на утро нужны три наблюдения в пределах одного дня и 25% по обоим количествам. Каждый
          параметр должен попадать в их общий диапазон. При похожем результате с неравенством оценка скрыта.
        </p>
        <p>
          Требуем также пять проверок с такими же ограничениями для этого эфира и меньшую ошибку, чем у
          последнего анализа. Это экспериментальные условия, без клинической валидации. Другие препараты,
          перерывы в записях и индивидуальные изменения могут влиять на результат.
        </p>
      </details>
    </section>
  )
}
function History({
  report: r,
  day,
  setDay,
}: {
  report: TestosteroneReport
  day: string
  setDay: (s: string) => void
}) {
  const { nav } = useApp()
  const [filter, setFilter] = useState('all')
  const rows = r.rows
    .filter(
      (row) =>
        filter === 'all' ||
        (filter === 'in' ? row.reason === 'ok' && row.lab.date < day : row.reason !== 'ok'),
    )
    .reverse()
  return (
    <section className="panel iaHistory">
      <div className="sectionTitle">
        <div>
          <h2>История сопоставлений</h2>
          <small>Нажмите на дату, чтобы проверить оценку для этого утра.</small>
        </div>
        <select aria-label="Фильтр сопоставлений" value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="all">Все результаты ({r.rows.length})</option>
          <option value="in">В сравнении ({r.history.length})</option>
          <option value="out">С ограничениями ({r.rows.filter((o) => o.reason !== 'ok').length})</option>
        </select>
      </div>
      {!rows.length ? (
        <Empty title="Нет подходящих анализов" />
      ) : (
        <div className="iaTable">
          <div className="iaTr iaTableHead">
            <span>Дата сдачи</span>
            <span>Тестостерон</span>
            <span>Инъекция</span>
            <span>Интервал</span>
            <span>Статус</span>
          </div>
          {rows.map(({ lab, context: c, reason }) => (
            <div className="iaTr" data-current={lab.date === day} key={lab.id}>
              <button type="button" className="link" onClick={() => setDay(lab.date)}>
                {fullDate(lab.date)}
              </button>
              <button className="iaReading" onClick={() => nav('labs/day-' + lab.date)}>
                {lab.value} {lab.unit}
                <ArrowUpRight size={14} />
              </button>
              {c ? (
                <button
                  className="iaToDate"
                  onClick={() => nav('calendar/' + c.lastDate)}
                  title={'Инъекции за ' + fullDate(c.lastDate)}
                >
                  {c.ester} · {amountText(c.amount)} мг
                  <small>
                    {shortDate(c.lastDate)} · {c.imported ? 'есть импорт' : 'по отметкам'}
                  </small>
                </button>
              ) : (
                <span>—</span>
              )}
              <span>{c ? days(c.lag) : '—'}</span>
              <span className={reason === 'ok' && lab.date < day ? 'iaOk' : 'iaDim'}>
                {reason !== 'ok'
                  ? reasonLabels[reason]
                  : lab.date === day
                    ? 'Выбранная дата'
                    : lab.date > day
                      ? 'Позднее выбранной даты'
                      : r.similar.some((s) => s.lab.id === lab.id)
                        ? 'Похожие условия'
                        : 'В сравнении'}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

const notes: Record<string, string> = {
  sparse:
    'Часть анализов не попадает в выборку. Откройте историю и выберите «С ограничениями», чтобы проверить причины по каждой дате.',
  gap: 'Для сравнения важны эфир, интервал после последней инъекции и количество препарата за период. Совпадения только по дате недостаточно.',
  limits:
    'Лаборатория указала границу. Реальное значение неизвестно, поэтому замена знака неравенства точным числом исказила бы расчёт.',
  before: 'Пустой журнал не доказывает отсутствие инъекций. Проверьте, есть ли старые записи за эти даты.',
  unknown:
    'В истории есть инъекции без количества в мг или с неизвестным порядком в день анализа. Уточняйте только известные данные.',
  mixed: 'За один период отмечены разные эфиры. Такие анализы исключены из сравнения с одним эфиром.',
  imports:
    'Часть расчёта зависит от исходной таблицы. В параметрах сравнения можно оставить только подтверждённые инъекции и посмотреть, что изменится.',
  unresolved:
    'План в журнале не подтверждает, что инъекция состоялась. Проверьте статус записей за прошедшие даты.',
  trials:
    'Для проверки надёжности приложение по очереди скрывает каждый результат. Пока мало дат, для которых нашлось три похожих более ранних наблюдения.',
  error:
    'При проверке прошлых дат сравнение по инъекциям не всегда точнее простого повторения предыдущего результата.',
  tablets:
    'За 14 дней с учётом даты сдачи в части случаев нет записей о предшествующем приёме. Это не доказывает, что приёма не было.',
  timing:
    'Порядок «сначала анализ, затем инъекция» не распространяется на таблетки. Без точного времени приём в день анализа нельзя отнести к событиям до сдачи.',
}

function QwenPanel({ day, prefs }: { day: string; prefs: Preferences }) {
  const { db, nav } = useApp()
  const [result, setResult] = useState<InsightResult | null>(null)
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  async function run() {
    setBusy(true)
    setError('')
    setResult(null)
    try {
      setResult(await api('insights', { rev: db.rev, body: { day, ...prefs } }))
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="panel iaQwen">
      <div className="iaQHeader">
        <div className="iaSpark">
          <Sparkles size={25} />
        </div>
        <div>
          <div className="iaKicker">Qwen3 4B · локально</div>
          <h2>Что ограничивает точность?</h2>
        </div>
        <Button variant="primary" disabled={busy} onClick={() => void run()}>
          {busy ? <LoaderCircle className="spin" /> : <Sparkles />}
          {busy ? 'Идёт разбор…' : result ? 'Повторить разбор' : 'Разобрать данные'}
        </Button>
      </div>
      <p>
        Qwen выберет до трёх важных ограничений из сводной статистики. Для сравнения по дням берём данные до{' '}
        {fullDate(day)}, для эстрадиола — всю историю и период в 14 дней.
      </p>
      <div className="iaNotice">
        <LockKeyhole size={17} />
        <span>
          Локальная модель получает только названия показателей качества и счётчики. Даты, значения анализов,
          дозы и заметки остаются в журнале. Расчёты и пояснения формирует приложение.
        </span>
      </div>
      {error && <Hint tone="warn">{error}</Hint>}
      <div aria-live="polite">
        {busy && <p>Запускаем модель в Docker. Первый ответ может занять около минуты.</p>}
        {result && !result.focus.length && (
          <p>В этой выборке нет показателей для разбора. Модель не запускалась.</p>
        )}
        {result &&
          result.focus.map((id, i) => {
            const fact = result.facts.find((f) => f.id === id)
            if (!fact) return null
            const e2 = id === 'timing' || id === 'tablets'
            return (
              <article className="iaFact" key={id}>
                <span>{i + 1}</span>
                <div>
                  <h3>
                    {factLabels[id]} · {fact.count} из {fact.total}
                  </h3>
                  <p>{notes[id]}</p>
                  <button
                    className="link"
                    onClick={() => nav(e2 ? 'insights/estradiol' : 'insights/history')}
                  >
                    {e2 ? 'Посмотреть приёмы' : 'К сопоставлениям'} <ChevronRight size={15} />
                  </button>
                </div>
              </article>
            )
          })}
      </div>
      {result && result.facts.length > 0 && (
        <details className="iaMethod">
          <summary>
            Все переданные счётчики <ChevronRight size={15} />
          </summary>
          {result.facts.map((f) => (
            <p key={f.id}>
              {factLabels[f.id]} · {f.count} из {f.total}
            </p>
          ))}
        </details>
      )}
    </section>
  )
}
