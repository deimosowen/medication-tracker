import { useMemo, useState } from 'react'
import { Plus } from 'lucide-react'
import { type Lab, type Visit, newLab, uid } from '../shared/model'
import { type Indicator, indicatorKey, parseRef, sameResult, unitKey } from '../shared/labs'
import { labCatalog } from '../shared/lab-identity'
import { visitIndex } from '../shared/lab-visits'
import { fullDate } from '../shared/dates'
import {
  Button,
  DateField,
  Field,
  Form,
  Hint,
  Modal,
  NoteField,
  Remove,
  useApp,
  useConfirm,
  type ModalState,
} from './core'
import { PdfModal } from './pdf'

function LabForm({ lab, date, indicator }: { lab?: Lab; date?: string; indicator?: Indicator }) {
  const { at, db, groups, save } = useApp()
  const confirm = useConfirm()
  const lookup = useMemo(() => labCatalog(db.labs), [db.labs])
  const [l, setLab] = useState<Lab>(
    lab ?? {
      ...newLab(date ?? at),
      code: indicator?.last.code ?? '',
      name: indicator?.last.name ?? '',
      unit: indicator?.last.unit ?? '',
    },
  )
  const patch = (p: Partial<Lab>) => setLab({ ...l, ...p })
  const changeName = (name: string) => {
    const match = lookup(name)
    patch({ name, code: match?.code ?? '', unit: match?.unit || l.unit })
  }
  const submit = () => {
    const visitId = visitIndex(db.visits).get(l.date)?.id ?? null
    const row = { ...l, ...parseRef(l.ref), visitId }
    if (!row.name.trim() || !row.value.trim()) throw Error('Заполните показатель и значение')
    if (
      db.labs.some(
        (x) =>
          x.id !== l.id &&
          x.date === l.date &&
          x.time === l.time &&
          indicatorKey(x) === indicatorKey(row) &&
          unitKey(x.unit) === unitKey(l.unit) &&
          sameResult(x, row),
      )
    )
      throw Error('Такой результат уже сохранён')
    return save({ put: { labs: [row] } }, 'Результат сохранён')
  }
  const del = lab && (
    <Remove
      onRemove={() =>
        confirm('Удалить результат?', lab.name + ' · ' + fullDate(lab.date), () =>
          save({ remove: { labs: [lab.id] } }, 'Результат удалён'),
        )
      }
    />
  )
  return (
    <Modal
      title={lab ? 'Изменить результат' : 'Добавить результат'}
      sub="Перенесите значение и референс из бланка"
    >
      <Form onSave={submit} side={del}>
        <div className="formGrid">
          <Field label="Показатель" wide>
            <input
              value={l.name}
              required
              list="labList"
              autoComplete="off"
              onChange={(e) => changeName(e.target.value)}
            />
            <datalist id="labList">
              {groups.map((g) => (
                <option key={g.key}>{g.last.name}</option>
              ))}
            </datalist>
          </Field>
          {!l.code && lookup(l.name)?.ambiguous && (
            <Hint>
              У этого названия несколько кодов. Запись сохранится без кода. Чтобы выбрать конкретное
              исследование, добавьте результат из его карточки.
            </Hint>
          )}
          <DateField label="Дата сдачи" max={at} value={l.date} onValue={(date) => patch({ date })} />
          <Field label="Время">
            <input type="time" value={l.time} onChange={(e) => patch({ time: e.target.value })} />
          </Field>
          <Field label="Результат">
            <input
              required
              value={l.value}
              onChange={(e) => patch({ value: e.target.value })}
              placeholder="Число или текст"
            />
          </Field>
          <Field label="Единица">
            <input value={l.unit} onChange={(e) => patch({ unit: e.target.value })} />
          </Field>
          <Field label="Референс" hint="Интервал или ограничение">
            <input
              value={l.ref}
              placeholder="Например, 2,5 – 5"
              onChange={(e) => patch({ ref: e.target.value })}
            />
          </Field>
          <Field label="Отметка в бланке">
            <select
              value={l.flag === true ? 'out' : 'auto'}
              onChange={(e) => patch({ flag: e.target.value === 'out' ? true : null })}
            >
              <option value="auto">По границам</option>
              <option value="out">Вне референса</option>
            </select>
          </Field>
          <NoteField label="Комментарий" value={l.comment} onValue={(comment) => patch({ comment })} />
        </div>
      </Form>
    </Modal>
  )
}
function VisitForm({ visit, date }: { visit?: Visit; date?: string }) {
  const { save, db, at, open, nav } = useApp()
  const confirm = useConfirm()
  const [v, setV] = useState<Visit>(
    visit ?? { id: uid(), date: date ?? at, label: 'Анализы', link: '', sourceKey: '' },
  )
  const submit = () => {
    if (visit?.date !== v.date && db.visits.some((x) => x.date === v.date && x.id !== v.id))
      throw Error('В этот день уже есть отметка об анализах')
    return save({ put: { visits: [v] } }, 'Отметка сохранена')
  }
  const del = visit && (
    <Remove
      onRemove={() =>
        confirm('Удалить отметку?', fullDate(visit.date) + '. Результаты анализов сохранятся.', () =>
          save({ remove: { visits: [visit.id] } }),
        )
      }
    />
  )
  return (
    <Modal title="Отметка об анализах">
      <Form onSave={submit} side={del}>
        <DateField label="Дата сдачи" value={v.date} onValue={(date) => setV({ ...v, date })} />
        <Field label="Описание">
          <input required value={v.label} onChange={(e) => setV({ ...v, label: e.target.value })} />
        </Field>
        <Field label="Ссылка на заказ ИНВИТРО">
          <input
            type="url"
            value={v.link}
            placeholder="Необязательно"
            onChange={(e) => setV({ ...v, link: e.target.value })}
          />
        </Field>
        {v.date <= at && (
          <div className="actions">
            <Button onClick={() => open({ type: 'lab', date: v.date })}>
              <Plus size={16} />
              Ввести результат
            </Button>
            {db.labs.some((l) => l.date === v.date) && (
              <Button onClick={() => nav('labs/day-' + v.date)}>Результаты за день</Button>
            )}
          </div>
        )}
      </Form>
    </Modal>
  )
}
export function LabModals({ data }: { data: Extract<ModalState, { type: 'lab' | 'visit' | 'pdf' }> }) {
  switch (data.type) {
    case 'lab':
      return <LabForm {...data} />
    case 'visit':
      return <VisitForm {...data} />
    case 'pdf':
      return <PdfModal />
  }
}
