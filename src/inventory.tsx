import { useMemo, useState } from 'react'
import {
  ArchiveRestore,
  ArrowUpRight,
  BookOpen,
  Calculator,
  Edit3,
  Info,
  Minus,
  Package,
  PackageOpen,
  Plus,
} from 'lucide-react'
import { kindTitle, packText } from '../shared/model'
import { type Balance, available, balanceText } from '../shared/stock'
import { fullDate } from '../shared/dates'
import { Add, Button, DrugIcon, DrugSelect, Empty, Head, IconButton, Segmented } from './ui'
import { useApp, useConfirm, type ModalState } from './app-model'
import { fmt, styleFor } from './format'
import { Forecast, CalculatorModal } from './inventory-forecast'
import { DrugModal } from './inventory-catalog'
import { PackModal } from './inventory-pack'
import { LotModal, DisposeModal } from './inventory-lots'
import { movementHistory } from './inventory-history'

export { StockCards } from './inventory-summary'
export { Catalog } from './inventory-catalog'

function LotRow({ b }: { b: Balance }) {
  const { open, byId, at } = useApp()
  const d = byId.get(b.pack.drugId)!
  const { pack: p, lot: l } = b
  return (
    <div className="lotRow">
      <div className="lotDetails">
        <span className="packIcon">
          <Package size={18} />
        </span>
        <div>
          <b>
            {p.name || kindTitle[p.kind]} · {packText(p, d)}
          </b>
          <small>
            {fullDate(l.date)}
            {l.expiry ? ' · годен до ' + fullDate(l.expiry) : ''}
            {l.note && ' · ' + l.note}
          </small>
          {!available(b, at) && <small className="red">Исключено из доступного остатка</small>}
        </div>
      </div>
      <div className="lotAmount">
        <b>{balanceText(b)}</b>
        <small>
          {fmt(b.left.toNumber())} {d.unit}
        </small>
      </div>
      <div className="rowActions">
        <IconButton title="Изменить поступление" onClick={() => open({ type: 'stock', lot: l })}>
          <Edit3 size={16} />
        </IconButton>
        <IconButton
          title="Списать из партии"
          disabled={b.left.isZero()}
          onClick={() => open({ type: 'dispose', lot: l })}
        >
          <Minus size={17} />
        </IconButton>
      </div>
    </div>
  )
}

export function Inventory() {
  const { stocks, open, db, sub, nav, byId, save } = useApp()
  const confirm = useConfirm()
  const list = useMemo(
    () => stocks.filter((s) => s.balances.length && (!sub || s.drug.id === sub)),
    [stocks, sub],
  )
  const [view, setView] = useState<'stock' | 'history'>('stock')
  const history = useMemo(
    () => (view === 'history' ? movementHistory(list, db.disposals) : []),
    [view, list, db.disposals],
  )
  return (
    <>
      <Head title="Запасы" sub="Остатки с учётом выполненных приёмов и списаний">
        <Button onClick={() => nav('catalog')}>
          <BookOpen size={17} />
          Справочник
        </Button>
        <Add onClick={() => open(db.drugs.length ? { type: 'stock', drugId: sub } : { type: 'drug' })}>
          Пополнить запас
        </Add>
      </Head>
      <div className="toolbar">
        <Segmented
          label="Запасы или история"
          value={view}
          onValue={setView}
          items={[
            ['stock', 'Остатки'],
            ['history', 'Движение запасов'],
          ]}
        />
        <DrugSelect value={sub} all onValue={(v) => nav(v ? 'stock/' + v : 'stock')} />
      </div>
      {view === 'stock' &&
        list.map((s) => (
          <section className="panel stockPanel" key={s.drug.id} style={styleFor(s.drug)}>
            <div className="sectionTitle">
              <div className="inlineInfo">
                <DrugIcon drug={s.drug} />
                <div>
                  <h2>{s.drug.name}</h2>
                  <small>
                    {s.physical} · {fmt(s.total)} {s.drug.unit}
                  </small>
                </div>
              </div>
              <div className="actions">
                <Button className="compact" onClick={() => open({ type: 'stock', drugId: s.drug.id })}>
                  <Plus size={15} />
                  Пополнить
                </Button>
                <Button
                  className="compact"
                  variant="light"
                  onClick={() => open({ type: 'calc', drugId: s.drug.id })}
                >
                  <Calculator size={16} />
                  На сколько хватит
                </Button>
              </div>
            </div>
            <div className="meter" aria-label="Доля остатка от поступлений">
              <span style={{ width: Math.min(100, s.start ? (s.total / s.start) * 100 : 0) + '%' }} />
            </div>
            <div>
              {s.balances.map((b) => (
                <LotRow b={b} key={b.lot.id} />
              ))}
            </div>
            <Forecast s={s} />
          </section>
        ))}
      {view === 'history' && !!history.length && (
        <section className="panel history">
          {history.map((h) => (
            <div className="lotRow" key={h.id}>
              <div className="lotDetails">
                <DrugIcon drug={h.item} size={36} />
                <div>
                  <b>
                    {h.name} · {h.action}
                  </b>
                  <small>
                    {fullDate(h.date)} · {kindTitle[h.batch.pack.kind]}
                    {h.desc ? ' · ' + h.desc : ''}
                  </small>
                </div>
              </div>
              <b className={h.value.startsWith('+') ? 'positiveText' : ''}>
                {h.value} {h.item.unit}
              </b>
              {h.disposalId ? (
                <IconButton
                  title="Отменить списание"
                  onClick={() =>
                    confirm(
                      'Вернуть количество в запас?',
                      h.name + ' · ' + fullDate(h.date),
                      () => save({ remove: { disposals: [h.disposalId] } }, 'Списание отменено'),
                      'Вернуть',
                    )
                  }
                >
                  <ArchiveRestore size={16} />
                </IconButton>
              ) : (
                <IconButton
                  title="Открыть запись"
                  onClick={() =>
                    h.action === 'Поступление'
                      ? open({ type: 'stock', lot: h.batch.lot })
                      : nav('calendar/' + h.date)
                  }
                >
                  <ArrowUpRight size={17} />
                </IconButton>
              )}
            </div>
          ))}
        </section>
      )}
      {!list.length && (
        <section className="panel">
          <Empty
            title={
              sub ? `${byId.get(sub)?.name ?? 'Препарат'} · запас не внесён` : 'Здесь появятся ваши запасы'
            }
            icon={<PackageOpen />}
          >
            <Add onClick={() => open(db.drugs.length ? { type: 'stock', drugId: sub } : { type: 'drug' })}>
              Добавить
            </Add>
          </Empty>
        </section>
      )}
      <div className="footInfo">
        <Info size={15} />
        <span>
          В прогноз входят плановые записи с сегодняшнего дня. История из таблицы и пропуски не расходуют
          остаток. Ампулы учитываются целиком.
        </span>
      </div>
    </>
  )
}

export function StockModals({
  data,
}: {
  data: Extract<ModalState, { type: 'stock' | 'drug' | 'pack' | 'dispose' | 'calc' }>
}) {
  switch (data.type) {
    case 'stock':
      return <LotModal {...data} />
    case 'drug':
      return <DrugModal {...data} />
    case 'pack':
      return <PackModal {...data} />
    case 'dispose':
      return <DisposeModal {...data} />
    case 'calc':
      return <CalculatorModal {...data} />
  }
}
