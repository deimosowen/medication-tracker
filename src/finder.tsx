import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowUpRight,
  CalendarDays,
  CalendarPlus,
  ChevronRight,
  FlaskConical,
  NotebookPen,
  PackagePlus,
  Plus,
  Search,
  X,
} from 'lucide-react'
import { fullDate, localDate, plusDays, validDay } from '../shared/dates'
import { formTitle, normalize } from '../shared/model'
import { DrugIcon, IconButton, Modal, cx, useApp } from './core'

function findDate(query: string, today: string) {
  if (validDay(query)) return query
  const offset = ['вчера', 'сегодня', 'завтра'].indexOf(query)
  if (offset >= 0) return plusDays(today, offset - 1)
  const match = /^(\d{1,2})[./](\d{1,2})(?:[./](\d{4}))?$/.exec(query)
  if (!match) return ''
  const date = [match[3] || today.slice(0, 4), match[2].padStart(2, '0'), match[1].padStart(2, '0')].join('-')
  return validDay(date) ? date : ''
}

type Choice = {
  icon: ReactNode
  title: string
  hint: string
  action: () => void
}

export function Finder() {
  const { groups, stocks, at, day, page, nav, open, setDay } = useApp()
  const date = page === 'calendar' || page === 'home' ? day : at
  const [query, setQuery] = useState('')
  const [cursor, setCursor] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const q = normalize(query)
  const match = (str: string) => normalize(str).includes(q)
  const dateMatch = findDate(q, at)
  const options: Choice[] = []
  const blocks: { title: string; start: number }[] = []
  const add = (title: string, rows: Choice[]) => {
    if (!rows.length) return
    blocks.push({ title, start: options.length })
    options.push(...rows)
  }
  if (dateMatch)
    add('Календарь', [
      {
        icon: <CalendarDays />,
        title: localDate(dateMatch),
        hint: 'Открыть день',
        action: () => {
          setDay(dateMatch)
          nav('calendar/' + dateMatch)
        },
      },
    ])
  const actions: Choice[] = [
    {
      icon: <Plus />,
      title: 'Добавить приём',
      hint: localDate(date),
      action: () => open({ type: 'entry', date }),
    },
    {
      icon: <NotebookPen />,
      title: 'Запись в дневник',
      hint: localDate(date),
      action: () => open({ type: 'note', date }),
    },
    {
      icon: <PackagePlus />,
      title: 'Пополнить запас',
      hint: 'Упаковки и остатки',
      action: () => open({ type: stocks.some((s) => !s.drug.archived) ? 'stock' : 'drug' }),
    },
    {
      icon: <FlaskConical />,
      title: 'Добавить результат анализа',
      hint: 'Ввести вручную',
      action: () => open({ type: 'lab', date }),
    },
    {
      icon: <CalendarPlus />,
      title: 'Создать расписание',
      hint: 'Повторяющиеся приёмы',
      action: () => open({ type: 'entry', date, repeat: true }),
    },
  ]
  if (q) {
    add(
      'Препараты',
      stocks
        .filter(({ drug: d }) => !d.archived && [d.name, ...d.aliases].some(match))
        .map(({ drug: d, physical, balances }) => ({
          icon: <DrugIcon drug={d} size={38} />,
          title: d.name,
          hint: [
            formTitle[d.form],
            balances.length ? physical || 'Нет в наличии' : 'Без запаса',
            'Добавить приём · ' + fullDate(date),
          ].join(' · '),
          action: () => open({ type: 'entry', date, drugId: d.id }),
        })),
    )
    add(
      'Показатели',
      groups
        .filter((g) => match(g.last.name) || match(g.last.code))
        .map(({ last: l, key }) => ({
          icon: <FlaskConical />,
          title: l.name,
          hint: [l.value.replace(/(\d)\.(\d)/g, '$1,$2') + ' ' + l.unit, fullDate(l.date)].join(' · '),
          action: () => nav('labs/' + encodeURIComponent(key)),
        })),
    )
  }
  add(
    'Быстрые действия',
    actions.filter((item) => match(item.title)),
  )
  const current = Math.min(cursor, options.length - 1)
  useEffect(() => {
    input.current?.focus({ preventScroll: true })
  }, [])
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
    if (!current && list.current) list.current.scrollTop = 0
  }, [current, query])
  return (
    <Modal title="Поиск по журналу">
      <div className="finderField">
        <Search size={20} />
        <input
          role="combobox"
          ref={input}
          aria-label="Препарат, показатель или дата"
          placeholder="Препарат, показатель или дата"
          aria-controls="finderResults"
          aria-autocomplete="list"
          aria-expanded="true"
          aria-activedescendant={current >= 0 ? 'result-' + current : undefined}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setCursor(0)
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || !options.length) return
            if (e.key === 'Enter') {
              e.preventDefault()
              options[current].action()
            }
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              setCursor((current + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length)
            }
          }}
        />
        {query && (
          <IconButton
            title="Очистить поиск"
            onClick={() => {
              setQuery('')
              setCursor(0)
              input.current?.focus()
            }}
          >
            <X size={17} />
          </IconButton>
        )}
      </div>
      <div
        className="modalContent finderList"
        ref={list}
        role="listbox"
        aria-label="Результаты"
        id="finderResults"
      >
        {blocks.map((block, idx) => (
          <div key={block.title} role="group" aria-label={block.title}>
            <div className="finderLabel" aria-hidden="true">
              {block.title}
            </div>
            {options.slice(block.start, blocks[idx + 1]?.start).map((o, i) => {
              const n = block.start + i
              return (
                <button
                  key={n}
                  role="option"
                  aria-selected={current === n}
                  id={'result-' + n}
                  type="button"
                  className={cx('finderOption', current === n && 'selected')}
                  onClick={o.action}
                  tabIndex={-1}
                >
                  <span className="finderIcon">{o.icon}</span>
                  <span>
                    <b>{o.title}</b>
                    <small>{o.hint}</small>
                  </span>
                  {current === n ? <ArrowUpRight size={17} /> : <ChevronRight size={17} />}
                </button>
              )
            })}
          </div>
        ))}
        {!options.length && (
          <div className="finderNone" role="status">
            <b>Совпадений нет</b>
            <p>Попробуйте часть названия или дату в формате ДД.ММ.ГГГГ.</p>
          </div>
        )}
      </div>
    </Modal>
  )
}
