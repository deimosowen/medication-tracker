import { journalName, namespace } from './instance'
import { journalMoment } from '../shared/dates'
import { useState } from 'react'
import {
  ArchiveRestore,
  ArrowUpRight,
  CalendarDays,
  Database,
  Download,
  Edit3,
  FileSpreadsheet,
  FileUp,
  HeartPulse,
  Info,
  LockKeyhole,
  Printer,
  Scale,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react'
import type { RestoreCandidate, SheetPreview } from '../shared/contracts'
import { type Note, formTitle, plural, titles, uid } from '../shared/model'
import { compareDates, fullDate, latestFirst, localDate, plusDays } from '../shared/dates'
import { groupLabs, refText, labFlagTitle, flagOf, outside } from '../shared/labs'
import {
  Add,
  Button,
  CheckField,
  DateField,
  DrugSelect,
  Empty,
  Field,
  Form,
  Head,
  Hint,
  IconButton,
  Modal,
  NoteField,
  Num,
  Remove,
  Segmented,
  api,
  fmt,
  inputNum,
  message,
  numeric,
  remote,
  ownerAccess,
  signedIn,
  timeStamp,
  useApp,
  useConfirm,
  type ModalState,
} from './core'
import { LineChart } from './charts'
import { InvitroLoginButton } from './analysis'

function download(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}
export function csv(rows: unknown[][]) {
  const cell = (x: unknown) => {
    let s = typeof x === 'number' ? String(x).replace('.', ',') : String(x ?? '')
    if (typeof x !== 'number' && /^[\s\r\n\t]*[=+\-@]/.test(s)) s = "'" + s
    return '"' + s.replaceAll('"', '""') + '"'
  }
  return '\uFEFF' + rows.map((row) => row.map(cell).join(';')).join('\r\n')
}
export function NoteModal({ data }: { data: Extract<ModalState, { type: 'note' }> }) {
  const { at, save } = useApp()
  const confirm = useConfirm()
  const old = data.note
  const [date, setDate] = useState(old?.date ?? data.date ?? at),
    [time, setTime] = useState(old?.time ?? journalMoment().time)
  const [note, setNote] = useState(old?.note ?? '')
  const [v, setV] = useState({
    weight: inputNum(old?.weight),
    sys: inputNum(old?.sys),
    dia: inputNum(old?.dia),
    pulse: inputNum(old?.pulse),
  })
  const submit = () => {
    const row: Note = {
      id: old?.id ?? uid(),
      date,
      time,
      note,
      weight: numeric(v.weight, 'empty'),
      sys: numeric(v.sys, 'empty'),
      dia: numeric(v.dia, 'empty'),
      pulse: numeric(v.pulse, 'empty'),
    }
    return save({ put: { notes: [row] } }, 'Дневник обновлён')
  }
  return (
    <Modal
      title={old ? 'Изменить измерение' : 'Запись в дневник'}
      sub="Заполняйте только те поля, которые нужны"
    >
      <Form
        onSave={submit}
        side={
          old && (
            <Remove
              onRemove={() =>
                confirm('Удалить запись?', fullDate(date), () =>
                  save({ remove: { notes: [old.id] } }, 'Запись удалена'),
                )
              }
            />
          )
        }
      >
        <div className="formGrid">
          <DateField value={date} max={at} onValue={setDate} />
          <Field label="Время">
            <input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          </Field>
          {(
            [
              ['sys', 'Верхнее давление', 'мм рт. ст.'],
              ['dia', 'Нижнее давление', 'мм рт. ст.'],
              ['pulse', 'Пульс', 'уд/мин'],
              ['weight', 'Вес', 'кг'],
            ] as const
          ).map(([k, label, unit]) => (
            <Field key={k} label={label}>
              <Num value={v[k]} suffix={unit} onValue={(n) => setV({ ...v, [k]: n })} />
            </Field>
          ))}
          <NoteField label="Самочувствие" value={note} onValue={setNote} />
        </div>
      </Form>
    </Modal>
  )
}
export function Diary() {
  const { db, open, nav } = useApp()
  const [field, setField] = useState<'weight' | 'sys' | 'dia' | 'pulse'>('weight')
  const list = [...db.notes].sort(latestFirst)
  const points = [...list]
    .reverse()
    .flatMap((n) =>
      n[field] != null ? [{ id: n.id, date: n.date, value: n[field]!, label: fmt(n[field]) }] : [],
    )
  const unit = field === 'weight' ? 'кг' : field === 'pulse' ? 'уд/мин' : 'мм рт. ст.'
  return (
    <>
      <Head title="Дневник" sub="Самочувствие, давление, пульс и вес">
        <Add onClick={() => open({ type: 'note' })}>Добавить запись</Add>
      </Head>
      {list.length ? (
        <>
          <section className="panel">
            <div className="sectionTitle">
              <h2>Динамика</h2>
              <Segmented
                label="Показатель"
                items={[
                  ['weight', 'Вес'],
                  ['sys', 'Верхнее АД'],
                  ['dia', 'Нижнее АД'],
                  ['pulse', 'Пульс'],
                ]}
                value={field}
                onValue={setField}
              />
            </div>
            {points.length > 0 && (
              <div className="valueBig">
                <b>
                  {points.at(-1)?.label} {unit}
                </b>
              </div>
            )}
            <LineChart points={points} unit={unit} />
          </section>
          <section className="panel">
            <h2>Все записи</h2>
            {list.map((n) => (
              <div key={n.id} className="diaryRow">
                <button className="link" onClick={() => nav('calendar/' + n.date)}>
                  <CalendarDays size={16} />
                  {fullDate(n.date)} {n.time}
                </button>
                <div className="grow">
                  <div className="actions">
                    {n.sys && (
                      <span>
                        <HeartPulse size={15} /> {fmt(n.sys)}/{fmt(n.dia)} мм рт. ст.
                      </span>
                    )}
                    {n.pulse && (
                      <span>
                        <TrendingUp size={15} /> {fmt(n.pulse)} уд/мин
                      </span>
                    )}
                    {n.weight && (
                      <span>
                        <Scale size={15} /> {fmt(n.weight)} кг
                      </span>
                    )}
                  </div>
                  <p>{n.note}</p>
                </div>
                <IconButton title="Изменить запись" onClick={() => open({ type: 'note', note: n })}>
                  <Edit3 size={17} />
                </IconButton>
              </div>
            ))}
          </section>
        </>
      ) : (
        <section className="panel">
          <Empty
            title="Как самочувствие сегодня?"
            sub="После первого измерения здесь появится история. Заметки будут видны и в календаре."
            icon={<HeartPulse />}
          >
            <Add onClick={() => open({ type: 'note' })}>Создать первую запись</Add>
          </Empty>
        </section>
      )}
    </>
  )
}

function isRestoreCandidate(input: unknown): input is RestoreCandidate {
  return (
    typeof input === 'object' &&
    input !== null &&
    'schema' in input &&
    input.schema === 1 &&
    'entries' in input &&
    Array.isArray(input.entries) &&
    'labs' in input &&
    Array.isArray(input.labs)
  )
}
export function DataScreen() {
  const { db, at, status, sync, accept, open } = useApp()
  const confirm = useConfirm()
  const [error, setError] = useState(''),
    [file, setFile] = useState<File | null>(null),
    [busy, setBusy] = useState(false),
    [preview, setPreview] = useState<SheetPreview | null>(null)
  const [revision, setRevision] = useState(db.rev)
  const inspect = async (f?: File) => {
    if (!f) return
    setBusy(true)
    setError('')
    setFile(f)
    setPreview(null)
    setRevision(db.rev)
    try {
      if (f.size > 8 * 1024 * 1024) throw Error('Максимальный размер файла — 8 МБ')
      const data = await api('sheet', { file: f, rev: db.rev })
      setPreview(data)
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  const apply = async () => {
    if (!file || busy) return
    setBusy(true)
    try {
      const data = await api('sheet?save=yes', { file, rev: revision })
      accept(data, 'Данные таблицы добавлены')
      setFile(null)
      setPreview(null)
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  const restore = async (f?: File) => {
    if (!f) return
    setError('')
    try {
      if (f.size > 40 * 1024 * 1024) throw Error('Слишком большая копия')
      const body: unknown = JSON.parse(await f.text())
      if (!isRestoreCandidate(body)) throw Error('Файл не является копией «' + journalName + '»')
      confirm(
        'Восстановить из копии?',
        `В копии ${body.entries.length} записей о приёмах и ${body.labs.length} результатов. ` +
          'Данные из файла полностью заменят записи в вашем журнале. Перед заменой приложение сохранит резервную копию.',
        async () => {
          const data = await api('restore', { body, rev: db.rev })
          accept(data, 'Копия восстановлена')
          setPreview(null)
        },
        'Восстановить',
      )
    } catch (e) {
      setError(e instanceof SyntaxError ? 'Не удалось прочитать JSON' : message(e))
    }
  }
  return (
    <>
      <Head
        title="Данные"
        sub={
          remote
            ? 'Журнал на сайте и приложение на компьютере не синхронизируются автоматически.'
            : 'Загрузка, резервные копии и хранение на компьютере'
        }
      >
        {signedIn && (
          <a className="btn secondary" href="/auth/password">
            <LockKeyhole size={17} />
            Сменить пароль
          </a>
        )}
        <Button
          variant="primary"
          onClick={() => download(`${namespace}-${at}.json`, JSON.stringify(db), 'application/json')}
        >
          <Download size={17} />
          Скачать копию
        </Button>
      </Head>
      {error && <Hint tone="warn">{error}</Hint>}
      <section className="panel">
        <div className="sectionTitle">
          <div className="inlineInfo">
            <span className="flaskIcon">
              <FileSpreadsheet size={22} />
            </span>
            <div>
              <h2>Таблица приёмов</h2>
              <small>Последний импорт · {timeStamp(db.lastImport)}</small>
            </div>
          </div>
          <label className="btn secondary">
            <FileUp size={17} />
            {busy ? 'Проверяю…' : 'Выбрать XLSX'}
            <input
              hidden
              disabled={busy}
              type="file"
              accept=".xlsx"
              onChange={(e) => {
                void inspect(e.target.files?.[0])
                e.target.value = ''
              }}
            />
          </label>
        </div>
        <p className="desc">
          Скачайте свой лист в формате Excel и выберите файл. Первая колонка — «Дата», затем препараты и
          «Анализы». Новые строки добавятся после проверки. Существующие отметки и списания сохранятся.
        </p>
        {preview && (
          <div className="previewBox">
            <b>
              {file?.name} · {preview.dates} {plural(preview.dates, ['дата', 'даты', 'дат'])}
            </b>
            <p>
              Новых записей о приёмах — {preview.entries}, дат анализов — {preview.visits}. Уже учтено —{' '}
              {preview.skipped}.
            </p>
            {preview.drugs.length > 0 && <p>Новые препараты · {preview.drugs.join(', ')}</p>}
            {preview.samples.map((r, i) => (
              <div className="summaryLine" key={i}>
                <span>
                  {fullDate(r.date)} · {r.name}
                </span>
                <b>{r.source}</b>
              </div>
            ))}
            {[...preview.conflicts, ...preview.unrecognized].length > 0 && (
              <Hint tone="warn">
                Эти ячейки не будут добавлены. Исправьте их в файле или внесите отдельно.
                {[...preview.conflicts, ...preview.unrecognized].map((s, i) => (
                  <small key={i}>{s}</small>
                ))}
              </Hint>
            )}
            <div className="actions">
              <Button
                disabled={busy || (!preview.entries && !preview.visits)}
                variant="primary"
                onClick={() => void apply()}
              >
                Добавить новые записи
              </Button>
              <Button disabled={busy} onClick={() => setPreview(null)}>
                Закрыть
              </Button>
            </div>
          </div>
        )}
      </section>
      <section className="panel">
        <div className="sectionTitle">
          <div className="inlineInfo">
            <span className="flaskIcon">
              <ShieldCheck size={22} />
            </span>
            <div>
              <h2>{ownerAccess ? 'ИНВИТРО' : 'Анализы из PDF'}</h2>
              <small>
                {ownerAccess ? (
                  <>
                    {db.labs.filter((l) => l.origin === 'invitro').length} результатов ·{' '}
                    {timeStamp(db.lastSync)}
                  </>
                ) : (
                  'Проверьте распознанные значения перед сохранением.'
                )}
              </small>
            </div>
          </div>
          {ownerAccess && (
            <div className="actions">
              {remote && <InvitroLoginButton />}
              <Button onClick={() => void sync()}>
                {remote && status?.running ? 'Идёт загрузка…' : 'Обновить из кабинета'}
                <ArrowUpRight size={16} />
              </Button>
            </div>
          )}
        </div>
        {ownerAccess && !remote && (
          <p className="desc">
            Обновление запускается по кнопке. Вход сохраняется в отдельном профиле браузера на этом ПК.{' '}
            {status?.docker
              ? status.ready
                ? 'Помощник Windows подключён.'
                : 'Для окна входа запустите start.bat.'
              : ''}
          </p>
        )}
        <Button className="compact" onClick={() => open({ type: 'pdf' })}>
          Загрузить бланк PDF
        </Button>
      </section>
      <section className="panel">
        <div className="sectionTitle">
          <div className="inlineInfo">
            <span className="flaskIcon">
              <Database size={22} />
            </span>
            <h2>Резервная копия</h2>
          </div>
          <label className="btn secondary">
            <ArchiveRestore size={17} />
            Восстановить
            <input
              type="file"
              accept=".json"
              hidden
              onChange={(e) => {
                void restore(e.target.files?.[0])
                e.target.value = ''
              }}
            />
          </label>
        </div>
        <p className="desc">
          В копию JSON входят журнал, остатки, справочник, результаты и заметки. Профиль входа в неё не
          входит. Файл содержит личные данные в открытом виде.
        </p>
        {signedIn && (
          <p className="desc">
            Восстановление затронет только ваш журнал. Контакты и настройки главного экрана останутся
            прежними.
          </p>
        )}
      </section>
    </>
  )
}
export function Report() {
  const { db, at, byId, stocks } = useApp()
  const [from, setFrom] = useState(plusDays(at, -29)),
    [to, setTo] = useState(at)
  const [filter, setFilter] = useState(''),
    [plan, setPlan] = useState(false),
    [diary, setDiary] = useState(true),
    [labsOn, setLabs] = useState(true)
  const valid = !!from && !!to && from <= to
  const range = (r: { date: string }) => valid && r.date >= from && r.date <= to
  const events = db.entries
    .filter((r) => range(r) && (!filter || r.drugId === filter) && (plan || r.state !== 'planned'))
    .sort(compareDates)
  const labs = labsOn ? db.labs.filter(range).sort(compareDates) : []
  const notes = diary ? db.notes.filter(range).sort(compareDates) : []
  const outcomes = groupLabs(labs)
  const exportCsv = (kind: 'entries' | 'labs' | 'stock' | 'notes') => {
    let rows: unknown[][]
    if (kind === 'entries')
      rows = [
        [
          'Дата',
          'Время',
          'Препарат',
          'Форма',
          'Количество',
          'Единица',
          'Статус',
          'Списание',
          'Место',
          'Заметка',
          'Из таблицы',
        ],
        ...events.map((e) => {
          const d = byId.get(e.drugId)!
          return [
            e.date,
            e.time,
            d.name,
            formTitle[d.form],
            e.amount,
            d.unit,
            titles[e.state],
            e.debit ? 'Да' : 'Нет',
            e.site,
            e.note,
            e.source,
          ]
        }),
      ]
    else if (kind === 'labs')
      rows = [
        [
          'Дата',
          'Время',
          'Показатель',
          'Значение',
          'Единица',
          'Референс',
          'Статус',
          'Источник',
          'Комментарий',
        ],
        ...labs.map((l) => [
          l.date,
          l.time,
          l.name,
          l.value,
          l.unit,
          refText(l),
          labFlagTitle[flagOf(l)],
          l.origin,
          l.comment,
        ]),
      ]
    else if (kind === 'notes')
      rows = [
        ['Дата', 'Время', 'Верхнее', 'Нижнее', 'Пульс', 'Вес', 'Заметка'],
        ...notes.map((n) => [n.date, n.time, n.sys, n.dia, n.pulse, n.weight, n.note]),
      ]
    else
      rows = [
        ['На дату', 'Препарат', 'Физический остаток', 'Вещество', 'Единица'],
        ...stocks
          .filter((s) => s.balances.length)
          .map((s) => [at, s.drug.name, s.physical, s.total, s.drug.unit]),
      ]
    download(`${kind}-${at}.csv`, csv(rows), 'text/csv;charset=utf-8')
  }
  return (
    <>
      <Head title="Отчёты" sub="Выберите период и состав отчёта">
        <Button variant="primary" disabled={!valid} onClick={() => print()}>
          <Printer size={17} />
          Печать или PDF
        </Button>
      </Head>
      <section className="panel reportFilters">
        <div className="actions filters">
          <DateField label="С даты" value={from} onValue={setFrom} />
          <DateField label="По дату" value={to} onValue={setTo} />
          <Field label="Препарат">
            <DrugSelect all value={filter} onValue={setFilter} />
          </Field>
          <Button
            onClick={() => {
              setFrom(
                db.entries
                  .map((r) => r.date)
                  .concat(
                    db.labs.map((r) => r.date),
                    db.notes.map((r) => r.date),
                    at,
                  )
                  .sort()[0],
              )
              setTo(at)
            }}
          >
            С начала
          </Button>
        </div>
        <div className="actions">
          <CheckField value={plan} onValue={setPlan}>
            Включить план
          </CheckField>
          <CheckField value={labsOn} onValue={setLabs}>
            Анализы
          </CheckField>
          <CheckField value={diary} onValue={setDiary}>
            Дневник
          </CheckField>
        </div>
        {!valid && <Hint tone="warn">Проверьте границы периода.</Hint>}
        <div className="actions exportBtns">
          {(
            [
              ['entries', 'Приёмы', events.length],
              ['labs', 'Анализы', labs.length],
              ['notes', 'Дневник', notes.length],
              ['stock', 'Запасы на сегодня', stocks.length],
            ] as const
          ).map(([k, label, n]) => (
            <Button className="compact" key={k} disabled={!n} onClick={() => exportCsv(k)}>
              <Download size={15} />
              {label} · CSV
            </Button>
          ))}
        </div>
      </section>
      {valid && (
        <article className="panel report">
          <h2>Журнал приёмов</h2>
          <p>
            {localDate(from)} — {localDate(to)}
          </p>
          <div className="reportStats">
            {(['done', 'recorded', 'skipped', 'planned'] as const)
              .filter((k) => k !== 'planned' || plan)
              .map((k) => (
                <div key={k}>
                  <b>{events.filter((e) => e.state === k).length}</b>
                  <small>{titles[k]}</small>
                </div>
              ))}
          </div>
          {labsOn && (
            <>
              <h3>Последние значения за период</h3>
              {outcomes.length ? (
                <div className="tableWrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Дата</th>
                        <th>Показатель</th>
                        <th>Результат</th>
                        <th>Референс</th>
                        <th>Статус</th>
                      </tr>
                    </thead>
                    <tbody>
                      {outcomes.map(({ last: l }) => (
                        <tr key={l.id}>
                          <td>{fullDate(l.date)}</td>
                          <td>{l.name}</td>
                          <td className={outside(l) ? 'red' : ''}>
                            {l.value} {l.unit}
                          </td>
                          <td>{refText(l)}</td>
                          <td>{labFlagTitle[flagOf(l)]}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p>Анализов за период нет.</p>
              )}
              {labs.length > outcomes.length && (
                <p className="footInfo">
                  <Info size={15} />
                  Все {labs.length} результатов включены в выгрузку анализов CSV.
                </p>
              )}
            </>
          )}
          <h3>Записи о приёмах</h3>
          {events.length ? (
            <div className="tableWrap">
              <table>
                <thead>
                  <tr>
                    <th>Дата</th>
                    <th>Препарат</th>
                    <th>Количество</th>
                    <th>Статус</th>
                    <th>Заметка</th>
                  </tr>
                </thead>
                <tbody>
                  {events.map((e) => (
                    <tr key={e.id}>
                      <td>
                        {fullDate(e.date)} {e.time}
                      </td>
                      <td>{byId.get(e.drugId)?.name}</td>
                      <td>{e.amount ? fmt(e.amount) + ' ' + byId.get(e.drugId)?.unit : 'Не указано'}</td>
                      <td>{titles[e.state]}</td>
                      <td>{[e.site, e.note].filter(Boolean).join(' · ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p>Записей за период нет.</p>
          )}
          {diary && notes.length > 0 && (
            <>
              <h3>Дневник</h3>
              {notes.map((n) => (
                <p key={n.id}>
                  {[
                    fullDate(n.date),
                    n.time,
                    n.weight && fmt(n.weight) + ' кг',
                    n.pulse && n.pulse + ' уд/мин',
                    n.sys && n.sys + '/' + n.dia + ' мм рт. ст.',
                    n.note,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              ))}
            </>
          )}
        </article>
      )}
    </>
  )
}
