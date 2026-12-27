import { useMemo, useState } from 'react'
import { ChevronRight, Copy, History, Plus } from 'lucide-react'
import { type Entry, newEntry, physicalUnit, intakeLabel, uid } from '../shared/model'
import { compareDates, fullDate, shortDate, localDate } from '../shared/dates'
import { consume, type StockInfo } from '../shared/stock'
import { entryBalances, physicalDose, recentAmounts } from '../shared/entry-tools'
import { Button, Dot, DrugIcon, Form, Hint, Modal, Segmented, fmt, styleFor, useApp } from './core'

export function doseLabel(stock: StockInfo, entry: Entry) {
  if (entry.amount == null) return 'Без количества'
  const other = physicalDose(stock, entry)
  return [fmt(entry.amount) + ' ' + stock.drug.unit, other].filter(Boolean).join(' · ')
}

// Карточка копирует только количество. Для новой даты объём всегда сверяется с доступными упаковками.
export function QuickPicks({ date, all = false }: { date: string; all?: boolean }) {
  const { db, at, open, stocks } = useApp()
  const [expanded, setExpanded] = useState(false)
  const { choices, bundle } = useMemo(() => {
    const todayRows = db.entries.filter((e) => e.date === date)
    const active = stocks.filter((s) => !s.drug.archived && (all || !todayRows.length || s.total > 0))
    const picks = active
      .flatMap((s) => {
        if (todayRows.some((e) => e.drugId === s.drug.id)) return []
        const prev = recentAmounts(db.entries, s.drug.id, date, at)[0]
        if (!prev) return []
        const sample = { ...newEntry(s.drug.id, date), amount: prev.amount }
        return [{ s, prev, label: doseLabel(s, sample) }]
      })
      .sort((a, b) => b.prev.date.localeCompare(a.prev.date) || Number(!!b.s.total) - Number(!!a.s.total))
    const recent = db.entries
      .filter((e) => e.date < date && e.date <= at && (e.state === 'done' || e.state === 'recorded'))
      .sort(compareDates)
    const last = recent.filter((e) => e.date === recent.at(-1)?.date)
    const bundle =
      last.length >= 2 &&
      last.length <= 6 &&
      new Set(last.map((e) => e.drugId)).size === last.length &&
      last.every((e) => picks.some((p) => p.prev.id === e.id))
        ? last
        : []
    return { choices: picks, bundle }
  }, [db, stocks, date, at, all])
  if (!choices.length) return null
  return (
    <section className="quickPicks">
      <div className="quickTitle">
        <h3>
          <History size={16} />
          Из истории
        </h3>
        {bundle.length > 1 && (
          <button
            type="button"
            className="link"
            onClick={() => open({ type: 'entry', date, copyIds: bundle.map((e) => e.id) })}
          >
            <Copy size={14} />
            Повторить {bundle.length} {intakeLabel(bundle.length)}
          </button>
        )}
      </div>
      <div className="quickGrid">
        {choices.slice(0, expanded ? undefined : 2).map(({ s, prev, label }) => (
          <button
            type="button"
            className="quickDrug"
            style={styleFor(s.drug)}
            key={prev.id}
            title={'Взять количество из записи за ' + fullDate(prev.date)}
            onClick={() => open({ type: 'entry', date, drugId: s.drug.id, presetId: prev.id })}
          >
            <span className="quickDrugTop">
              <DrugIcon drug={s.drug} size={32} />
              <b>{s.drug.name}</b>
              <Plus size={16} />
            </span>
            <span className="quickValue">{label}</span>
            <small>
              Как {shortDate(prev.date)}
              {prev.date.slice(0, 4) !== date.slice(0, 4) ? ' ' + prev.date.slice(0, 4) : ''}
            </small>
          </button>
        ))}
      </div>
      {all && choices.length > 2 && (
        <button
          className="link allRecent"
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? 'Свернуть' : 'Показать ещё · ' + (choices.length - 2)}
        </button>
      )}
    </section>
  )
}

export function CopyReview({ date, ids }: { date: string; ids: string[] }) {
  const { db, at, stocks, open, save, setDay } = useApp()
  const [state, setState] = useState<'planned' | 'done'>('planned')
  const rows = useMemo(
    () =>
      ids.map((id) => {
        const prev = db.entries.find((e) => e.id === id)!
        const s = stocks.find((s) => s.drug.id === prev.drugId)!
        const debit = state === 'done' && date >= db.asOf && s.balances.length > 0
        const row: Entry = { ...newEntry(prev.drugId, date), amount: prev.amount, debit, state }
        const available = entryBalances(db, prev.drugId, date, '', at)
        const used = debit ? consume(available, row) : null
        const detail = used
          ?.map((u) => {
            const pack = available.find((b) => b.lot.id === u.lotId)!.pack
            return (
              fmt(u.physical) +
              ' ' +
              physicalUnit[pack.kind] +
              (u.waste ? ' (целиком с остатком ' + fmt(u.waste) + ' ' + s.drug.unit + ')' : '')
            )
          })
          .join(', ')
        return { row, s, prev, detail }
      }),
    [ids, db, stocks, date, state, at],
  )
  const [selected, select] = useState(ids)
  const ready = rows.filter((r) => selected.includes(r.prev.id))
  const blocked = ready.some((r) => r.row.debit && !r.detail)
  const charged = ready.some((r) => r.row.debit)
  const submit = async () => {
    if (!ready.length || blocked) throw Error('Проверьте выбранные записи')
    if (ready.some(({ row }) => db.entries.some((e) => e.date === date && e.drugId === row.drugId)))
      throw Error('На эту дату уже есть запись')
    const put = ready.map((x) => ({ ...x.row, id: uid() }))
    await save({ put: { entries: put } }, 'Сохранено · ' + put.length + ' ' + intakeLabel(put.length), {
      remove: { entries: put.map((r) => r.id) },
    })
    setDay(date)
  }
  return (
    <Modal
      title={'Повторить ' + ids.length + ' ' + intakeLabel(ids.length)}
      sub={fullDate(rows[0].prev.date) + ' → ' + localDate(date)}
    >
      <Form
        onSave={submit}
        disabled={!ready.length || blocked}
        submit={
          state === 'planned' ? 'Добавить в план' : charged ? 'Сохранить и списать' : 'Сохранить без списания'
        }
        onCancel={() => open({ type: 'entry', date, pickDay: true })}
        cancel="Назад"
      >
        {date <= at && (
          <Segmented
            value={state}
            items={[
              ['planned', 'План'],
              ['done', 'Выполнено'],
            ]}
            onValue={setState}
            label="Статус записей"
          />
        )}
        <div className="copyRows">
          {rows.map(({ row, s, prev, detail }) => (
            <label key={prev.id} className="copyRow">
              <input
                type="checkbox"
                checked={selected.includes(prev.id)}
                onChange={(e) =>
                  select(e.target.checked ? [...selected, prev.id] : selected.filter((id) => id !== prev.id))
                }
              />
              <Dot drug={s.drug} />
              <span>
                <b>{s.drug.name}</b>
                <span>{doseLabel(s, { ...row, state: 'planned' })}</span>
                {state === 'done' && selected.includes(prev.id) && (
                  <small className={row.debit && !detail ? 'red' : ''}>
                    {row.debit ? (detail ? 'Спишется ' + detail : 'Недостаточно запаса') : 'Без списания'}
                  </small>
                )}
              </span>
            </label>
          ))}
        </div>
        {blocked ? (
          <Hint tone="warn">Не хватает запаса. Снимите отметку с этой строки или добавьте её отдельно.</Hint>
        ) : (
          <small>
            Копируются только выбранные препараты и количества.{' '}
            {state === 'planned' ? 'Запас не изменится.' : 'Партии выбираются автоматически.'}
          </small>
        )}
      </Form>
    </Modal>
  )
}

export function EditorBack({ date }: { date: string }) {
  const { open } = useApp()
  return (
    <Button
      className="compact entryBack"
      variant="plain"
      onClick={() => open({ type: 'entry', date, pickDay: true })}
    >
      <ChevronRight size={14} />
      Ко дню
    </Button>
  )
}
