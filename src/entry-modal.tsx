import { CalendarPlus, ChevronDown, PackagePlus, Plus } from 'lucide-react'
import { formTitle } from '../shared/model'
import { compareDates, localDate } from '../shared/dates'
import { recentAmounts } from '../shared/entry-tools'
import { QuickPicks, CopyReview } from './quick'
import { DayEvents, EntryLine } from './entry-list'
import { EntryForm } from './entry-editor'
import { DrugIcon, Button, Modal, DrugSelect } from './ui'
import { useApp, type ModalState } from './app-model'
import { cap } from './format'

type EntryAction = Extract<ModalState, { type: 'entry' }>

function DaySheet({ date, filter, picking }: { date: string; filter?: string; picking?: boolean }) {
  const { db, at, open, byId, stocks } = useApp()
  const entries = db.entries.filter((e) => e.date === date).sort(compareDates)
  const canAdd = db.drugs.some((d) => !d.archived)
  const choices = stocks
    .filter(
      (s) =>
        !s.drug.archived &&
        s.drug.id !== filter &&
        !entries.some((e) => e.drugId === s.drug.id) &&
        !recentAmounts(db.entries, s.drug.id, date, at).length,
    )
    .slice(0, 4)
  const add = (id: string) => open({ type: 'entry', date, drugId: id })
  const weekday = cap(localDate(date, { weekday: 'long' }))
  const existing = entries.length > 0 && (
    <details className="sheetExisting" open={picking}>
      <summary>
        Записи за день <span>· {entries.length}</span>
        <ChevronDown size={17} />
      </summary>
      {entries.map((e) => (
        <EntryLine key={e.id} e={e} />
      ))}
    </details>
  )
  return (
    <Modal title={localDate(date)} sub={date === at ? 'Сегодня · ' + weekday : weekday}>
      <div className="modalContent daySheet" key={date + String(!!picking)}>
        {picking && existing}
        {filter && byId.has(filter) && !byId.get(filter)!.archived && (
          <Button variant="light" onClick={() => add(filter)}>
            <Plus size={16} />
            Добавить · {byId.get(filter)!.name}
          </Button>
        )}
        <QuickPicks date={date} all />
        <div className="chooseDrug">
          <h3>{entries.length ? 'Ещё один приём' : 'Новый приём'}</h3>
          {canAdd ? (
            <>
              {!!choices.length && (
                <div className="chooseGrid">
                  {choices.map(({ drug: d, physical, balances }) => (
                    <button type="button" className="pickDrug" key={d.id} onClick={() => add(d.id)}>
                      <DrugIcon drug={d} size={34} />
                      <span>
                        <b>{d.name}</b>
                        <small>{balances.length ? physical || 'Нет в наличии' : formTitle[d.form]}</small>
                      </span>
                      <Plus size={16} />
                    </button>
                  ))}
                </div>
              )}
              <DrugSelect value="" onValue={add} placeholder="Выбрать из справочника" />
            </>
          ) : (
            <Button onClick={() => open({ type: 'drug' })}>
              <Plus size={15} />
              Создать препарат
            </Button>
          )}
        </div>
        {!picking && existing}
        <div className="sheetLinks">
          <DayEvents date={date} />
          <div className="inlineLinks pickerExtras">
            {canAdd && (
              <button
                type="button"
                className="link"
                onClick={() => open({ type: 'entry', date, repeat: true })}
              >
                <CalendarPlus size={16} />
                Расписание
              </button>
            )}
            {canAdd && (
              <button type="button" className="link" onClick={() => open({ type: 'stock' })}>
                <PackagePlus size={16} />
                Пополнить запас
              </button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  )
}

export function EntryModal({ data }: { data: EntryAction }) {
  const { at } = useApp()
  const date = data.date ?? at
  if (data.copyIds?.length) return <CopyReview date={date} ids={data.copyIds} />
  if (data.pickDay || (!data.entry && !data.drugId && !data.repeat))
    return <DaySheet date={date} filter={data.drugId} picking={data.pickDay} />
  return <EntryForm key={data.entry?.id ?? data.drugId ?? 'repeat'} data={data} />
}
