import { useMemo, useState } from 'react'
import { Plus } from 'lucide-react'
import { type Lot, kindTitle, packText, physicalUnit, uid } from '../shared/model'
import { balanceText, contents, original, physicalLeft } from '../shared/stock'
import { fullDate, validDay } from '../shared/dates'
import { DateField, DrugIcon, DrugSelect, Field, Form, Modal, NoteField, Num, Remove } from './ui'
import { useApp, useConfirm } from './app-model'
import { fmt, inputNum, nonnegative, positive } from './format'
import { type PackDraft, emptyPack, packFrom, PackFields, rejectEqual } from './inventory-pack'

export function LotModal({ drugId, lot }: { drugId?: string; lot?: Lot }) {
  const { db, byId, save, at, open, stocks } = useApp()
  const confirm = useConfirm()
  const old = db.packs.find((p) => p.id === lot?.packId)
  const initial = old?.drugId || drugId || ''
  const [id, setId] = useState(initial)
  const [packId, setPackId] = useState(
    old?.id ?? db.packs.find((p) => p.drugId === initial && !p.archived)?.id ?? 'new',
  )
  const [draft, setDraft] = useState<PackDraft | null>(() =>
    initial && byId.has(initial) ? emptyPack(byId.get(initial)!) : null,
  )
  const [count, setCount] = useState(String(lot?.count ?? 1)),
    [partial, setPartial] = useState(inputNum(lot?.open || null))
  const [date, setDate] = useState(lot?.date ?? at),
    [expiry, setExpiry] = useState(lot?.expiry ?? ''),
    [note, setNote] = useState(lot?.note ?? '')
  const d = byId.get(id)
  const packs = db.packs.filter((p) => p.drugId === id && (!p.archived || p.id === old?.id))
  const selected = packs.find((p) => p.id === packId)
  const kind = selected?.kind ?? draft?.kind ?? 'vial'
  const unit = physicalUnit[kind]
  const openValue = kind === 'ampoule' ? '0' : partial || '0'
  const summary = useMemo(() => {
    if (!d) return null
    try {
      const p = selected ?? packFrom(d, draft!)
      const n = nonnegative(count),
        x = nonnegative(openValue)
      if (!Number.isInteger(n) || x >= p.size) return null
      return { net: original({ count: n, open: x } as Lot, p).toNumber(), size: p.size * n + x }
    } catch {
      return null
    }
  }, [count, openValue, selected, d, draft])
  const isUsed =
    !!lot &&
    stocks.some(
      (s) => s.debits.some((e) => e.lotId === lot.id) || s.pending.some((e) => e.batchId === lot.id),
    )
  const submit = () => {
    if (!d || !draft) throw Error('Выберите препарат')
    if (!date || !validDay(date)) throw Error('Укажите дату поступления')
    const p = selected ?? packFrom(d, draft)
    if (!selected) rejectEqual(db, p)
    const n = nonnegative(count)
    if (!Number.isInteger(n)) throw Error('Количество целых упаковок должно быть целым числом')
    const next = {
      id: lot?.id ?? uid(),
      date,
      packId: p.id,
      count: n,
      open: nonnegative(openValue),
      note,
      expiry: expiry || null,
    }
    return save(
      { put: { packs: selected ? [] : [p], lots: [next] } },
      lot ? 'Поступление изменено' : 'Запас пополнен',
    )
  }
  const remove =
    lot && !isUsed ? (
      <Remove
        onRemove={() =>
          confirm('Удалить поступление?', d?.name + ' · ' + fullDate(lot.date), () =>
            save({ remove: { lots: [lot.id] } }, 'Поступление удалено'),
          )
        }
      />
    ) : null
  return (
    <Modal
      title={lot ? 'Изменить поступление' : 'Пополнить запас'}
      sub={
        lot
          ? 'Укажите исходное количество. Списания будут вычтены заново.'
          : 'Количество вводится на дату поступления.'
      }
    >
      <Form onSave={submit} submit={lot ? 'Сохранить' : 'Пополнить'} side={remove}>
        {lot && d ? (
          <div className="inlineInfo">
            <DrugIcon drug={d} />
            <b>{d.name}</b>
          </div>
        ) : (
          <div className="field">
            <div className="spaceBetween">
              <span>Препарат</span>
              <button type="button" className="link" onClick={() => open({ type: 'drug' })}>
                <Plus size={14} />
                Новый препарат
              </button>
            </div>
            <DrugSelect
              value={id}
              onValue={(value) => {
                setId(value)
                setPackId(db.packs.find((p) => p.drugId === value && !p.archived)?.id ?? 'new')
                setDraft(emptyPack(byId.get(value)!))
                setPartial('')
              }}
            />
          </div>
        )}
        {d && draft && (
          <>
            {packs.length > 0 && (
              <Field label="Упаковка">
                <select
                  disabled={isUsed}
                  value={packId}
                  onChange={(e) => {
                    setPackId(e.target.value)
                    setPartial('')
                  }}
                >
                  {packs.map((p) => (
                    <option value={p.id} key={p.id}>
                      {p.name || kindTitle[p.kind]} · {packText(p, d)}
                    </option>
                  ))}
                  <option value="new">+ Новый вариант упаковки</option>
                </select>
              </Field>
            )}
            {!selected && (
              <div className="newPack">
                <h3>Добавить в справочник</h3>
                <PackFields d={d} draft={draft} change={setDraft} />
              </div>
            )}
            <div className="formGrid">
              <Field
                label={
                  kind === 'ampoule' ? 'Целых ампул' : kind === 'vial' ? 'Целых бочонков' : 'Целых упаковок'
                }
                wide={kind === 'ampoule'}
              >
                <input
                  type="number"
                  min={0}
                  step={1}
                  required
                  value={count}
                  onChange={(e) => setCount(e.target.value)}
                />
              </Field>
              {kind !== 'ampoule' && (
                <Field label="Остаток открытой">
                  <Num value={partial} onValue={setPartial} placeholder="0" suffix={unit} />
                </Field>
              )}
              <DateField label="Дата поступления" max={at} value={date} onValue={setDate} />
              <DateField
                label="Годен до, если известно"
                required={false}
                min={date}
                value={expiry}
                onValue={setExpiry}
              />
              <NoteField value={note} onValue={setNote} label="Партия или заметка" />
            </div>
            {summary && (
              <div className="summaryLine" aria-live="polite">
                <span>Всего в партии</span>
                <b>
                  {fmt(summary.size)} {unit} · {fmt(summary.net)} {d.unit}
                </b>
              </div>
            )}
            {isUsed && (
              <small>
                В партии есть движения. Для уменьшения текущего остатка используйте «Списать из партии».
              </small>
            )}
          </>
        )}
      </Form>
    </Modal>
  )
}

export function DisposeModal({ lot }: { lot: Lot }) {
  const { stocks, save, at } = useApp()
  const b = stocks.flatMap((s) => s.balances).find((b) => b.lot.id === lot.id)!
  const [qty, setQty] = useState(''),
    [note, setNote] = useState('')
  const [date, setDate] = useState(at)
  const amp = b.pack.kind === 'ampoule'
  const all = amp ? contents(b).whole : physicalLeft(b)
  const submit = () => {
    const n = positive(qty)
    if (amp && !Number.isInteger(n)) throw Error('Укажите целое число ампул')
    return save(
      { put: { disposals: [{ id: uid(), date, lotId: lot.id, quantity: amp ? n * b.pack.size : n, note }] } },
      'Остаток пересчитан',
    )
  }
  return (
    <Modal title="Списать из партии" sub={`Доступно · ${balanceText(b)}`} size="small">
      <Form onSave={submit} submit="Списать">
        <Field label={amp ? 'Число ампул' : 'Количество'}>
          <Num required value={qty} onValue={setQty} suffix={amp ? 'шт.' : physicalUnit[b.pack.kind]} />
        </Field>
        <button type="button" className="link" onClick={() => setQty(inputNum(+all.toFixed(6)))}>
          Весь остаток
        </button>
        <DateField value={date} onValue={setDate} min={lot.date} max={at} />
        <NoteField label="Причина списания" value={note} onValue={setNote} />
        <small>Для потерь и корректировок. Фактический приём отмечайте в календаре.</small>
      </Form>
    </Modal>
  )
}
