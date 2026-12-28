import { useMemo } from 'react'
import { Calculator, PackageOpen, PackagePlus } from 'lucide-react'
import { type Kind, intakeLabel, physicalUnit, plural } from '../shared/model'
import { type StockInfo, contents, scenario } from '../shared/stock'
import { fullDate, shortDate } from '../shared/dates'
import { Button, LinkButton } from './ui'
import { useApp } from './app-model'
import { fmt, styleFor } from './format'
import { Bottle } from './illustration'

const packPlural: Record<Kind, [string, string, string]> = {
  vial: ['бочонок', 'бочонка', 'бочонков'],
  ampoule: ['ампула', 'ампулы', 'ампул'],
  tablet: ['упаковка', 'упаковки', 'упаковок'],
  piece: ['упаковка', 'упаковки', 'упаковок'],
}
function lotSummary(s: StockInfo) {
  const summary = new Map<string, { kind: Kind; size: number; whole: number; partial: number }>()
  for (const b of s.visible.filter((b) => b.left.gt(0))) {
    const { whole, partial } = contents(b)
    const key = b.pack.kind + '|' + b.pack.size
    const v = summary.get(key) ?? { kind: b.pack.kind, size: b.pack.size, whole: 0, partial: 0 }
    v.whole += whole
    v.partial += partial
    summary.set(key, v)
  }
  return [...summary.values()]
    .map(({ whole, partial, kind, size }) =>
      [
        whole ? `${whole} ${plural(whole, packPlural[kind])} по ${fmt(size)} ${physicalUnit[kind]}` : '',
        partial ? `${fmt(partial)} ${physicalUnit[kind]} в открытых` : '',
      ]
        .filter(Boolean)
        .join(' + '),
    )
    .join(' · ')
}
function StockCard({ s }: { s: StockInfo }) {
  const { open, nav, at } = useApp()
  const { drug, latest } = s
  const p =
    s.visible.find((b) => b.left.gt(0) && b.pack.kind !== 'ampoule')?.pack ??
    s.visible.find((b) => b.left.gt(0))?.pack ??
    s.balances[0].pack
  const ampoule = s.visible.find((b) => b.pack.kind === 'ampoule' && b.left.gt(0))?.pack
  const quota = s.pending[0]?.amount ?? latest?.amount
  const source = s.pending[0]?.amount ? s.pending[0] : latest
  const projection = useMemo(() => (quota ? scenario(s.balances, quota, at) : null), [s, quota, at])
  const pct = s.start ? Math.min(1, s.total / s.start) : 0
  const packs = lotSummary(s)
  return (
    <article className="supply" style={styleFor(drug)}>
      <button
        type="button"
        className="supplyDetails"
        title={packs || 'Открыть запас'}
        onClick={() => nav('stock/' + drug.id)}
      >
        <span className="supplyArt">
          <Bottle drug={drug} pack={p} level={pct} ampoule={ampoule} mini />
        </span>
        <span className="supplyInfo">
          <span className="supplyHead">
            <b>{drug.name}</b>
            <span className="heroCount">{s.physical || '0'}</span>
          </span>
          <span className="supplyMeter" aria-hidden="true">
            <i style={{ width: pct * 100 + '%' }} />
          </span>
          {drug.form === 'injection' && packs && <small className="supplyPacks">{packs}</small>}
        </span>
      </button>
      <div className="supplyFoot">
        <span className="supplyDetail">
          {s.forecast.shortage ? (
            <em>Не хватит на {shortDate(s.forecast.shortage)}</em>
          ) : !s.total ? (
            <em>Нет в наличии</em>
          ) : s.forecast.last && !s.forecast.missing ? (
            <span>По плану до {shortDate(s.forecast.last)}</span>
          ) : (
            <span>
              {fmt(s.total)} {drug.unit}
            </span>
          )}
        </span>
        <button
          className="heroEstimate"
          type="button"
          onClick={() => open({ type: 'calc', drugId: drug.id })}
          title={source ? 'Расчёт по записи от ' + fullDate(source.date) : 'Калькулятор запаса'}
        >
          <Calculator size={14} />
          {projection && quota ? (
            <span>
              {projection.limited ? '≥ ' : ''}
              {fmt(projection.count)} {intakeLabel(projection.count)} по {fmt(quota)} {drug.unit}
            </span>
          ) : (
            'Рассчитать запас'
          )}
        </button>
      </div>
    </article>
  )
}
export function StockCards() {
  const { stocks, nav, open, db } = useApp()
  const tracked = stocks
    .filter((s) => s.balances.length && !s.drug.archived)
    .sort(
      (a, b) =>
        (a.forecast.shortage || '9999').localeCompare(b.forecast.shortage || '9999') ||
        Number(!b.total && !!b.pending.length) - Number(!a.total && !!a.pending.length) ||
        Number(!!b.total) - Number(!!a.total),
    )
  const active = db.drugs.some((d) => !d.archived)
  return (
    <section className="overviewBox supplyBox">
      <div className="boxHead">
        <h2>Запасы</h2>
        {!!tracked.length && (
          <LinkButton onClick={() => nav('stock')}>
            Все запасы{tracked.length > 3 ? ' · ' + tracked.length : ''}
          </LinkButton>
        )}
      </div>
      {tracked.length ? (
        <>
          {tracked.slice(0, 3).map((s) => (
            <StockCard s={s} key={s.drug.id} />
          ))}
          <button type="button" className="refill" onClick={() => open({ type: 'stock' })}>
            <PackagePlus size={17} />
            Пополнить запас
          </button>
        </>
      ) : (
        <div className="miniEmpty">
          <PackageOpen size={25} />
          <p>Укажите упаковки и остатки, чтобы видеть, на сколько приёмов хватит запаса.</p>
          <Button onClick={() => open({ type: active ? 'stock' : 'drug' })}>
            <PackagePlus size={17} />
            {active ? 'Пополнить запас' : 'Добавить препарат'}
          </Button>
        </div>
      )}
    </section>
  )
}
