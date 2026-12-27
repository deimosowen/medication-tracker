import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type FormEvent,
  type ComponentProps,
} from 'react'
import {
  Check,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Ellipsis,
  LoaderCircle,
  MoreHorizontal,
  Pill,
  Plus,
  SlidersHorizontal,
  Syringe,
  X,
} from 'lucide-react'
import {
  type Change,
  type Db,
  type Drug,
  type Entry,
  type Lab,
  type Lot,
  type Note,
  type Pack,
  type Visit,
  amountText,
  parseNumber,
} from '../shared/model'
import { type StockInfo } from '../shared/stock'
import { type Indicator } from '../shared/labs'
import { today } from '../shared/dates'

export const remote =
  typeof document !== 'undefined' && !!document.querySelector('meta[name="medlog-remote"]')
const meta = (name: string) =>
  typeof document === 'undefined'
    ? ''
    : (document.querySelector<HTMLMetaElement>('meta[name="' + name + '"]')?.content ?? '')
export const sessionContext = meta('journal-context')
export const signedIn = remote || !!sessionContext
export const ownerAccess = sessionContext ? meta('journal-role') === 'owner' : true
const scope = meta('journal-scope')
export const browserKey = (name: string) => (scope ? name + '-' + scope : name)
const refreshSession = () => {
  document.documentElement.style.visibility = 'hidden'
  location.replace('/')
}
if (signedIn) {
  // Only an opaque page marker is shared. The session cookie stays HttpOnly.
  const marker = 'medlog-active'
  if (sessionContext) {
    try {
      localStorage.setItem(marker, sessionContext)
    } catch {}
  }
  window.addEventListener('pagehide', (event) => {
    if (event.persisted) document.documentElement.style.visibility = 'hidden'
  })
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) refreshSession()
  })
  window.addEventListener('storage', (event) => {
    if (event.key === 'medlog-logout' || (event.key === marker && event.newValue !== sessionContext))
      refreshSession()
  })
}
export function logout() {
  if (!signedIn) return
  const form = document.createElement('form')
  form.method = 'post'
  form.action = '/auth/logout'
  if (sessionContext) {
    const context = document.createElement('input')
    context.type = 'hidden'
    context.name = 'context'
    context.value = sessionContext
    form.append(context)
  }
  document.body.append(form)
  form.submit()
}

export const colors = [
  '#3568ec',
  '#008e79',
  '#8661cf',
  '#d97732',
  '#c15372',
  '#1584ad',
  '#56648f',
  '#9a7037',
  '#777e30',
  '#b65c98',
]
export const accent = (d: Drug) => colors[d.color] ?? colors[0]
export const styleFor = (d: Drug) => ({ '--accent': accent(d) }) as React.CSSProperties
export const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ')
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
export function timeStamp(iso: string | null) {
  return iso
    ? new Date(iso).toLocaleString('ru-RU', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      })
    : 'Ещё нет обновлений'
}
export const fmt = (n: number | null) => amountText(n).replaceAll(' ', ' ')
export const inputNum = (v: number | null | undefined) => (v == null ? '' : String(v).replace('.', ','))
export function numeric(v: string, mode: 'positive' | 'empty' | 'zero' | 'any' = 'positive') {
  if (!v.trim() && (mode === 'empty' || mode === 'any')) return null
  const n = parseNumber(v)
  if (n == null || (mode !== 'any' && (n < 0 || (n === 0 && mode !== 'zero'))))
    throw Error('Проверьте количество. Используйте цифры и десятичную запятую.')
  if (Math.abs(n) > 1e9 || Math.abs(n * 1e6 - Math.round(n * 1e6)) > 0.00001)
    throw Error('Укажите число до миллиарда с точностью до шести знаков.')
  return n
}
export const positive = (s: string) => numeric(s)!
export const nonnegative = (s: string) => numeric(s, 'zero')!
export const message = (e: unknown) => (e instanceof Error ? e.message : 'Не удалось сохранить')
export async function api<T>(
  url: string,
  options: { body?: unknown; rev?: number; file?: File } = {},
): Promise<T> {
  const { body, rev, file } = options
  let response: Response
  try {
    response = await fetch('/api/' + url, {
      method: file || body !== undefined ? 'POST' : 'GET',
      cache: 'no-store',
      headers: {
        'X-Medlog': 'local',
        ...(sessionContext ? { 'X-Journal-Context': sessionContext } : {}),
        ...(rev != null ? { 'X-Revision': String(rev) } : {}),
        ...(!file && body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: file ?? (body === undefined ? undefined : JSON.stringify(body)),
    })
  } catch {
    throw Error(
      remote
        ? 'Нет связи с журналом. Проверьте подключение к интернету.'
        : 'Нет связи с приложением. Проверьте Docker или запустите start.bat.',
    )
  }
  if (signedIn && response.status === 401) {
    refreshSession()
    throw Error('Войдите снова.')
  }
  const result = await response.json().catch(() => null)
  if (!response.ok || !result) throw Error(result?.error || 'Не удалось получить данные')
  return result
}
export type ModalState =
  | {
      type: 'entry'
      entry?: Entry
      date?: string
      drugId?: string
      action?: 'done' | 'skip'
      repeat?: boolean
      presetId?: string
      copyIds?: string[]
      pickDay?: boolean
    }
  | { type: 'stock'; drugId?: string; lot?: Lot }
  | { type: 'drug'; drug?: Drug }
  | { type: 'pack'; drugId: string; pack?: Pack }
  | { type: 'dispose'; lot: Lot }
  | { type: 'calc'; drugId: string }
  | { type: 'lab'; lab?: Lab; date?: string; indicator?: Indicator }
  | { type: 'pdf' }
  | { type: 'visit'; visit?: Visit; date?: string }
  | { type: 'note'; note?: Note; date?: string }
  | { type: 'sync' }
  | { type: 'help' }
  | { type: 'find' }
  | { type: 'confirm'; title: string; description: string; submit: string; action: () => Promise<void> }
export type Status = {
  rev?: number
  running: boolean
  message: string
  error: string
  lastSync: string | null
  ready: boolean
  docker: boolean
  result: null | { added: number; updated: number; same: number; total: number }
}
export type Model = {
  db: Db
  day: string
  setDay: (s: string) => void
  nav: (page: string) => void
  page: string
  sub: string
  at: string
  byId: Map<string, Drug>
  stocks: StockInfo[]
  groups: Indicator[]
  status: Status | null
  open: (x: ModalState | null) => void
  close: () => void
  sync: () => Promise<void>
  cancel: () => Promise<void>
  save: (changes: Change, notification?: string, reverse?: Change) => Promise<void>
  accept: (data: Db, notification?: string) => void
  toast: (s: string) => void
  reload: () => Promise<void>
}
export const AppContext = createContext<Model>(null!)
export const useApp = () => useContext(AppContext)
export function DrugIcon({ drug, size = 42 }: { drug: Drug; size?: number }) {
  const Icon = drug.form === 'injection' ? Syringe : drug.form === 'tablet' ? Pill : Ellipsis
  return (
    <span className="drugIcon" style={{ ...styleFor(drug), width: size, height: size }}>
      <Icon size={size * 0.49} strokeWidth={1.9} />
    </span>
  )
}
export const Dot = ({ drug }: { drug: Drug }) => <i className="dot" style={{ background: accent(drug) }} />
export function IconButton({
  title,
  children,
  className,
  ...rest
}: ComponentProps<'button'> & { title: string }) {
  return (
    <button type="button" className={cx('iconBtn', className)} title={title} aria-label={title} {...rest}>
      {children}
    </button>
  )
}
export function Button({
  children,
  className,
  variant = 'secondary',
  ...rest
}: ComponentProps<'button'> & {
  variant?: 'primary' | 'secondary' | 'light' | 'danger' | 'plain' | 'success'
}) {
  return (
    <button type="button" className={cx('btn', variant, className)} {...rest}>
      {children}
    </button>
  )
}
export const Add = ({ children, ...props }: ComponentProps<typeof Button>) => (
  <Button variant="primary" {...props}>
    <Plus size={18} />
    {children}
  </Button>
)
export function Head({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <header className="pageHead">
      <div>
        <h1>{title}</h1>
        {sub && <div className="subtitle">{sub}</div>}
      </div>
      <div className="actions">{children}</div>
    </header>
  )
}
export function LinkButton({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button type="button" className="link" onClick={onClick}>
      {children}
      <ChevronRight size={16} />
    </button>
  )
}
export function Empty({
  title,
  sub,
  children,
  icon,
}: {
  title: string
  sub?: ReactNode
  children?: ReactNode
  icon?: ReactNode
}) {
  return (
    <div className="empty">
      {icon && <span className="emptyIcon">{icon}</span>}
      <strong>{title}</strong>
      {sub && <p>{sub}</p>}
      {children}
    </div>
  )
}
export function Hint({ children, tone = 'info' }: { children: ReactNode; tone?: 'warn' | 'info' | 'ok' }) {
  return (
    <div className={`hint ${tone}`}>
      {tone === 'ok' ? <CircleCheck size={17} /> : <CircleAlert size={17} />}
      <div>{children}</div>
    </div>
  )
}
export function Modal({
  title,
  sub,
  children,
  size = '',
  onClose,
}: {
  title: string
  sub?: ReactNode
  children: ReactNode
  size?: '' | 'wide' | 'small' | 'huge'
  onClose?: () => void
}) {
  const { close } = useApp()
  const ref = useRef<HTMLDialogElement>(null)
  const down = useRef(false)
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    const old = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      d.close()
      document.body.style.overflow = old
    }
  }, [])
  return (
    <dialog
      ref={ref}
      className={size}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        ;(onClose ?? close)()
      }}
      onPointerDown={(e) => {
        down.current = e.target === e.currentTarget
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && down.current) (onClose ?? close)()
      }}
    >
      <div className="modalBox">
        <div className="modalHead">
          <div>
            <h2>{title}</h2>
            {sub && <div className="muted">{sub}</div>}
          </div>
          <IconButton title="Закрыть" onClick={onClose ?? close}>
            <X size={20} />
          </IconButton>
        </div>
        {children}
      </div>
    </dialog>
  )
}
export function Form({
  children,
  onSave,
  submit = 'Сохранить',
  disabled,
  side,
  danger = false,
  after,
  cancel = 'Отмена',
  onCancel,
}: {
  children: ReactNode
  onSave: () => Promise<void> | void
  submit?: string
  side?: ReactNode
  danger?: boolean
  disabled?: boolean
  after?: ReactNode
  cancel?: string
  onCancel?: () => void
}) {
  const { close } = useApp()
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const handle = async (e: FormEvent) => {
    e.preventDefault()
    if (busy || disabled) return
    setBusy(true)
    setError('')
    try {
      await onSave()
    } catch (err) {
      setError(message(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className="modalForm" onSubmit={handle}>
      <div className="modalContent">{children}</div>
      {after}
      {error && (
        <div className="formError" role="alert">
          {error}
        </div>
      )}
      <div className="modalFoot">
        {side && <div className="leftActions">{side}</div>}
        <Button onClick={onCancel ?? close} disabled={busy}>
          {cancel}
        </Button>
        <Button type="submit" variant={danger ? 'danger' : 'primary'} disabled={busy || disabled}>
          {busy && <LoaderCircle className="spin" size={16} />}
          {submit}
        </Button>
      </div>
    </form>
  )
}
export function Field({
  label,
  hint,
  children,
  wide = false,
}: {
  label: ReactNode
  hint?: ReactNode
  children: ReactNode
  wide?: boolean
}) {
  return (
    <label className={cx('field', wide && 'wideField')}>
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  )
}
export function Num({
  value,
  onValue,
  suffix,
  ...rest
}: Omit<ComponentProps<'input'>, 'value' | 'onChange'> & {
  value: string
  onValue: (v: string) => void
  suffix?: string
}) {
  return (
    <span className="inputWith">
      <input
        inputMode="decimal"
        autoComplete="off"
        value={value}
        onChange={(e) => onValue(e.target.value)}
        {...rest}
      />
      {suffix && <span aria-hidden>{suffix}</span>}
    </span>
  )
}
export function DateField({
  value,
  onValue,
  label = 'Дата',
  max,
  min,
  required = true,
}: {
  value: string
  onValue: (s: string) => void
  label?: string
  max?: string
  min?: string
  required?: boolean
}) {
  return (
    <Field label={label}>
      <input
        type="date"
        min={min ?? '1900-01-01'}
        max={max ?? '2199-12-31'}
        value={value}
        required={required}
        onChange={(e) => onValue(e.target.value)}
      />
    </Field>
  )
}
export function CheckField({
  value,
  onValue,
  children,
}: {
  value: boolean
  onValue: (s: boolean) => void
  children: ReactNode
}) {
  return (
    <label className="check">
      <input type="checkbox" checked={value} onChange={(e) => onValue(e.target.checked)} />
      <span>{children}</span>
    </label>
  )
}
export function Segmented<T extends string>({
  items,
  value,
  onValue,
  label,
}: {
  items: [T, string][]
  value: T
  onValue: (s: T) => void
  label: string
}) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {items.map(([id, text]) => (
        <button type="button" key={id} aria-pressed={id === value} onClick={() => onValue(id)}>
          {text}
        </button>
      ))}
    </div>
  )
}
export function NoteField({
  value,
  onValue,
  label = 'Заметка',
}: {
  value: string
  onValue: (s: string) => void
  label?: string
}) {
  return (
    <Field label={label} wide>
      <textarea
        rows={2}
        maxLength={4000}
        placeholder="Необязательно"
        value={value}
        onChange={(e) => onValue(e.target.value)}
      />
    </Field>
  )
}
export function useConfirm() {
  const { open } = useApp()
  return (title: string, description: string, action: () => Promise<void>, submit = 'Удалить') =>
    open({ type: 'confirm', title, description, submit, action })
}
export function Confirm({ data }: { data: Extract<ModalState, { type: 'confirm' }> }) {
  return (
    <Modal title={data.title} size="small">
      <Form onSave={data.action} submit={data.submit} danger>
        <p>{data.description}</p>
      </Form>
    </Modal>
  )
}
export function Remove({ onRemove, label = 'Удалить' }: { onRemove: () => void; label?: string }) {
  return (
    <button className="textDanger" type="button" onClick={onRemove}>
      {label}
    </button>
  )
}
export function DrugSelect({
  value,
  onValue,
  all = false,
  aria = 'Препарат',
  only,
  placeholder = 'Выберите препарат',
}: {
  value: string
  onValue: (v: string) => void
  all?: boolean
  aria?: string
  only?: string[]
  placeholder?: string
}) {
  const { db } = useApp()
  const drugs = db.drugs
    .filter((d) => (!d.archived || d.id === value || all) && (!only || only.includes(d.id)))
    .sort((a, b) => a.name.localeCompare(b.name, 'ru'))
  return (
    <select value={value} required={!all} aria-label={aria} onChange={(e) => onValue(e.target.value)}>
      <option value="" disabled={!all}>
        {all ? 'Все препараты' : placeholder}
      </option>
      {drugs.map((d) => (
        <option key={d.id} value={d.id}>
          {d.name}
          {d.archived ? ' · архив' : ''}
        </option>
      ))}
    </select>
  )
}
export function CurrentDayButton() {
  const { setDay } = useApp()
  return (
    <Button className="compact" onClick={() => setDay(today())}>
      Сегодня
    </Button>
  )
}
export const EditMore = ({ action, title = 'Изменить' }: { action: () => void; title?: string }) => (
  <IconButton title={title} onClick={action}>
    <MoreHorizontal size={19} />
  </IconButton>
)
export function SettingsButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <Button onClick={onClick}>
      <SlidersHorizontal size={17} />
      {children}
    </Button>
  )
}
export const Selected = () => <Check size={15} strokeWidth={2.6} />
