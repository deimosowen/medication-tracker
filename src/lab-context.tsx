import { useState } from 'react'
import { ArrowUpRight, ChevronRight, Info } from 'lucide-react'
import { type Lab, plural, titles } from '../shared/model'
import { fullDate, plusDays, shortDate } from '../shared/dates'
import { nearbyByDrug } from '../shared/labs'
import { Dot, Segmented, fmt, useApp } from './core'

export function ContextPanel({ selected }: { selected: Pick<Lab, 'date' | 'time'> }) {
  const { db, nav, byId } = useApp()
  const [window, setWindow] = useState('7')
  const [filter, setFilter] = useState('')
  const days = Number(window)
  const grouped = nearbyByDrug(db.entries, selected, days)
  const rows = [...grouped].filter(([id]) => !filter || id === filter)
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
          {rows.map(([id, { list, count, skipped, amount, missing }]) => {
            const d = byId.get(id)!
            return (
              <details key={id}>
                <summary>
                  <span className="inlineInfo">
                    <Dot drug={d} />
                    <b>{d.name}</b>
                  </span>
                  <span>
                    {count} {plural(count, ['запись', 'записи', 'записей'])}
                    {skipped > 0 ? ' · пропущено ' + skipped : ''}
                  </span>
                  <span>
                    {amount > 0 ? fmt(amount) + ' ' + d.unit : '—'}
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
