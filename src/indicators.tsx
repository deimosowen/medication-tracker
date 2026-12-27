import { useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Check, Plus, Search, X } from 'lucide-react'
import { fullDate } from '../shared/dates'
import { normalize, type Lab } from '../shared/model'
import { type Dashboard, type Versioned } from '../shared/preferences'
import { Button, Hint, IconButton, Modal, Segmented, message, useApp } from './core'

type Props = {
  source: Versioned<Dashboard>
  save: (v: Dashboard, rev: number) => Promise<Versioned<Dashboard>>
  close: () => void
  busy: boolean
}
function LabLabel({ lab }: { lab: Lab }) {
  return (
    <span className="labLabel">
      <b>{lab.name}</b>
      <small>{[lab.code, fullDate(lab.date)].filter(Boolean).join(' · ')}</small>
    </span>
  )
}

export function IndicatorPicker({ source, save, close, busy }: Props) {
  const { groups, toast } = useApp()
  const [base] = useState(source)
  const [auto, setAuto] = useState(base.value.indicators === null)
  const [order, setOrder] = useState(base.value.indicators ?? [])
  const [query, filter] = useState('')
  const bodyRef = useRef<HTMLDivElement>(null)
  const [error, setError] = useState('')
  const byKey = useMemo(() => new Map(groups.map((i) => [i.key, i.last])), [groups])
  const selected = new Set(auto ? [] : order)
  const searching = !!normalize(query)
  const terms = normalize(query).split(' ')
  const matches = (lab: Lab | undefined) => {
    if (!searching) return true
    const text = lab ? normalize(lab.name + ' ' + lab.code) : ''
    return terms.every((t) => text.includes(t))
  }
  const available = groups.filter((i) => !selected.has(i.key) && matches(i.last))
  const changeQuery = (q: string) => {
    filter(q)
    if (bodyRef.current) bodyRef.current.scrollTop = 0
  }
  const add = (key: string) => {
    setOrder(auto ? [key] : [...order, key])
    setAuto(false)
  }
  const move = (index: number, delta: number) => {
    const next = [...order]
    const [item] = next.splice(index, 1)
    next.splice(index + delta, 0, item)
    setOrder(next)
  }
  const submit = async () => {
    setError('')
    try {
      await save({ ...base.value, indicators: auto ? null : order }, base.rev)
      close()
      toast(auto ? 'На обзоре показан последний визит' : 'Показатели на обзоре обновлены')
    } catch (e) {
      setError(message(e))
    }
  }
  return (
    <Modal
      title="Показатели на главной"
      onClose={() => {
        if (!busy) close()
      }}
    >
      <div className="modalContent pickerIntro">
        <Segmented
          label="Показатели на главной"
          items={[
            ['auto', 'Последний визит'],
            ['manual', 'Мой список'],
          ]}
          value={auto ? 'auto' : 'manual'}
          onValue={(v) => setAuto(v === 'auto')}
        />
        <small>
          {auto
            ? 'До четырёх показателей за последний день анализов. Нажмите на плюс, чтобы собрать свой список.'
            : 'Для каждого показателя на главной будет виден последний результат с датой.'}
        </small>
        <label className="indicatorSearch">
          <Search size={18} />
          <input
            type="search"
            value={query}
            onChange={(e) => changeQuery(e.target.value)}
            aria-label="Поиск показателя"
            placeholder="Название или код анализа"
          />
        </label>
      </div>
      <div className="modalContent pickerBody" ref={bodyRef}>
        {!auto && (
          <div className="chosenList">
            <h3 aria-live="polite">
              На главной · {order.length}
              {searching && (
                <button type="button" className="link" onClick={() => changeQuery('')}>
                  Показать весь список
                </button>
              )}
            </h3>
            {!order.length && <small>Добавьте показатели из списка ниже или оставьте список пустым.</small>}
            {order.map((key, i) => {
              const lab = byKey.get(key)
              if (!matches(lab)) return null
              const name = lab?.name || 'Нет результата ' + (i + 1)
              return (
                <div key={key} className="chosenRow">
                  <span className="orderBadge">{i + 1}</span>
                  {lab ? (
                    <LabLabel lab={lab} />
                  ) : (
                    <span className="labLabel">
                      Нет результата<small>{key.replace(/^text:/, '')}</small>
                    </span>
                  )}
                  {!searching && (
                    <>
                      <IconButton title={'Выше · ' + name} onClick={() => move(i, -1)} disabled={busy || !i}>
                        <ArrowUp size={16} />
                      </IconButton>
                      <IconButton
                        title={'Ниже · ' + name}
                        onClick={() => move(i, 1)}
                        disabled={busy || i === order.length - 1}
                      >
                        <ArrowDown size={16} />
                      </IconButton>
                    </>
                  )}
                  <IconButton
                    title={'Убрать · ' + name}
                    onClick={() => setOrder(order.filter((k) => k !== key))}
                    disabled={busy}
                  >
                    <X size={17} />
                  </IconButton>
                </div>
              )
            })}
          </div>
        )}
        <h3>
          {searching ? 'Можно добавить' : 'Из анализов'} · {available.length}
        </h3>
        {available.map(({ key, last }) => (
          <button
            type="button"
            className="pickRow"
            key={key}
            disabled={busy}
            onClick={() => add(key)}
            aria-label={'Добавить · ' + last.name + (last.code ? ' · ' + last.code : '')}
          >
            <LabLabel lab={last} />
            <span className="pickValue">
              {last.value.replace(/(\d)\.(\d)/g, '$1,$2')} <small>{last.unit}</small>
            </span>
            <span className="pickPlus">
              <Plus size={18} />
            </span>
          </button>
        ))}
        {!available.length && (
          <small className="pickerEmpty">
            {!groups.length
              ? 'Сначала добавьте результаты в разделе «Анализы».'
              : searching
                ? 'Больше совпадений нет.'
                : 'Все показатели добавлены.'}
          </small>
        )}
      </div>
      <div className="modalFoot pickerFoot">
        {error && (
          <div role="alert">
            <Hint tone="warn">{error}</Hint>
          </div>
        )}
        <Button variant="plain" onClick={close} disabled={busy}>
          Отмена
        </Button>
        <Button variant="primary" onClick={submit} disabled={busy}>
          <Check size={17} />
          Сохранить
        </Button>
      </div>
    </Modal>
  )
}
