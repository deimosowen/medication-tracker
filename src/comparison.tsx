import { useState } from 'react'
import { ArrowRight, ArrowUpRight, CalendarDays, ChevronRight, Info } from 'lucide-react'
import { type Lab, normalize, plural } from '../shared/model'
import { exactValue, groupLabs, indicatorKey, nearbyEntries, outside, unitKey } from '../shared/labs'
import { compareDates, fullDate, localDate } from '../shared/dates'
import { Button, Dot, Empty, Field, Segmented, cx, fmt, useApp } from './core'

function comparePoint(a?: Lab, b?: Lab) {
  if (!a || !b) return null
  if (!a.unit || unitKey(a.unit) !== unitKey(b.unit)) return null
  const n = exactValue(a.value),
    m = exactValue(b.value)
  if (n == null || m == null) return null
  return +(m - n).toFixed(8)
}
function Value({ lab }: { lab?: Lab }) {
  if (!lab) return <span className="muted">—</span>
  return (
    <span className={cx('labValue', outside(lab) && 'warnValue')}>
      <b>{lab.value.replace(/(\d)\.(\d)/g, '$1,$2')}</b>
      <small>{lab.unit}</small>
    </span>
  )
}
export function Comparison({ query, only }: { query: string; only: boolean }) {
  const { db, byId, nav } = useApp()
  const dates = [...new Set(db.labs.map((l) => l.date))].sort().reverse()
  const [left, setLeft] = useState(dates[1] ?? ''),
    [right, setRight] = useState(dates[0] ?? '')
  const [duration, setDuration] = useState('7')
  const [mode, setMode] = useState('common')
  if (dates.length < 2) return <Empty title="Для сравнения нужны результаты хотя бы за две даты" />
  const results = [left, right].map((d) => db.labs.filter((l) => l.date === d).sort(compareDates))
  const latest = results.map((ls) => new Map(ls.map((l) => [indicatorKey(l), l])))
  const union = groupLabs(results.flat()).map((g) => ({
    g,
    a: latest[0].get(g.key),
    b: latest[1].get(g.key),
  }))
  const common = union.filter((x) => x.a && x.b)
  const filtered = (mode === 'common' ? common : union).filter(
    ({ a, b, g }) =>
      normalize(g.last.name + ' ' + g.last.code).includes(normalize(query)) &&
      (!only || !!((a && outside(a)) || (b && outside(b)))),
  )
  const context = results.map((ls, i) =>
    nearbyEntries(db.entries, ls[0] ?? { date: i ? right : left, time: '' }, +duration),
  )
  const drugs = new Set(context.flat().map((e) => e.drugId))
  return (
    <div className="compareDates">
      <div className="pickDates">
        {[left, right].map((date, i) => (
          <Field key={i} label={i ? 'Вторая дата' : 'Первая дата'}>
            <select value={date} onChange={(e) => (i ? setRight(e.target.value) : setLeft(e.target.value))}>
              {dates.map((d) => (
                <option key={d} value={d} disabled={i ? d <= left : d >= right}>
                  {localDate(d)}
                </option>
              ))}
            </select>
          </Field>
        ))}
        <ArrowRight size={17} />
      </div>
      <div className="sectionTitle">
        <h3>Общих показателей · {common.length}</h3>
        <Segmented
          label="Показатели для сравнения"
          value={mode}
          onValue={setMode}
          items={[
            ['common', 'Общие'],
            ['all', 'Все'],
          ]}
        />
      </div>
      <div className="compareRow compareHeader">
        <span>Показатель</span>
        <span>{fullDate(left)}</span>
        <span>{fullDate(right)}</span>
        <span>Изменение</span>
        <span />
      </div>
      {filtered.map(({ g, a, b }) => {
        const delta = comparePoint(a, b)
        return (
          <button
            type="button"
            className="compareRow"
            key={g.key}
            onClick={() => nav('labs/' + encodeURIComponent(g.key) + '~' + (b ?? a)!.id)}
          >
            <span>
              <b>{g.last.name}</b>
            </span>
            <Value lab={a} />
            <Value lab={b} />
            <span className="delta">{delta == null ? '—' : (delta > 0 ? '+' : '') + fmt(delta)}</span>
            <ChevronRight size={16} />
          </button>
        )
      })}
      {!filtered.length && (
        <Empty title="Нет показателей для сравнения" sub="Выберите «Все» или измените фильтры." />
      )}
      <p className="footInfo">
        <Info size={15} />
        Разница считается для двух точных чисел в одинаковых единицах. При нескольких измерениях за день
        показано последнее. Оранжевый цвет отмечает выход за референс соответствующего бланка.
      </p>
      <div className="sectionTitle timelineTitle">
        <h3>Приёмы перед каждым анализом</h3>
        <Segmented
          label="Период для сравнения"
          value={duration}
          onValue={setDuration}
          items={[
            ['7', '7 дн.'],
            ['14', '14 дн.'],
            ['30', '30 дн.'],
          ]}
        />
      </div>
      <div className="compareRow compareHeader medicationRow">
        <span>Препарат</span>
        <span>{fullDate(left)}</span>
        <span>{fullDate(right)}</span>
      </div>
      {[...drugs].map((id) => {
        const d = byId.get(id)!
        return (
          <div key={id} className="compareRow medicationRow">
            <span className="inlineInfo">
              <Dot drug={d} />
              <b>{d.name}</b>
            </span>
            {context.map((rows, i) => {
              const list = rows.filter((e) => e.drugId === id)
              const fact = list.filter((e) => e.state !== 'skipped'),
                skipped = list.length - fact.length
              const amount = fact.reduce((sum, e) => sum + (e.amount ?? 0), 0)
              const unknown = fact.filter((e) => !e.amount).length
              return (
                <span key={i}>
                  {list.length ? (
                    <>
                      <b>{amount ? fmt(amount) + ' ' + d.unit : '—'}</b>
                      <small>
                        {fact.length} {plural(fact.length, ['запись', 'записи', 'записей'])}
                        {unknown ? ' · без количества ' + unknown : ''}
                        {skipped ? ' · пропущено ' + skipped : ''}
                      </small>
                    </>
                  ) : (
                    '—'
                  )}
                </span>
              )
            })}
          </div>
        )
      })}
      {!drugs.size && <p className="muted">В выбранных периодах нет записей о приёмах.</p>}
      <div className="compareRow medicationRow actionsRow">
        <span />
        <Button className="compact" onClick={() => nav('calendar/' + left)}>
          <CalendarDays size={15} />
          {fullDate(left)}
          <ArrowUpRight size={14} />
        </Button>
        <Button className="compact" onClick={() => nav('calendar/' + right)}>
          <CalendarDays size={15} />
          {fullDate(right)}
          <ArrowUpRight size={14} />
        </Button>
      </div>
      <p className="footInfo">
        <Info size={15} />
        Верхняя граница периода — время первого анализа за день. Учтены выполненные и импортированные записи,
        включая записи в день сдачи без времени. Пропуски не входят в сумму. Сопоставление по датам не
        определяет причины изменений.
      </p>
    </div>
  )
}
