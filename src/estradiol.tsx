import { Fragment, useMemo, useState } from 'react'
import { CalendarDays, ChevronDown, FileText } from 'lucide-react'
import { fullDate } from '../shared/dates'
import { estradiolHistory, type HistoryWindow } from '../shared/estradiol'
import { plural, titles } from '../shared/model'
import { Button, Empty, Segmented, useApp } from './core'
import './estradiol.css'

type Row = ReturnType<typeof estradiolHistory>[number]
const timingLabels = {
  before: 'До сдачи',
  uncertain: 'Порядок неизвестен',
  after: 'После сдачи',
}
const filters = [
  { title: 'Все анализы', matches: () => true },
  { title: 'Есть записи до сдачи', matches: (row: Row) => row.dayCount > 0 },
  { title: 'Порядок неизвестен', matches: (row: Row) => row.uncertain },
  { title: 'Нет записей в периоде', matches: (row: Row) => row.days.every((d) => !d.records.length) },
]

function DiaryDays({ days }: { days: Row['days'] }) {
  return (
    <span className="e2Days" aria-hidden="true">
      {days.map(({ date, before, uncertain, records }) => {
        const description = records.map((r) =>
          [r.entry.time, timingLabels[r.timing]].filter(Boolean).join(' · '),
        )
        return (
          <i
            key={date}
            className="e2Cell"
            data-before={before}
            data-uncertain={uncertain}
            title={[fullDate(date), ...(description.length ? description : ['Нет записи'])].join('\n')}
          />
        )
      })}
    </span>
  )
}

function DiaryDetails({ row }: { row: Row }) {
  const { nav } = useApp()
  const { lab, days } = row
  const records = days.flatMap((d) => d.records)
  return (
    <div className="e2Details">
      <div className="e2Heading">
        <strong>
          Анастрозол · {fullDate(days[0].date)} — {fullDate(lab.date)}
        </strong>
        <div className="actions">
          <button type="button" className="link" onClick={() => nav('labs/62E2~' + lab.id)}>
            <FileText size={16} />К анализу
          </button>
          <button type="button" className="link" onClick={() => nav('calendar/' + lab.date)}>
            <CalendarDays size={16} />
            День сдачи
          </button>
        </div>
      </div>
      {!records.length && <p>В этом периоде нет отметок о приёме анастрозола.</p>}
      {row.uncertain && (
        <p>
          Неясно, когда была принята таблетка относительно сдачи крови. Время одного из событий отсутствует
          или совпадает до минуты. Записи с неизвестным порядком в подсчёт не входят.
        </p>
      )}
      {records.map(({ entry, timing }) => (
        <button
          key={entry.id}
          className="e2Record"
          type="button"
          onClick={() => nav('calendar/' + entry.date)}
        >
          <span>
            {fullDate(entry.date)} · {entry.time || 'без времени'}
          </span>
          <span>{titles[entry.state]}</span>
          <span data-uncertain={timing === 'uncertain'}>{timingLabels[timing]}</span>
        </button>
      ))}
    </div>
  )
}

export function EstradiolPanel() {
  const { db, at, nav } = useApp()
  const [period, setPeriod] = useState<HistoryWindow>(14)
  const [filter, setFilter] = useState(0)
  const [opened, setOpened] = useState<string | null>(null)
  const rows = useMemo(() => estradiolHistory(db, period, at), [db, period, at])
  if (!rows.length)
    return (
      <section className="panel">
        <Empty
          title="Нет результатов по эстрадиолу"
          sub="Здесь появятся результаты анализа 62E2 в пмоль/л и отметки о приёме анастрозола."
        >
          <Button onClick={() => nav('labs')}>К анализам</Button>
        </Empty>
      </section>
    )
  const visible = rows.filter(filters[filter].matches)
  const max = rows.reduce((m, r) => Math.max(m, r.exact ?? 0), 0)
  return (
    <section className="panel e2Panel" aria-label="Эстрадиол и анастрозол">
      <div className="sectionTitle">
        <div>
          <h2>Эстрадиол и анастрозол</h2>
          <small>Выберите строку, чтобы увидеть даты и время приёмов.</small>
        </div>
        <div className="actions e2Tools">
          <Segmented
            label="Период с учётом дня сдачи"
            value={String(period)}
            items={[
              ['7', '7 дней'],
              ['14', '14 дней'],
              ['30', '30 дней'],
            ]}
            onValue={(value) => setPeriod(Number(value) as HistoryWindow)}
          />
          <select
            aria-label="Фильтр по записям анастрозола"
            value={filter}
            onChange={(event) => setFilter(Number(event.target.value))}
          >
            {filters.map(({ title, matches }, i) => (
              <option key={title} value={i}>
                {title} ({rows.filter(matches).length})
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="e2Legend">
        <span>
          <i className="e2Cell" data-before="true" />
          Запись до сдачи
        </span>
        <span>
          <i className="e2Cell" data-uncertain="true" />
          Порядок неизвестен
        </span>
        <span>
          <i className="e2Cell" />
          Нет записи до сдачи
        </span>
      </div>
      <p className="e2Note">
        Каждая ячейка — один день. Справа день сдачи. В этот день учитываем только таблетки с указанным
        временем до забора крови. Без времени одного из событий порядок неизвестен.
      </p>
      {!visible.length ? (
        <Empty title="Таких анализов нет">
          <Button onClick={() => setFilter(0)}>Показать все</Button>
        </Empty>
      ) : (
        <table className="e2Table" aria-label="Результаты эстрадиола и дни с записями анастрозола">
          <thead>
            <tr>
              <th scope="col">Дата сдачи</th>
              <th scope="col">Эстрадиол, пмоль/л</th>
              <th scope="col">
                <span className="e2Axis">
                  <span>−{period - 1} дн.</span>
                  <span>День сдачи</span>
                </span>
              </th>
              <th scope="col">До сдачи</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => {
              const { lab, days, dayCount, exact, uncertain } = row
              const isOpen = opened === lab.id
              return (
                <Fragment key={lab.id}>
                  <tr className="e2Row" data-open={isOpen} onClick={() => setOpened(isOpen ? null : lab.id)}>
                    <th scope="row">
                      <button type="button" aria-expanded={isOpen}>
                        <ChevronDown size={16} />
                        <span>
                          {fullDate(lab.date)}
                          <small>{lab.time || 'без времени'}</small>
                        </span>
                      </button>
                    </th>
                    <td>
                      <span className="e2Result">
                        <strong>
                          {lab.value}
                          <span className="e2Unit"> пмоль/л</span>
                        </strong>
                        {exact !== null && exact >= 0 && max > 0 && (
                          <span className="e2Track" aria-hidden="true">
                            <i style={{ width: String((exact / max) * 100) + '%' }} />
                          </span>
                        )}
                      </span>
                    </td>
                    <td>
                      <DiaryDays days={days} />
                    </td>
                    <td>
                      {dayCount ? dayCount + ' ' + plural(dayCount, ['день', 'дня', 'дней']) : '—'}
                      {uncertain && <small>Порядок неизвестен</small>}
                    </td>
                  </tr>
                  {isOpen && (
                    <tr>
                      <td className="e2Expanded" colSpan={4}>
                        <DiaryDetails row={row} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      )}
      <p className="e2Note">
        Отсутствие записи не исключает приём. Несколько записей за день считаются один раз. Полоса показывает
        точный результат 62E2 относительно максимума в истории. Значения со знаками «&lt;» или «&gt;» показаны
        без полосы.
      </p>
    </section>
  )
}
