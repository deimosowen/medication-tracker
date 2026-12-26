import { useId, useState } from 'react'
import { type Lab } from '../shared/model'
import { bounds, exactValue, outside } from '../shared/labs'
import { dayMs, fullDate, shortDate } from '../shared/dates'
import { fmt } from './core'

export function Spark({ rows, color = '#3269ea' }: { rows: Lab[]; color?: string }) {
  const id = useId().replaceAll(':', '')
  const nums = rows
    .map((l) => exactValue(l.value))
    .filter((n): n is number => n != null)
    .slice(-10)
  if (nums.length < 2) return <span className="noSpark">—</span>
  const min = Math.min(...nums),
    max = Math.max(...nums)
  const y = (n: number) => (max === min ? 17 : 28 - (22 * (n - min)) / (max - min))
  const x = (i: number) => 3 + (90 * i) / (nums.length - 1)
  const lines = nums.map((n, i) => (i ? 'L' : 'M') + x(i) + ' ' + y(n)).join(' ')
  const last = nums.at(-1)
  return (
    <svg viewBox="0 0 98 36" className="spark" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={id} x1={0} x2={0} y1={0} y2={1}>
          <stop stopColor={color} stopOpacity=".17" />
          <stop offset="1" stopColor={color} stopOpacity=".01" />
        </linearGradient>
      </defs>
      <path d={lines + ' L93 35 H3Z'} fill={'url(#' + id + ')'} />
      <path d={lines} stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      {last != null && <circle cx={93} cy={y(last)} r="3" fill={color} />}
    </svg>
  )
}

type Point = { date: string; value: number; label: string; out?: boolean; id: string }
export function LineChart({
  points,
  range,
  unit,
  onPick,
  selected,
}: {
  points: Point[]
  range?: { low: number | null; high: number | null }
  unit: string
  onPick?: (id: string) => void
  selected?: string
}) {
  const [hover, setHover] = useState<number | null>(null)
  const id = useId().replaceAll(':', '')
  if (!points.length) return <div className="empty smallEmpty">Числовых значений за период нет</div>
  const minT = dayMs(points[0].date),
    maxT = dayMs(points.at(-1)!.date)
  const yValues = points
    .map((p) => p.value)
    .concat([range?.low, range?.high].filter((n): n is number => n != null))
  const min = Math.min(...yValues),
    max = Math.max(...yValues)
  const pad = (max - min || Math.abs(max) || 1) * 0.14
  const bottom = min >= 0 ? Math.max(0, min - pad) : min - pad,
    top = max + pad
  const span = maxT - minT
  const W = 800,
    H = 224,
    L = 70,
    R = 26,
    T = 15,
    B = 32
  const x = (p: Point) => L + (span ? (dayMs(p.date) - minT) / span : 0.5) * (W - L - R)
  const y = (n: number) => T + ((top - n) / (top - bottom)) * (H - T - B)
  const path = points.map((p, i) => (i ? 'L' : 'M') + x(p) + ' ' + y(p.value)).join(' ')
  const idx = hover != null && points[hover] ? hover : points.findIndex((p) => p.id === selected)
  const active = points[idx]
  const labels = [...new Set(points.map((p) => p.date))]
  const ticks = span
    ? Array.from(
        { length: Math.min(5, labels.length) },
        (_, i) => minT + (span * i) / (Math.min(5, labels.length) - 1),
      )
    : [minT]
  const valueLabel = (v: number) => fmt(Number(v.toPrecision(4)))
  const hasBand = range && (range.low != null || range.high != null)
  const move = (clientX: number, el: SVGSVGElement) => {
    const rect = el.getBoundingClientRect(),
      nx = ((clientX - rect.left) * W) / rect.width
    const ix = points.reduce(
      (best, p, i) => (Math.abs(nx - x(p)) < Math.abs(nx - x(points[best])) ? i : best),
      0,
    )
    setHover(ix)
    return ix
  }
  return (
    <div className="lineChart">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        onPointerMove={(e) => move(e.clientX, e.currentTarget)}
        onPointerLeave={() => setHover(null)}
        onClick={(e) => onPick?.(points[move(e.clientX, e.currentTarget)].id)}
        role="img"
        aria-label="Динамика показателя по датам. Числа приведены в истории ниже."
      >
        <defs>
          <linearGradient x1={0} x2={0} y1={0} y2={1} id={id}>
            <stop stopColor="#4479f2" stopOpacity=".15" />
            <stop offset="1" stopColor="#4479f2" stopOpacity=".015" />
          </linearGradient>
        </defs>
        {hasBand && (
          <rect
            x={L}
            width={W - L - R}
            y={y(range.high ?? top)}
            height={Math.max(0, y(range.low ?? bottom) - y(range.high ?? top))}
            fill="#e2f6ef"
          />
        )}
        {[0, 1, 2, 3, 4].map((i) => {
          const n = bottom + ((top - bottom) * i) / 4
          return (
            <g key={i}>
              <line x1={L} x2={W - R} y1={y(n)} y2={y(n)} stroke="#dce4ef" strokeDasharray={i ? '4 5' : ''} />
              <text x={L - 10} y={y(n) + 4} textAnchor="end">
                {valueLabel(n)}
              </text>
            </g>
          )
        })}
        {ticks.map((t) => {
          const date = new Date(t).toISOString().slice(0, 10)
          const label = span > 34560000000 ? date.slice(0, 7).split('-').reverse().join('.') : shortDate(date)
          return (
            <text
              key={t}
              x={L + (span ? (t - minT) / span : 0.5) * (W - L - R)}
              y={H - 5}
              textAnchor={span && t === maxT ? 'end' : 'middle'}
            >
              {label}
            </text>
          )
        })}
        <path
          d={path + ` L${x(points.at(-1)!)} ${H - B} L${x(points[0])} ${H - B}Z`}
          fill={'url(#' + id + ')'}
        />
        <path
          d={path}
          fill="none"
          stroke="#396fe9"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {active && (
          <line x1={x(active)} x2={x(active)} y1={T} y2={H - B} stroke="#6882a5" strokeDasharray="4 4" />
        )}
        {points.map((p, i) => (
          <circle
            key={p.id}
            cx={x(p)}
            cy={y(p.value)}
            r={idx === i ? 6 : points.length > 60 ? 2.7 : 4.7}
            strokeWidth="2"
            stroke="#fff"
            fill={p.out ? '#db603e' : '#3368ed'}
          />
        ))}
      </svg>
      {active && hover !== null && (
        <div
          className="chartTip"
          style={{
            left: `clamp(74px, ${(x(active) / W) * 100}%, 100% - 74px)`,
            top: `${(y(active.value) / H) * 100}%`,
          }}
        >
          {fullDate(active.date)}
          <b>
            {active.label} {unit}
          </b>
        </div>
      )}
    </div>
  )
}
export function LabChart({
  rows,
  selected,
  onPick,
}: {
  rows: Lab[]
  selected?: string
  onPick: (id: string) => void
}) {
  const points = rows.flatMap((l) => {
    const v = exactValue(l.value)
    return v == null ? [] : [{ id: l.id, date: l.date, value: v, label: l.value, out: outside(l) }]
  })
  if (!rows.length) return <div className="empty smallEmpty">За этот период данных нет</div>
  const last = rows.at(-1)!
  const range = bounds(last)
  return (
    <>
      <LineChart points={points} range={range} unit={last.unit} onPick={onPick} selected={selected} />
      <div className="legend chartLegend">
        <span>
          <i className="blue" />
          Результат
        </span>
        <span>
          <i className="orange" />
          Вне референса
        </span>
        {(range.low != null || range.high != null) && (
          <span>
            <i className="rangeKey" />
            Референс на {fullDate(last.date)}
          </span>
        )}
      </div>
      {rows.length > points.length && (
        <small>Текстовые результаты и значения со знаками сравнения показаны только в истории.</small>
      )}
    </>
  )
}
