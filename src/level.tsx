import { useEffect, useMemo, useState } from 'react'
import {
  ArrowRight,
  ChartSpline,
  ChevronDown,
  ChevronRight,
  Clock3,
  Info,
  SlidersHorizontal,
  Syringe,
} from 'lucide-react'
import { fullDate, isoLocal, plusDays, validDay } from '../shared/dates'
import { amountText, plural } from '../shared/model'
import { estimateLevel, type LevelReport, type Moment } from '../shared/exposure'
import { Button, CheckField, useApp } from './core'
import './level.css'

function clock() {
  const d = new Date()
  return { date: isoLocal(d), time: d.toTimeString().slice(0, 5) }
}
function offset(moment: Moment, hours: number) {
  const [h, m] = moment.time.split(':').map(Number)
  const minutes = 60 * h + m - 60 * hours
  const rest = ((minutes % 1440) + 1440) % 1440
  return {
    date: plusDays(moment.date, Math.floor(minutes / 1440)),
    time: [Math.floor(rest / 60), rest % 60].map((n) => String(n).padStart(2, '0')).join(':'),
  }
}
const duration = (hours: number) =>
  `${Math.floor(Math.round(hours * 60) / 60)} ч ${Math.round(hours * 60) % 60} мин`
const short = (day: string) => fullDate(day).slice(0, 5)
const round = (v: number) => Math.round(v).toLocaleString('ru-RU')
const unit = 'нмоль/л'

function useLevel() {
  const { db } = useApp()
  const [now, setNow] = useState(clock)
  const [picked, pick] = useState<Moment | null>(null)
  const [assumedTime, setAssumed] = useState('12:00')
  const [imported, setImported] = useState(true)
  useEffect(() => {
    const refresh = () => {
      const next = clock()
      setNow((n) => (n.date === next.date && n.time === next.time ? n : next))
    }
    const timer = setInterval(refresh, 5000)
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])
  const moment = picked || now
  const live = !picked
  const future = moment.date + moment.time > now.date + now.time
  const report = useMemo(
    () => estimateLevel(db, future ? now : moment, { assumedTime, imported, live }),
    [db, moment, now, live, assumedTime, imported, future],
  )
  const { last, elapsedHours, lagRange, amountRange } = report
  const outside =
    elapsedHours !== null && lagRange && (elapsedHours < lagRange[0] || elapsedHours > lagRange[1])
  const doseOutside = last && amountRange && (last.amount < amountRange[0] || last.amount > amountRange[1])
  return {
    now,
    setNow,
    pick,
    assumedTime,
    setAssumed,
    imported,
    setImported,
    moment,
    live,
    future,
    report,
    outside,
    doseOutside,
  }
}

function MiniCurve({ series }: { series: LevelReport['series'] }) {
  if (series.length < 2) return null
  const points = [...series].reverse()
  const max = Math.max(...points.map((p) => p.high), 1)
  const coords = (key: 'value' | 'high' | 'low') =>
    points.map((p, i) =>
      [5 + (120 * i) / (points.length - 1), 53 - (46 * p[key]) / max].map((n) => n.toFixed(2)).join(','),
    )
  const end = points.at(-1)!
  return (
    <svg className="currentCurve" viewBox="0 0 130 60" aria-hidden="true" fill="none">
      <path d="M5 53H125 M5 30H125 M5 7H125" stroke="#d8e1f8" strokeDasharray="3 4" />
      <polygon
        points={[...coords('high'), ...coords('low').reverse()].join(' ')}
        fill="currentColor"
        opacity=".14"
      />
      <polyline
        points={coords('value').join(' ')}
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle
        cx="125"
        cy={53 - (46 * end.value) / max}
        r="4.3"
        fill="currentColor"
        stroke="white"
        strokeWidth="1.8"
      />
    </svg>
  )
}

export function LevelSummary() {
  const { nav } = useApp()
  const { moment, report, outside, doseOutside } = useLevel()
  const { estimate, low, high, mae, last, trials } = report
  return (
    <section className="overviewBox currentLevel" aria-label="Расчёт общего тестостерона сейчас">
      <button
        className="currentTitle"
        type="button"
        onClick={() => nav('insights')}
        aria-label="Открыть расчёт тестостерона в аналитике"
      >
        <span>
          <ChartSpline size={19} />
          Общий тестостерон
        </span>
        <ChevronRight size={19} />
      </button>
      {estimate !== null && low !== null && high !== null ? (
        <>
          <div className="currentResult">
            <div>
              <small>
                Оценка на <time dateTime={moment.date + 'T' + moment.time}>{moment.time}</time>
              </small>
              <div className="currentNumber">
                <b>≈ {round(estimate)}</b> {unit}
              </div>
            </div>
            <MiniCurve series={report.series} />
          </div>
          <div className="currentStats">
            <div>
              <small>Разброс модели</small>
              <strong>
                {round(low)}–{round(high)}
              </strong>{' '}
              {unit}
            </div>
            <div>
              <small>Средняя ошибка</small>
              {mae === null ? (
                <span>Пока нет проверок</span>
              ) : (
                <>
                  <strong>{round(mae)}</strong> {unit}
                </>
              )}
            </div>
          </div>
          <div className="currentFoot">
            {last && (
              <small>
                Инъекция {short(last.date)} {last.assumed ? 'около ' : 'в '}
                {last.time}
                {mae !== null &&
                  ' · ' +
                    trials.length +
                    ' ' +
                    plural(trials.length, ['проверка', 'проверки', 'проверок']) +
                    ' по истории'}
              </small>
            )}
            {(outside || doseOutside) && (
              <small className="currentAlert">
                <Info size={15} />В истории нет проверки для таких условий.
              </small>
            )}
            <small>Фактический уровень может выйти за этот диапазон.</small>
          </div>
        </>
      ) : (
        <div className="currentEmpty">
          <p>{report.error}</p>
          <button type="button" className="link" onClick={() => nav('insights')}>
            Открыть аналитику <ArrowRight size={15} />
          </button>
        </div>
      )}
    </section>
  )
}

export function LevelPanel() {
  const { db, nav } = useApp()
  const {
    now,
    setNow,
    pick,
    assumedTime,
    setAssumed,
    imported,
    setImported,
    moment,
    live,
    future,
    report,
    outside,
    doseOutside,
  } = useLevel()
  const { estimate, low, high, last, elapsedHours, mae, lagRange, amountRange } = report
  const labs = db.labs.filter(
    (l) => l.code === '64TES' && l.date === moment.date && l.time && l.time <= moment.time,
  )
  return (
    <>
      <section className="panel lcPanel" aria-label="Тестостерон по времени инъекции">
        <div className="lcHead">
          <h2>Общий тестостерон</h2>
          <div className="lcWhen">
            <input
              type="date"
              aria-label="Дата расчёта"
              value={moment.date}
              max={now.date}
              onChange={(e) => {
                if (validDay(e.target.value)) pick({ ...moment, date: e.target.value })
              }}
            />
            <input
              type="time"
              aria-label="Время расчёта"
              value={moment.time}
              onChange={(e) => {
                if (e.target.value) pick({ ...moment, time: e.target.value })
              }}
            />
            <Button
              aria-pressed={live}
              variant={live ? 'light' : 'primary'}
              onClick={() => {
                setNow(clock())
                pick(null)
              }}
            >
              <Clock3 size={15} />
              Сейчас
            </Button>
          </div>
        </div>
        {future ? (
          <div className="lcAlert">
            <Info size={18} />
            Выберите прошедший момент или нажмите «Сейчас». Здесь учитываются только состоявшиеся инъекции.
          </div>
        ) : (
          <>
            <div className="lcLayout">
              <div className="lcReadout">
                <div className="lcKicker">
                  <i />
                  {live ? 'Оценка сейчас' : 'Оценка на ' + short(moment.date)} · {moment.time}
                </div>
                {estimate !== null && low !== null && high !== null ? (
                  <>
                    <div className="lcNumber">
                      <b>≈ {round(estimate)}</b> <span>{unit}</span>
                    </div>
                    <div className="lcStats">
                      <div>
                        <small>Варианты модели</small>
                        <strong>
                          {round(low)}–{round(high)}
                        </strong>{' '}
                        {unit}
                      </div>
                      <div>
                        <small>Ошибка по истории</small>
                        <strong>{mae === null ? '—' : round(mae)}</strong> {mae !== null && unit}
                      </div>
                    </div>
                    <p>
                      {(outside || doseOutside) && <b>Для таких условий нет точной проверки. </b>}
                      Фактический уровень может выйти за границы расчётных вариантов.
                    </p>
                  </>
                ) : (
                  <p className="lcEmpty">{report.error}</p>
                )}
                {last && elapsedHours !== null ? (
                  <button className="lcLast" type="button" onClick={() => nav('calendar/' + last.date)}>
                    <Syringe size={20} />
                    <span>
                      <b>Энантат · {amountText(last.amount)} мг</b>
                      <small>
                        {short(last.date)} {last.assumed ? 'около ' : 'в '}
                        {last.time} · прошло {duration(elapsedHours)}
                      </small>
                    </span>
                    <ChevronRight size={17} />
                  </button>
                ) : (
                  <button className="link" onClick={() => nav('calendar/' + moment.date)}>
                    Открыть календарь <ArrowRight size={15} />
                  </button>
                )}
                {labs.length > 0 && (
                  <button className="link" onClick={() => nav('labs/day-' + moment.date)}>
                    Анализ за этот день · {labs.map((l) => l.value + ' ' + l.unit).join(', ')}
                  </button>
                )}
              </div>
              {report.series.length > 1 ? (
                <Trend report={report} moment={moment} />
              ) : (
                <div className="lcGap">
                  <ChartSpline size={30} />
                  Здесь появится расчётная кривая, когда в журнале будет достаточно данных для оценки.
                </div>
              )}
            </div>
            {estimate !== null && (
              <div className="lcAlert">
                <Info size={18} />
                <div>
                  <b>
                    {outside || doseOutside
                      ? 'Условия отличаются от прошлых измерений. '
                      : 'Оценка приблизительная. '}
                  </b>
                  {outside && lagRange && (
                    <>
                      Точные анализы были через {round(lagRange[0])}–{round(lagRange[1])} ч после
                      инъекции.{' '}
                    </>
                  )}
                  {doseOutside && amountRange && (
                    <>
                      Тогда за одну инъекцию отмечено {amountText(amountRange[0])}–
                      {amountText(amountRange[1])} мг.{' '}
                    </>
                  )}
                  {outside || doseOutside ? 'Ошибка для такого случая неизвестна. ' : ''}
                  Сценарий предполагает внутримышечное введение. Не меняйте схему по этому расчёту.
                </div>
              </div>
            )}
          </>
        )}
        <details className="lcDetails">
          <summary>
            <SlidersHorizontal size={16} />
            Время и записи инъекций <ChevronDown size={16} />
          </summary>
          <div className="lcPrefs">
            <label>
              Если время не указано{' '}
              <input
                type="time"
                aria-label="Время инъекций без отметки"
                value={assumedTime}
                onChange={(e) => {
                  if (e.target.value) setAssumed(e.target.value)
                }}
              />
            </label>
            <CheckField value={imported} onValue={setImported}>
              Учитывать записи из таблицы
            </CheckField>
          </div>
          <p>
            Время из журнала имеет приоритет над выбранным значением. Эти настройки действуют до выхода из
            вкладки и не меняют записи.
          </p>
          {!future && !report.error && (
            <div className="lcShots">
              {report.injections
                .slice()
                .reverse()
                .map((e, i) => (
                  <button type="button" key={i} onClick={() => nav('calendar/' + e.date)}>
                    <span>
                      {short(e.date)} · {e.assumed ? '≈ ' : ''}
                      {e.time}
                    </span>
                    <b>{amountText(e.amount)} мг</b>
                    <small>{e.imported ? 'Из таблицы' : 'Выполнено'}</small>
                  </button>
                ))}
            </div>
          )}
        </details>
      </section>
      {!future && <Reliability r={report} />}
    </>
  )
}

function Trend({ report: r, moment }: { report: LevelReport; moment: Moment }) {
  const [hover, select] = useState<number | null>(null)
  const series = r.series
  const count = series.length - 1,
    index = Math.min(count, hover ?? 0)
  const point = series[index]
  const top = Math.max(4, Math.ceil(Math.max(...series.map((p) => p.high)) / 20) * 20)
  const x = (i: number) => 600 - (600 * i) / count
  const y = (n: number) => 200 - (200 * n) / top
  const curve = (key: 'value' | 'high' | 'low') => series.map((p, i) => x(i) + ',' + y(p[key]))
  const marks = r.injections.filter((e) => e.hoursAgo <= series[count].hoursAgo)
  const date = offset(moment, point.hoursAgo)
  return (
    <div className="lcChart">
      <div className="lcTitle">
        <h3>Динамика за {count === 84 ? 'неделю' : count * 2 + ' ч'}</h3>
        <span>{unit}</span>
      </div>
      <div className="lcLegend">
        <span>
          <i />
          Расчёт
        </span>
        <span>
          <i />
          Варианты модели
        </span>
        <span>
          <i />
          Инъекция
        </span>
      </div>
      <div
        className="lcCanvas"
        onPointerLeave={() => select(null)}
        onPointerMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect()
          select(Math.max(0, Math.min(count, Math.round(((rect.right - e.clientX) / rect.width) * count))))
        }}
      >
        {[0, 1, 2, 3, 4].map((n) => (
          <div key={n} className="lcGrid" style={{ bottom: n * 25 + '%' }}>
            <span>{(n * top) / 4}</span>
          </div>
        ))}
        <svg viewBox="0 0 600 200" preserveAspectRatio="none" aria-hidden="true">
          <polygon
            points={curve('high').concat(curve('low').reverse()).join(' ')}
            fill="#e1ecff"
            fillOpacity=".85"
          />
          {marks.map((e, i) => (
            <line
              key={i}
              x1={x(e.hoursAgo / 2)}
              y1={0}
              x2={x(e.hoursAgo / 2)}
              y2={200}
              stroke="#11997c"
              strokeDasharray="4 4"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          <polyline
            points={curve('value').join(' ')}
            fill="none"
            stroke="#3268ed"
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
            strokeWidth="2.8"
          />
        </svg>
        {marks.map((e, i) => (
          <i key={i} className="lcMark" style={{ left: x(e.hoursAgo / 2) / 6 + '%' }} />
        ))}
        <i className="lcHair" style={{ left: x(index) / 6 + '%' }} />
        <i className="lcDot" style={{ left: x(index) / 6 + '%', top: y(point.value) / 2 + '%' }} />
        {Array.from({ length: Math.min(count, 7) + 1 }, (_, i) => {
          const k = Math.round((i * count) / Math.min(count, 7)),
            mark = offset(moment, 2 * k)
          return (
            <span key={k} className="lcTick" style={{ left: x(k) / 6 + '%' }}>
              {count >= 48 ? short(mark.date) : mark.time}
            </span>
          )
        })}
        <input
          type="range"
          min={0}
          max={count}
          value={count - index}
          aria-label="Момент на графике"
          aria-valuetext={`${fullDate(date.date)} ${date.time} · ${round(point.value)} ${unit}`}
          onChange={(e) => select(count - Number(e.target.value))}
          onBlur={() => select(null)}
        />
      </div>
      <div className="lcTooltip">
        <b>
          {short(date.date)} · {date.time}
        </b>
        <span>
          ≈ {round(point.value)} {unit}
        </span>
        <small>
          {round(point.low)}–{round(point.high)} по моделям
        </small>
      </div>
    </div>
  )
}

function Reliability({ r }: { r: LevelReport }) {
  const { nav } = useApp()
  const n = r.trials.length
  const worst = n ? Math.max(...r.trials.map((t) => t.error)) : 0
  return (
    <section className="panel lcReliability">
      <div className="sectionTitle">
        <h2>Насколько точен расчёт</h2>
        <button className="link" onClick={() => nav('insights/history')}>
          Сравнение по дням <ArrowRight size={16} />
        </button>
      </div>
      <p>
        Для настройки модели использованы точные результаты ({r.exact}) и границы измерений ({r.limits}). При
        проверке каждой даты приложение видит только предыдущие результаты.
      </p>
      {r.mae !== null && r.naive !== null ? (
        <>
          <div className="lcMetrics">
            <div>
              <span>Проверено</span>
              <strong>
                {n} {plural(n, ['дата', 'даты', 'дат'])}
              </strong>
            </div>
            <div>
              <span>Средняя ошибка</span>
              <strong>
                {round(r.mae)} {unit}
              </strong>
            </div>
            <div>
              <span>Самая большая ошибка</span>
              <strong>
                {round(worst)} {unit}
              </strong>
            </div>
            <div>
              <span>При повторе прошлого анализа</span>
              <strong>
                {round(r.naive)} {unit}
              </strong>
            </div>
          </div>
          <p>
            Это абсолютные отклонения на прошлых датах. Гарантировать такую же погрешность сейчас нельзя.
            Результаты со знаками неравенства в эти ошибки не входят.
          </p>
          <details className="lcDetails">
            <summary>
              Проверки по датам, {unit}
              <ChevronDown size={16} />
            </summary>
            <div className="lcCheck">
              <span>Дата</span>
              <span>Расчёт</span>
              <span>Анализ</span>
              <span>Ошибка</span>
            </div>
            {r.trials.map((t) => (
              <div key={t.date} className="lcCheck">
                <button className="link" onClick={() => nav('labs/day-' + t.date)}>
                  {fullDate(t.date)}
                </button>
                <span>{round(t.prediction)}</span>
                <span>{amountText(t.actual)}</span>
                <b>{round(t.error)}</b>
              </div>
            ))}
            {r.bounds.map((t) => (
              <p key={t.date}>
                {fullDate(t.date)} · Известна только граница.{' '}
                {t.miss > 0
                  ? `Отклонение не меньше ${Math.floor(t.miss)} ${unit}.`
                  : 'Отклонение неизвестно.'}
              </p>
            ))}
          </details>
        </>
      ) : (
        <p>Пока нет дат для независимой проверки.</p>
      )}
      <details className="lcDetails">
        <summary>
          Как получена оценка <ChevronDown size={16} />
        </summary>
        <p>
          Для каждого момента складываем расчётный вклад инъекций энантата за предыдущие 35 суток. Каждая
          кривая постепенно растёт и затем снижается. Пропуски не учитываем, при незакрытом плане или разных
          эфирах оценку не строим.
        </p>
        <p>
          Масштаб подбираем по отношениям общего тестостерона к расчётному вкладу на момент взятия крови.
          Нужны три точных результата. Для неравенств определяем возможные границы медианы. Берём середину
          этого диапазона. Анализы за выбранный день и более поздние результаты в расчёт не входят.
        </p>
        <p>
          Базовый сценарий использует периоды полувыведения двух компонентов кривой 4,5 и 0,5 суток. Для
          сравнения также считаем варианты 2,5 и 0,25 суток, 4,5 и 1 сутки. Это допущения для внутримышечного
          энантата. Закрашенная область показывает чувствительность к этим параметрам и границам измерений.
          Она не является доверительным интервалом.
        </p>
        <p>
          При отсутствии времени анализа предполагаем 08:00. На графике прошедшая неделя пересчитана с одной
          калибровкой на выбранную дату. Собственная выработка гормона, влияние других препаратов и возможные
          пробелы в журнале отдельно не моделируются.
        </p>
        <p>
          Основа модели —{' '}
          <a
            href="https://pmc.ncbi.nlm.nih.gov/articles/PMC7348046/"
            target="_blank"
            rel="noopener noreferrer"
          >
            однокамерная модель
          </a>
          . Для выбора формы кривой использованы данные из описаний{' '}
          <a
            href="https://www.medicines.org.uk/emc/product/102733/smpc"
            target="_blank"
            rel="noopener noreferrer"
          >
            тестостерона энантата
          </a>{' '}
          и{' '}
          <a
            href="https://bag-p-001.sitecorecontenthub.cloud/api/public/content/testoviron-depot-smpc-sep-2020-1-cba31b1230904869809d5fa8f2a29fa1"
            target="_blank"
            rel="noopener noreferrer"
          >
            Testoviron Depot
          </a>
          . Персональная модель клинически не проверена.
        </p>
      </details>
    </section>
  )
}
