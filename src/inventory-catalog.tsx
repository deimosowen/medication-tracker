import { useState } from 'react'
import { Archive, ArchiveRestore, Check, ChevronRight, Edit3, PackagePlus, Plus, Search } from 'lucide-react'
import { type Drug, formTitle, forms, kindTitle, normalize, packText, uid, units } from '../shared/model'
import { packAmount } from '../shared/stock'
import { Add, Button, DrugIcon, Empty, Field, Form, Head, IconButton, Modal, NoteField } from './ui'
import { useApp } from './app-model'
import { colors, fmt, message } from './format'

export function Catalog() {
  const { db, open, stocks, save, toast } = useApp()
  const [query, setQuery] = useState(''),
    [kind, setKind] = useState(''),
    [archive, setArchive] = useState(false)
  const list = stocks.filter(
    ({ drug: d }) =>
      d.archived === archive &&
      (!kind || d.form === kind) &&
      normalize([d.name, ...d.aliases].join(' ')).includes(normalize(query)),
  )
  return (
    <>
      <Head title="Справочник" sub="Препараты, единицы и размеры упаковок">
        <Add onClick={() => open({ type: 'drug' })}>Добавить препарат</Add>
      </Head>
      <div className="toolbar">
        <label className="search">
          <Search size={18} />
          <input
            aria-label="Найти препарат"
            type="search"
            placeholder="Название или сокращение"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <div className="actions filters">
          <select aria-label="Форма препарата" value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="">Все формы</option>
            {forms.map((f) => (
              <option key={f} value={f}>
                {formTitle[f]}
              </option>
            ))}
          </select>
          <Button onClick={() => setArchive(!archive)} variant={archive ? 'light' : 'secondary'}>
            <Archive size={16} />
            {archive ? 'К активным' : 'Архив'}
          </Button>
        </div>
      </div>
      <div className="catalogGrid">
        {list.map(({ drug: d }) => {
          const packs = db.packs.filter((p) => p.drugId === d.id)
          return (
            <section className="panel drugCard" key={d.id}>
              <div className="sectionTitle">
                <button type="button" className="entryMain" onClick={() => open({ type: 'drug', drug: d })}>
                  <DrugIcon drug={d} />
                  <div className="entryInfo">
                    <b>{d.name}</b>
                    <small>
                      {formTitle[d.form]} · {d.unit}
                      {d.aliases.length ? ' · ' + d.aliases.join(', ') : ''}
                    </small>
                  </div>
                </button>
                <IconButton
                  title={'Изменить препарат · ' + d.name}
                  onClick={() => open({ type: 'drug', drug: d })}
                >
                  <Edit3 size={17} />
                </IconButton>
              </div>
              {d.note && <p className="muted">{d.note}</p>}
              <div className="packRows">
                {packs.length ? (
                  packs.map((p) => (
                    <button
                      type="button"
                      key={p.id}
                      className="packItem"
                      onClick={() => open({ type: 'pack', drugId: d.id, pack: p })}
                    >
                      <span>
                        <b>
                          {p.name || kindTitle[p.kind]}
                          {p.archived ? ' · архив' : ''}
                        </b>
                        <small>
                          {packText(p, d)} · всего {fmt(packAmount(p).toNumber())} {d.unit}
                        </small>
                      </span>
                      <ChevronRight size={17} />
                    </button>
                  ))
                ) : (
                  <small>Размеры упаковок ещё не заданы</small>
                )}
              </div>
              <div className="packActions">
                {archive ? (
                  <Button
                    className="compact"
                    onClick={() =>
                      void save(
                        { put: { drugs: [{ ...d, archived: false }] } },
                        'Препарат восстановлен',
                      ).catch((err) => toast(message(err)))
                    }
                  >
                    <ArchiveRestore size={15} />
                    Восстановить
                  </Button>
                ) : (
                  <>
                    <button
                      type="button"
                      className="link"
                      onClick={() => open({ type: 'pack', drugId: d.id })}
                    >
                      <Plus size={16} />
                      Упаковка
                    </button>
                    <Button className="compact" onClick={() => open({ type: 'stock', drugId: d.id })}>
                      <PackagePlus size={16} />
                      Пополнить
                    </Button>
                  </>
                )}
              </div>
            </section>
          )
        })}
      </div>
      {!list.length && (
        <section className="panel">
          <Empty
            title={archive ? 'В архиве нет подходящих препаратов' : 'Препараты не найдены'}
            sub="Проверьте фильтр или добавьте новый препарат."
          />
        </section>
      )}
    </>
  )
}

export function DrugModal({ drug }: { drug?: Drug }) {
  const { save, db } = useApp()
  const [row, setRow] = useState<Drug>(
    drug ?? {
      id: uid(),
      name: '',
      form: 'injection',
      unit: 'мг',
      aliases: [],
      color: db.drugs.length % 10,
      archived: false,
      note: '',
    },
  )
  const [aliases, setAliases] = useState(row.aliases.join(', '))
  const patch = (data: Partial<Drug>) => setRow({ ...row, ...data })
  const locked =
    db.entries.some((e) => e.drugId === row.id && e.amount) || db.packs.some((p) => p.drugId === row.id)
  const archive = () =>
    save(
      { put: { drugs: [{ ...row, archived: !row.archived }] } },
      row.archived ? 'Препарат восстановлен' : 'История сохранена, препарат в архиве',
    )
  return (
    <Modal title={drug ? 'Изменить препарат' : 'Новый препарат'}>
      <Form
        onSave={() =>
          save(
            {
              put: {
                drugs: [
                  {
                    ...row,
                    name: row.name.trim(),
                    aliases: aliases
                      .split(',')
                      .map((a) => a.trim())
                      .filter(Boolean),
                  },
                ],
              },
            },
            drug ? 'Препарат обновлён' : 'Препарат добавлен',
          )
        }
        side={
          drug && (
            <Button variant="plain" onClick={() => void archive()}>
              <Archive size={16} />
              {row.archived ? 'Вернуть' : 'В архив'}
            </Button>
          )
        }
      >
        <div className="formGrid">
          <Field label="Название" wide>
            <input
              required
              maxLength={100}
              value={row.name}
              onChange={(e) => patch({ name: e.target.value })}
              placeholder="Как в вашем журнале"
            />
          </Field>
          <Field label="Форма">
            <select value={row.form} onChange={(e) => patch({ form: e.target.value as Drug['form'] })}>
              {forms.map((f) => (
                <option key={f} value={f}>
                  {formTitle[f]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Единица учёта">
            <select
              disabled={locked}
              value={row.unit}
              onChange={(e) => patch({ unit: e.target.value as Drug['unit'] })}
            >
              {units.map((u) => (
                <option key={u}>{u}</option>
              ))}
            </select>
          </Field>
          {locked && (
            <small className="wideField">
              В этой единице уже есть данные. Для учёта в другой единице создайте отдельный препарат.
            </small>
          )}
          <Field label="Другие названия" wide>
            <input
              value={aliases}
              onChange={(e) => setAliases(e.target.value)}
              placeholder="Через запятую, для поиска и импорта"
            />
          </Field>
        </div>
        <div className="field">
          <span>Цвет в календаре</span>
          <div className="swatches">
            {colors.map((c, i) => (
              <button
                type="button"
                style={{ background: c }}
                aria-label={'Цвет ' + (i + 1)}
                aria-pressed={i === row.color}
                key={c}
                onClick={() => patch({ color: i })}
              >
                {row.color === i && <Check size={16} />}
              </button>
            ))}
          </div>
        </div>
        <NoteField value={row.note} onValue={(v) => patch({ note: v })} />
      </Form>
    </Modal>
  )
}
