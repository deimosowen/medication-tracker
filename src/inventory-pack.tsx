import { useState } from 'react'
import { Archive } from 'lucide-react'
import {
  type Db,
  type Drug,
  type Kind,
  type Pack,
  amountText,
  kindTitle,
  kinds,
  normalize,
  parseNumber,
  physicalUnit,
  uid,
} from '../shared/model'
import { Button, Field, Form, Hint, Modal, Num } from './ui'
import { useApp } from './app-model'
import { inputNum, message, positive } from './format'

export type PackDraft = { name: string; kind: Kind; size: string; strength: string }
export const emptyPack = (d: Drug, p?: Pack): PackDraft => ({
  name: p?.name ?? '',
  kind: p?.kind ?? (d.form === 'injection' ? 'vial' : d.form === 'tablet' ? 'tablet' : 'piece'),
  size: inputNum(p?.size),
  strength: inputNum(p?.strength ?? (d.unit === 'мл' || d.unit === 'шт' ? 1 : null)),
})
export function packFrom(d: Drug, draft: PackDraft, p?: Pack): Pack {
  return {
    id: p?.id ?? uid(),
    name: draft.name.trim(),
    drugId: d.id,
    kind: draft.kind,
    size: positive(draft.size),
    strength: positive(draft.strength),
    archived: p?.archived ?? false,
  }
}
export function PackFields({
  d,
  draft,
  change,
  locked = false,
}: {
  d: Drug
  draft: PackDraft
  change: (v: PackDraft) => void
  locked?: boolean
}) {
  const patch = (p: Partial<PackDraft>) => change({ ...draft, ...p })
  const liquid = draft.kind === 'vial' || draft.kind === 'ampoule'
  const unit = physicalUnit[draft.kind]
  const size = parseNumber(draft.size),
    strength = parseNumber(draft.strength)
  const fixed = (liquid && d.unit === 'мл') || (!liquid && d.unit === 'шт')
  return (
    <>
      <div className="formGrid">
        <Field label="Тип упаковки" wide>
          <select
            disabled={locked}
            value={draft.kind}
            onChange={(e) =>
              patch({
                kind: e.target.value as Kind,
                size: '',
                strength: d.unit === 'мл' || d.unit === 'шт' ? '1' : '',
              })
            }
          >
            {kinds.map((k) => (
              <option key={k} value={k}>
                {kindTitle[k]}
              </option>
            ))}
          </select>
        </Field>
        <Field label={liquid ? 'Объём одной упаковки' : 'Штук в упаковке'}>
          <Num
            required
            value={draft.size}
            onValue={(v) => patch({ size: v })}
            suffix={unit}
            disabled={locked}
          />
        </Field>
        <Field
          label={liquid ? 'Концентрация' : draft.kind === 'tablet' ? 'В одной таблетке' : 'В одной штуке'}
        >
          <Num
            required
            value={draft.strength}
            onValue={(v) => patch({ strength: v })}
            suffix={liquid ? d.unit + '/мл' : d.unit}
            disabled={locked || fixed}
          />
        </Field>
        <Field label="Название на упаковке" wide>
          <input
            maxLength={100}
            value={draft.name}
            onChange={(e) => patch({ name: e.target.value })}
            placeholder="Необязательно, например производитель"
          />
        </Field>
      </div>
      {size && strength && size > 0 && strength > 0 ? (
        <div className="summaryLine">
          <span>В одной упаковке</span>
          <b>
            {amountText(size * strength)} {d.unit}
          </b>
        </div>
      ) : null}
      {draft.kind === 'ampoule' && (
        <small>Ампула считается одноразовой. При частичном расходе спишется вся открытая ампула.</small>
      )}
      {locked && (
        <Hint>Упаковка есть в истории. Для другого объёма или концентрации создайте новый вариант.</Hint>
      )}
    </>
  )
}
export function rejectEqual(db: Db, p: Pack) {
  if (
    db.packs.some(
      (a) =>
        a.drugId === p.drugId &&
        p.kind === a.kind &&
        p.size === a.size &&
        p.strength === a.strength &&
        normalize(p.name) === normalize(a.name) &&
        a.id !== p.id &&
        !a.archived,
    )
  )
    throw Error('Такая упаковка уже есть в справочнике. Выберите её при пополнении.')
}
export function PackModal({ drugId, pack }: { drugId: string; pack?: Pack }) {
  const { db, byId, save, toast } = useApp()
  const d = byId.get(drugId)!
  const [draft, setDraft] = useState(() => emptyPack(d, pack))
  const locked = db.lots.some((l) => l.packId === pack?.id)
  const submit = () => {
    const p = packFrom(d, draft, pack)
    rejectEqual(db, p)
    return save({ put: { packs: [p] } }, 'Упаковка сохранена')
  }
  return (
    <Modal title={pack ? 'Изменить упаковку' : 'Новая упаковка'} sub={d.name}>
      <Form
        onSave={submit}
        side={
          pack && (
            <Button
              variant="plain"
              onClick={() =>
                void save({ put: { packs: [{ ...pack, archived: !pack.archived }] } }).catch((e) =>
                  toast(message(e)),
                )
              }
            >
              <Archive size={16} />
              {pack.archived ? 'Вернуть' : 'В архив'}
            </Button>
          )
        }
      >
        <PackFields d={d} draft={draft} change={setDraft} locked={locked} />
      </Form>
    </Modal>
  )
}
