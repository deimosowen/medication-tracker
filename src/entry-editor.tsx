import { useMemo, useState } from 'react'
import { ChevronDown, Clock3, History, NotebookPen, Plus } from 'lucide-react'
import { type Entry, newEntry, physicalUnit, titles, uid } from '../shared/model'
import {
  type Repeat,
  compareDates,
  datesFor,
  fullDate,
  journalMoment,
  plusDays,
  shortDate,
  validDay,
  weekDay,
} from '../shared/dates'
import { balanceText, consume } from '../shared/stock'
import { entryBalances, recentAmounts } from '../shared/entry-tools'
import { followingPlans, buildEntryChange } from '../shared/entry-change'
import { EditorBack } from './quick'
import { useEntryQuantity, QuantityFields } from './entry-quantity'
import {
  DrugIcon,
  Button,
  Hint,
  Modal,
  Form,
  Field,
  DateField,
  CheckField,
  Segmented,
  NoteField,
  Remove,
  DrugSelect,
} from './ui'
import { useApp, useConfirm, type ModalState } from './app-model'
import { fmt, message, weekdays } from './format'

export function EntryForm({ data }: { data: Extract<ModalState, { type: 'entry' }> }) {
  const { db, at, byId, open, save, stocks, setDay } = useApp()
  const confirm = useConfirm()
  const row = data.entry
  const [drugId, setDrug] = useState(row?.drugId || data.drugId || '')
  const [date, setDate] = useState(row?.date ?? data.date ?? at)
  const [time, setTime] = useState(row?.time ?? '')
  const preset = data.presetId
    ? db.entries.find(
        (e) =>
          e.id === data.presetId &&
          e.drugId === drugId &&
          e.date <= date &&
          e.date <= at &&
          (e.state === 'done' || e.state === 'recorded'),
      )
    : undefined
  const [site, setSite] = useState(row?.site ?? '')
  const [note, setNote] = useState(row?.note ?? '')
  const [state, setState] = useState<Entry['state']>(
    data.action === 'done' ? 'done' : (row?.state ?? 'planned'),
  )
  const [kind, setKind] = useState<Repeat['type']>(data.repeat ? 'every' : 'once')
  const [until, setUntil] = useState(plusDays(date, 27)),
    [interval, setInterval] = useState('1'),
    [days, setDays] = useState([weekDay(date)])
  const [batch, setBatch] = useState(row?.batchId ?? '')
  const [debit, setDebit] = useState(
    row?.state === 'done' ? row.debit : !(row?.sourceKey && row.originalDate === db.asOf),
  )
  const [rest, setRest] = useState(false)
  const drug = byId.get(drugId)
  const otherSeries = followingPlans(db.entries, row)
  const repeats = !row && state === 'planned' && kind !== 'once'
  const repeatResult = useMemo(() => {
    try {
      return {
        dates: datesFor({
          type: repeats ? kind : 'once',
          from: date,
          until,
          interval: Number(interval),
          weekdays: days,
        }),
        error: '',
      }
    } catch (e) {
      return { dates: [], error: message(e) }
    }
  }, [date, until, days, interval, kind, repeats])
  const existing = useMemo(
    () =>
      new Set(
        db.entries
          .filter((e) => e.drugId === drugId && e.time === time && e.state !== 'skipped' && e.id !== row?.id)
          .map((e) => e.date),
      ),
    [db, drugId, time, row],
  )
  const duplicates = repeatResult.dates.filter((d) => existing.has(d))
  const [allowDup, setAllowDup] = useState(false)
  const stock = stocks.find((s) => s.drug.id === drugId)
  const current = useMemo(
    () => entryBalances(db, drugId, date, time, at, row?.id),
    [date, time, drugId, at, db, row],
  )
  const recent = useMemo(
    () => recentAmounts(db.entries, drugId, date, at, row?.id),
    [db, drugId, date, at, row],
  )
  const [details, setDetails] = useState(!!(site || note))
  const canDebit = date >= db.asOf && !!stock?.balances.length && state === 'done'
  const quantity = useEntryQuantity({
    drug,
    stock,
    catalog: db.packs,
    current,
    batch,
    initial: row ? row.amount : preset?.amount,
  })
  const { amountN, keepBase, changeQuantity } = quantity
  const changeDate = (d: string) => {
    if (!keepBase()) return
    setDate(d)
    setAllowDup(false)
    if (d > at && state === 'done') changeState('planned')
    if (validDay(d) && d > until) setUntil(plusDays(d, 27))
  }
  const changeTime = (value: string) => {
    if (!keepBase()) return
    setTime(value)
    setAllowDup(false)
  }
  const otherTimes =
    !row && !repeats && !duplicates.length && drugId
      ? db.entries
          .filter((e) => e.drugId === drugId && e.date === date && e.state !== 'skipped')
          .sort(compareDates)
      : []
  const usage =
    canDebit && debit && amountN
      ? consume(
          current.map((b) => ({ ...b })),
          { date, batchId: batch || null, amount: amountN },
        )
      : null
  const changeState = (s: Entry['state']) => {
    setState(s)
    if (s !== 'planned') setRest(false)
  }
  const submit = async () => {
    if (!drug) throw Error('Выберите препарат')
    if (repeatResult.error) throw Error(repeatResult.error)
    if (state === 'done' && date > at) throw Error('Будущий приём ещё нельзя отметить выполненным')
    const qty = quantity.quantityForSave()
    const charge = canDebit && debit
    if (charge && !qty) throw Error('Для списания укажите количество или отключите списание')
    if (charge && !usage) throw Error('Для списания не хватает остатка в выбранной партии')
    if (!row && !repeats && duplicates.length && !allowDup)
      throw Error('Подтвердите повторную запись или измените время')
    const dates =
      repeats && !allowDup ? repeatResult.dates.filter((d) => !existing.has(d)) : repeatResult.dates
    if (!dates.length) throw Error('Такие записи уже есть в календаре')
    const { change, reverse, count } = buildEntryChange(
      row
        ? { kind: 'edit', row, date: dates[0], following: rest ? otherSeries : [] }
        : { kind: 'create', rows: dates.map((d) => newEntry(drug.id, d)), series: repeats ? uid() : null },
      drug,
      { time, amount: qty, note, site, state, batchId: batch || null, debit: charge },
    )
    await save(
      change,
      count > 1
        ? `Сохранено записей · ${count}`
        : charge
          ? 'Выполнено · запас пересчитан'
          : state === 'skipped'
            ? 'Пропущено без списания'
            : 'Запись сохранена',
      reverse,
    )
    setDay(dates[0])
  }
  const options: [Entry['state'], string][] = [['planned', 'План']]
  if (date <= at) options.push(['done', 'Выполнено'])
  options.push(['skipped', 'Пропуск'])
  if (row?.state === 'recorded') options.push(['recorded', 'Из таблицы'])
  const del = () => {
    if (!row) return
    const ids = [row, ...(rest ? otherSeries : [])].map((e) => e.id)
    confirm(
      ids.length > 1 ? 'Удалить записи серии?' : 'Удалить запись?',
      `${drug?.name}, ${fullDate(row.date)}. ${ids.length > 1 ? 'Записей к удалению — ' + ids.length + '. ' : ''}${row.debit ? 'Количество вернётся в запас. ' : ''}${row.sourceKey ? 'Исходная таблица останется без изменений.' : ''}`,
      () => save({ remove: { entries: ids } }, 'Записи удалены'),
    )
  }
  return (
    <Modal
      title={
        data.action === 'done'
          ? 'Отметить выполнение'
          : row
            ? 'Изменить приём'
            : data.repeat
              ? 'Новое расписание'
              : 'Добавить приём'
      }
      sub={
        row?.source
          ? `В таблице · ${row.source}${row.originalDate ? ' · ' + fullDate(row.originalDate) : ''}`
          : undefined
      }
    >
      <Form
        onSave={submit}
        submit={
          repeats
            ? 'Добавить в календарь'
            : state === 'done' && canDebit && debit
              ? 'Сохранить и списать'
              : 'Сохранить'
        }
        side={
          row ? (
            <Remove onRemove={del} label={rest ? 'Удалить серию' : 'Удалить'} />
          ) : !data.repeat ? (
            <EditorBack date={validDay(date) ? date : at} />
          ) : null
        }
      >
        <Segmented items={options} value={state} onValue={changeState} label="Статус приёма" />

        <div className="editWhen">
          <div className="entrySelect">
            {drug && <DrugIcon drug={drug} size={38} />}
            <DrugSelect
              value={drugId}
              onValue={(id) => {
                setDrug(id)
                setBatch('')
                changeQuantity('', 'base')
                setAllowDup(false)
                if (byId.get(id)?.form !== 'injection') setSite('')
              }}
            />
          </div>
          <DateField label={repeats ? 'Начало' : 'Дата'} value={date} onValue={changeDate} />
        </div>
        {!db.drugs.some((d) => !d.archived) && !drug && (
          <Button onClick={() => open({ type: 'drug' })}>
            <Plus size={15} />
            Добавить препарат
          </Button>
        )}
        {otherTimes.length > 0 && (
          <small className="sameDay">
            В этот день уже есть {otherTimes.length === 1 ? 'запись' : 'записи'} ·{' '}
            {otherTimes
              .map((e) => (e.time || 'без времени') + ' (' + titles[e.state].toLowerCase() + ')')
              .join(', ')}
          </small>
        )}
        <div className="entryClock">
          <label>
            <Clock3 size={16} />
            Время
            <input type="time" aria-label="Время" value={time} onChange={(e) => changeTime(e.target.value)} />
          </label>
          {date === at && (
            <button type="button" className="timePick" onClick={() => changeTime(journalMoment().time)}>
              Сейчас
            </button>
          )}
          {recent[0]?.time && !row && recent[0].time !== time && (
            <button
              type="button"
              className="timePick"
              title={'Время из записи за ' + fullDate(recent[0].date)}
              onClick={() => changeTime(recent[0].time)}
            >
              <History size={14} />
              {recent[0].time}
            </button>
          )}
        </div>
        <QuantityFields key={drugId} quantity={quantity} recent={recent} required={canDebit && debit} />
        {!row && state === 'planned' && (
          <>
            <Field label="Повторять">
              <select value={kind} onChange={(e) => setKind(e.target.value as Repeat['type'])}>
                <option value="once">Один раз</option>
                <option value="every">С интервалом в днях</option>
                <option value="week">По дням недели</option>
              </select>
            </Field>
            {repeats && (
              <div className="repeatBox">
                <div className="formGrid">
                  {kind === 'every' ? (
                    <Field label="Интервал, дней">
                      <input
                        type="number"
                        min={1}
                        max={3660}
                        required
                        value={interval}
                        onChange={(e) => setInterval(e.target.value)}
                      />
                    </Field>
                  ) : null}
                  <DateField label="По дату включительно" value={until} min={date} onValue={setUntil} />
                </div>
                {kind === 'week' && (
                  <div className="weekPick">
                    {weekdays.map((d, i) => (
                      <button
                        type="button"
                        key={d}
                        aria-pressed={days.includes(i)}
                        onClick={() => setDays(days.includes(i) ? days.filter((x) => x !== i) : [...days, i])}
                      >
                        {d}
                      </button>
                    ))}
                  </div>
                )}
                {repeatResult.error ? (
                  <small className="red">{repeatResult.error}</small>
                ) : (
                  <small>
                    Будет добавлено · {repeatResult.dates.length - (allowDup ? 0 : duplicates.length)}. Даты ·{' '}
                    {repeatResult.dates
                      .filter((d) => allowDup || !existing.has(d))
                      .slice(0, 5)
                      .map(shortDate)
                      .join(', ')}
                    {repeatResult.dates.length > 5 ? '…' : ''}
                  </small>
                )}
              </div>
            )}
          </>
        )}
        {!row && duplicates.length > 0 && (
          <Hint tone="warn">
            <CheckField value={allowDup} onValue={setAllowDup}>
              {repeats
                ? `Добавить и совпадающие записи (${duplicates.length}). По умолчанию пропускаем.`
                : 'Уже есть запись с таким временем. Добавить ещё одну.'}
            </CheckField>
          </Hint>
        )}
        {canDebit && (
          <CheckField value={debit} onValue={setDebit}>
            Списать из запаса
          </CheckField>
        )}
        {(current.length > 1 || batch) && state !== 'recorded' && state !== 'skipped' && (
          <Field
            label="Партия"
            hint={
              current.length > 1 && !batch
                ? 'Сначала ближайший срок годности, затем открытые флаконы.'
                : undefined
            }
          >
            <select
              value={batch}
              onChange={(e) => {
                if (keepBase()) setBatch(e.target.value)
              }}
            >
              <option value="">Автоматически</option>
              {current.map((b) => (
                <option key={b.lot.id} value={b.lot.id}>
                  {b.pack.name ? b.pack.name + ' · ' : ''}
                  {b.pack.kind === 'ampoule' ? 'Ампулы · ' : ''}
                  {balanceText(b)} · {fmt(b.pack.strength)} {drug?.unit}/{physicalUnit[b.pack.kind]} ·{' '}
                  {fullDate(b.lot.date)}
                  {b.lot.note ? ' · ' + b.lot.note.slice(0, 32) : ''}
                </option>
              ))}
              {batch && !current.some((b) => b.lot.id === batch) && (
                <option value={batch}>Партия недоступна на эту дату</option>
              )}
            </select>
          </Field>
        )}
        {quantity.ambiguous && (
          <small>Чтобы вводить количество в мл или штуках, выберите конкретную партию.</small>
        )}
        {canDebit &&
          debit &&
          amountN != null &&
          amountN > 0 &&
          (usage ? (
            <Hint tone="info">
              Будет списано ·{' '}
              {usage
                .map((u) => {
                  const pack = current.find((b) => b.lot.id === u.lotId)!.pack
                  return (
                    (pack.kind === 'ampoule' ? 'ампула · ' : '') +
                    fmt(u.physical) +
                    ' ' +
                    physicalUnit[pack.kind] +
                    (u.waste ? ' (включая остаток ' + fmt(u.waste) + ' ' + drug?.unit + ')' : '')
                  )
                })
                .join(', ')}
              .
            </Hint>
          ) : (
            <Hint tone="warn">Не хватает запаса. Проверьте партию или отключите списание.</Hint>
          ))}
        {state === 'done' && (!canDebit || !debit) && (
          <Hint>
            Запись сохранится без списания.{' '}
            {row?.sourceKey && row.originalDate === db.asOf && !row.debit
              ? 'Этот приём уже учтён в начальном остатке.'
              : date < db.asOf
                ? 'Дата раньше начала учёта запасов.'
                : ''}
          </Hint>
        )}
        {state === 'skipped' && <Hint>Пропуск не расходует запас и не сдвигает другие даты.</Hint>}
        <div className="extraFields">
          <button
            type="button"
            className="expandEntry"
            aria-expanded={details}
            onClick={() => setDetails(!details)}
          >
            <NotebookPen size={16} />
            {drug?.form === 'injection' ? 'Место инъекции и заметка' : 'Заметка'} <ChevronDown size={16} />
          </button>
          {details && (
            <div className="formGrid">
              {drug?.form === 'injection' && (
                <Field label="Место инъекции" wide>
                  <input
                    value={site}
                    onChange={(e) => setSite(e.target.value)}
                    maxLength={120}
                    placeholder="Необязательно"
                    list="sites"
                  />
                  <datalist id="sites">
                    {[...new Set(db.entries.map((e) => e.site).filter(Boolean))].map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </datalist>
                </Field>
              )}
              <NoteField value={note} onValue={setNote} />
            </div>
          )}
        </div>
        {state === 'planned' && otherSeries.length > 0 && (
          <CheckField value={rest} onValue={setRest}>
            Применить изменения и к следующим запланированным записям серии ({otherSeries.length}). Их даты
            сохранятся.
          </CheckField>
        )}
      </Form>
    </Modal>
  )
}
