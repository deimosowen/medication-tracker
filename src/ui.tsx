import { useEffect, useRef, useState, type ReactNode, type FormEvent, type ComponentProps } from 'react'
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
import { type Drug } from '../shared/model'
import { today } from '../shared/dates'
import { accent, styleFor, cx, message } from './format'
import { useApp, type ModalState } from './app-model'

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
  const { close, saving } = useApp()
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const handle = async (e: FormEvent) => {
    e.preventDefault()
    if (busy || saving || disabled) return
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
        <Button type="submit" variant={danger ? 'danger' : 'primary'} disabled={busy || saving || disabled}>
          {(busy || saving) && <LoaderCircle className="spin" size={16} />}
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
export function Confirm({ data }: { data: Extract<ModalState, { type: 'confirm' }> }) {
  const { close } = useApp()
  const confirm = async () => {
    await data.action()
    close()
  }
  return (
    <Modal title={data.title} size="small">
      <Form onSave={confirm} submit={data.submit} danger>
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
