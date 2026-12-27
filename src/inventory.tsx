import { useMemo, useState } from 'react'
import {
  Archive,
  ArchiveRestore,
  ArrowUpRight,
  BookOpen,
  Calculator,
  CalendarPlus,
  Check,
  ChevronRight,
  Edit3,
  Info,
  Minus,
  Package,
  PackageOpen,
  PackagePlus,
  Plus,
  Search,
} from 'lucide-react'
import {
  type Db,
  type Drug,
  type Kind,
  type Lot,
  type Pack,
  amountText,
  formTitle,
  forms,
  intakeLabel,
  kindTitle,
  kinds,
  normalize,
  packText,
  parseNumber,
  physicalUnit,
  plural,
  uid,
  units,
} from '../shared/model'
import {
  type Balance,
  type StockInfo,
  available,
  balanceText,
  contents,
  original,
  packAmount,
  physicalLeft,
  scenario,
} from '../shared/stock'
import { daysApart, fullDate, latestFirst, localDate, shortDate, validDay } from '../shared/dates'
import {
  Add,
  Button,
  DateField,
  DrugIcon,
  DrugSelect,
  Empty,
  Field,
  Form,
  Head,
  Hint,
  IconButton,
  LinkButton,
  Modal,
  NoteField,
  Num,
  Remove,
  Segmented,
  colors,
  fmt,
  inputNum,
  message,
  nonnegative,
  positive,
  styleFor,
  useApp,
  useConfirm,
  type ModalState,
} from './core'
import { Bottle } from './illustration'

const packPlural: Record<Kind, [string, string, string]> = {
  vial: ['бочонок', 'бочонка', 'бочонков'],
  ampoule: ['ампула', 'ампулы', 'ампул'],
  tablet: ['упаковка', 'упаковки', 'упаковок'],
  piece: ['упаковка', 'упаковки', 'упаковок'],
}
function lotSummary(s: StockInfo) {
  const summary = new Map<string, { kind: Kind; size: number; whole: number; partial: number }>()
  for (const b of s.visible.filter((b) => b.left.gt(0))) {
    const { whole, partial } = contents(b)
    const key = b.pack.kind + '|' + b.pack.size
    const v = summary.get(key) ?? { kind: b.pack.kind, size: b.pack.size, whole: 0, partial: 0 }
    v.whole += whole
    v.partial += partial
    summary.set(key, v)
  }
  return [...summary.values()]
    .map(({ whole, partial, kind, size }) =>
      [
        whole ? `${whole} ${plural(whole, packPlural[kind])} по ${fmt(size)} ${physicalUnit[kind]}` : '',
        partial ? `${fmt(partial)} ${physicalUnit[kind]} в открытых` : '',
      ]
        .filter(Boolean)
        .join(' + '),
    )
    .join(' · ')
}
function StockCard({ s }: { s: StockInfo }) {
  const { open, nav, at } = useApp()
  const { drug, latest } = s
  const p =
    s.visible.find((b) => b.left.gt(0) && b.pack.kind !== 'ampoule')?.pack ??
    s.visible.find((b) => b.left.gt(0))?.pack ??
    s.balances[0].pack
  const ampoule = s.visible.find((b) => b.pack.kind === 'ampoule' && b.left.gt(0))?.pack
  const quota = s.pending[0]?.amount ?? latest?.amount
  const source = s.pending[0]?.amount ? s.pending[0] : latest
  const projection = useMemo(() => (quota ? scenario(s.balances, quota, at) : null), [s, quota, at])
  const pct = s.start ? Math.min(1, s.total / s.start) : 0
  const packs = lotSummary(s)
  return (
    <article className="supply" style={styleFor(drug)}>
      <button
        type="button"
        className="supplyDetails"
        title={packs || 'Открыть запас'}
        onClick={() => nav('stock/' + drug.id)}
      >
        <span className="supplyArt">
          <Bottle drug={drug} pack={p} level={pct} ampoule={ampoule} mini />
        </span>
        <span className="supplyInfo">
          <span className="supplyHead">
            <b>{drug.name}</b>
            <span className="heroCount">{s.physical || '0'}</span>
          </span>
          <span className="supplyMeter" aria-hidden="true">
            <i style={{ width: pct * 100 + '%' }} />
          </span>
          {drug.form === 'injection' && packs && <small className="supplyPacks">{packs}</small>}
        </span>
      </button>
      <div className="supplyFoot">
        <span className="supplyDetail">
          {s.forecast.shortage ? (
            <em>Не хватит на {shortDate(s.forecast.shortage)}</em>
          ) : !s.total ? (
            <em>Нет в наличии</em>
          ) : s.forecast.last && !s.forecast.missing ? (
            <span>По плану до {shortDate(s.forecast.last)}</span>
          ) : (
            <span>
              {fmt(s.total)} {drug.unit}
            </span>
          )}
        </span>
        <button
          className="heroEstimate"
          type="button"
          onClick={() => open({ type: 'calc', drugId: drug.id })}
          title={source ? 'Расчёт по записи от ' + fullDate(source.date) : 'Калькулятор запаса'}
        >
          <Calculator size={14} />
          {projection && quota ? (
            <span>
              {projection.limited ? '≥ ' : ''}
              {fmt(projection.count)} {intakeLabel(projection.count)} по {fmt(quota)} {drug.unit}
            </span>
          ) : (
            'Рассчитать запас'
          )}
        </button>
      </div>
    </article>
  )
}
export function StockCards() {
  const { stocks, nav, open, db } = useApp()
  const tracked = stocks
    .filter((s) => s.balances.length && !s.drug.archived)
    .sort(
      (a, b) =>
        (a.forecast.shortage || '9999').localeCompare(b.forecast.shortage || '9999') ||
        Number(!b.total && !!b.pending.length) - Number(!a.total && !!a.pending.length) ||
        Number(!!b.total) - Number(!!a.total),
    )
  const active = db.drugs.some((d) => !d.archived)
  return (
    <section className="overviewBox supplyBox">
      <div className="boxHead">
        <h2>Запасы</h2>
        {!!tracked.length && (
          <LinkButton onClick={() => nav('stock')}>
            Все запасы{tracked.length > 3 ? ' · ' + tracked.length : ''}
          </LinkButton>
        )}
      </div>
      {tracked.length ? (
        <>
          {tracked.slice(0, 3).map((s) => (
            <StockCard s={s} key={s.drug.id} />
          ))}
          <button type="button" className="refill" onClick={() => open({ type: 'stock' })}>
            <PackagePlus size={17} />
            Пополнить запас
          </button>
        </>
      ) : (
        <div className="miniEmpty">
          <PackageOpen size={25} />
          <p>Укажите упаковки и остатки, чтобы видеть, на сколько приёмов хватит запаса.</p>
          <Button onClick={() => open({ type: active ? 'stock' : 'drug' })}>
            <PackagePlus size={17} />
            {active ? 'Пополнить запас' : 'Добавить препарат'}
          </Button>
        </div>
      )}
    </section>
  )
}

function Forecast({ s }: { s: StockInfo }) {
  const { open, nav } = useApp()
  const { shortage, missing, last, covered, total } = s.forecast
  const missingEntry = missing ? s.pending.find((e) => e.date === missing && e.amount == null) : null
  return (
    <div className="forecast">
      <div>
        <b>
          {shortage
            ? `Недостаточно на ${fullDate(shortage)}`
            : missing
              ? `Количество не указано · ${shortDate(missing)}`
              : last
                ? `Запаса хватит по ${fullDate(last)}`
                : 'Нет будущих приёмов'}
        </b>
        <small>
          {missing || shortage
            ? `Учтено до этой даты · ${covered} из ${total}.`
            : last
              ? `Все приёмы по плану · ${total}. Останется ${fmt(s.forecast.left)} ${s.drug.unit}.`
              : 'Добавьте план для прогноза по датам.'}
          {s.overdue.length > 0 && ` Без отметки в прошлом · ${s.overdue.length}.`}
        </small>
      </div>
      {missingEntry ? (
        <Button className="compact" onClick={() => open({ type: 'entry', entry: missingEntry })}>
          Уточнить
        </Button>
      ) : last || shortage ? (
        <LinkButton onClick={() => nav('calendar/' + (shortage ?? last))}>Календарь</LinkButton>
      ) : (
        <Button className="compact" onClick={() => open({ type: 'entry', drugId: s.drug.id, repeat: true })}>
          <CalendarPlus size={16} />
          План
        </Button>
      )}
    </div>
  )
}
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
  const list = stocks.filter((s) => s.balances.length && (!sub || s.drug.id === sub))
  const [view, setView] = useState<'stock' | 'history'>('stock')
  const history = useMemo(
    () =>
      list
        .flatMap((s) => [
          ...s.balances.map((b) => ({
            id: b.lot.id,
            date: b.lot.date,
            name: s.drug.name,
            item: s.drug,
            action: 'Поступление',
            value: '+' + fmt(b.initial.toNumber()),
            desc: b.lot.note,
            batch: b,
            disposalId: '',
          })),
          ...s.debits.map((u, i) => ({
            id: u.lotId + '-' + i,
            date: u.date,
            name: s.drug.name,
            item: s.drug,
            action: u.entryId ? 'Приём' : 'Списание',
            value: '−' + fmt(u.amount + u.waste),
            desc: u.entryId
              ? u.waste
                ? `Включая ${fmt(u.waste)} ${s.drug.unit} остатка ампулы`
                : 'По записи в календаре'
              : (db.disposals.find((x) => x.id === u.disposalId)?.note ?? ''),
            batch: s.balances.find((b) => b.lot.id === u.lotId)!,
            disposalId: u.disposalId ?? '',
          })),
        ])
        .sort(latestFirst),
    [list, db],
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

function CalculatorModal({ drugId }: { drugId: string }) {
  const { at, stocks, open } = useApp()
  const s = stocks.find((s) => s.drug.id === drugId)!
  const ref = s.pending[0]?.amount ? s.pending[0] : s.latest
  const [amount, setAmount] = useState(inputNum(ref?.amount)),
    [interval, setInterval] = useState(''),
    [from, setFrom] = useState(s.pending[0]?.date ?? at)
  const n = parseNumber(amount)
  const i = parseNumber(interval)
  const validInterval = interval === '' || (i != null && i >= 1 && i <= 366 && Number.isInteger(i))
  const result = useMemo(
    () =>
      n != null && n > 0 && n <= 1e9 && validInterval && validDay(from) && from >= at
        ? scenario(s.balances, n, from, i)
        : null,
    [s, n, from, at, i, validInterval],
  )
  return (
    <Modal
      title="На сколько хватит"
      sub={s.drug.name + ' · ' + s.physical + ' · ' + fmt(s.total) + ' ' + s.drug.unit}
    >
      <div className="modalContent stack">
        <div>
          <h3>По вашему расписанию</h3>
          <Forecast s={s} />
        </div>
        <div className="divider" />
        <div>
          <h3>Пробный расчёт</h3>
          <small>
            Поля ниже не меняют план и запас.{' '}
            {ref && n === ref.amount ? 'Количество взято из записи за ' + fullDate(ref.date) + '.' : ''}
          </small>
        </div>
        <div className="formGrid">
          <Field label="Расход за приём">
            <Num value={amount} onValue={setAmount} suffix={s.drug.unit} placeholder="Укажите расход" />
          </Field>
          <Field label="Интервал, дней">
            <input
              type="number"
              min="1"
              max="366"
              placeholder="Для расчёта даты"
              value={interval}
              onChange={(e) => setInterval(e.target.value)}
            />
          </Field>
          <DateField label="Первый приём" value={from} min={at} onValue={setFrom} />
          <div className="calcResult" aria-live="polite">
            {result ? (
              <>
                <b>
                  {result.limited ? '≥ ' : ''}
                  {fmt(result.count)} {intakeLabel(result.count)}
                </b>
                <small>
                  {result.last
                    ? 'По ' + localDate(result.last)
                    : result.count > 0
                      ? 'Без учёта интервала'
                      : 'Меньше одного приёма'}
                </small>
                {result.last && <small>Дней от начала · {daysApart(from, result.last) + 1}</small>}
              </>
            ) : (
              <small>Проверьте расход, дату и интервал от 1 до 366 дней.</small>
            )}
          </div>
        </div>
        {result && n != null && (
          <div className="calcBreakdown">
            {s.visible
              .filter((b) => b.left.gt(0))
              .map((b) => {
                const single = scenario([b], n, from)
                return (
                  <div key={b.lot.id}>
                    <span>
                      {kindTitle[b.pack.kind]} · {balanceText(b)}
                    </span>
                    <b>
                      {single?.limited ? '≥ ' : ''}
                      {single?.count} {intakeLabel(single?.count ?? 0)}
                    </b>
                  </div>
                )
              })}
            {result.waste > 0 && (
              <div>
                <span>Остатки одноразовых ампул</span>
                <b>
                  {fmt(result.waste)} {s.drug.unit}
                </b>
              </div>
            )}
          </div>
        )}
        <small>
          Партии по отдельности показаны на дату начала. Общий расчёт учитывает сроки годности по датам и
          целые ампулы. Это оценка расхода, без подбора дозы.
        </small>
      </div>
      <div className="modalFoot">
        <Button onClick={() => open(null)}>Закрыть</Button>
        <Button
          variant="primary"
          onClick={() => open({ type: 'entry', date: validDay(from) ? from : at, drugId, repeat: true })}
        >
          <CalendarPlus size={16} />К расписанию
        </Button>
      </div>
    </Modal>
  )
}

function DrugModal({ drug }: { drug?: Drug }) {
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
type PackDraft = { name: string; kind: Kind; size: string; strength: string }
const emptyPack = (d: Drug, p?: Pack): PackDraft => ({
  name: p?.name ?? '',
  kind: p?.kind ?? (d.form === 'injection' ? 'vial' : d.form === 'tablet' ? 'tablet' : 'piece'),
  size: inputNum(p?.size),
  strength: inputNum(p?.strength ?? (d.unit === 'мл' || d.unit === 'шт' ? 1 : null)),
})
function packFrom(d: Drug, draft: PackDraft, p?: Pack): Pack {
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
function PackFields({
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
function rejectEqual(db: Db, p: Pack) {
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
function PackModal({ drugId, pack }: { drugId: string; pack?: Pack }) {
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

function LotModal({ drugId, lot }: { drugId?: string; lot?: Lot }) {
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

function DisposeModal({ lot }: { lot: Lot }) {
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
