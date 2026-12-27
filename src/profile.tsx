import { useEffect, useLayoutEffect, useState, type FormEvent, type RefObject } from 'react'
import {
  ArrowRight,
  Check,
  ChevronRight,
  CircleUserRound,
  KeyRound,
  ListFilter,
  LoaderCircle,
  Mail,
  Phone,
  Settings2,
  ShieldCheck,
  Trash2,
  UserRound,
} from 'lucide-react'
import { blankProfile, profileSchema, type Profile, type Versioned } from '../shared/preferences'
import {
  Button,
  Field,
  Head,
  Hint,
  message,
  remote,
  api,
  signedIn,
  sessionContext,
  useApp,
  useConfirm,
} from './core'
import { usePreferences } from './preferences'

type FieldKey = keyof Profile
type Account = {
  login: string
  owner: boolean
  recovery: boolean
  mailEnabled: boolean
  verifiedEmail: string | null
}
function AccessPanel() {
  const [account, setAccount] = useState<Account>()
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    api<Account>('account')
      .then((result) => {
        if (active) setAccount(result)
      })
      .catch((e) => {
        if (active) setError(message(e))
      })
    return () => {
      active = false
    }
  }, [])
  return (
    <section className="panel profileShortcuts accountPanel">
      <h2>Вход и безопасность</h2>
      {error ? (
        <Hint tone="warn">{error}</Hint>
      ) : !account ? (
        <small>Загрузка…</small>
      ) : (
        <>
          <div className="accountId">
            <span>Логин</span>
            <strong>{account.login}</strong>
          </div>
          <small>Контактная почта в профиле не меняет логин.</small>
          {account.mailEnabled && (
            <a href="/auth/email" className="mailAccess">
              <Mail size={19} />
              <span>
                Почта для входа
                <small>{account.verifiedEmail || 'Подтвердите адрес для восстановления пароля'}</small>
                {account.verifiedEmail && (
                  <span className="mailStatus">
                    <Check size={14} />
                    Подтверждена
                  </span>
                )}
              </span>
              <ChevronRight size={17} />
            </a>
          )}
          <a href="/auth/rename">
            <UserRound size={19} />
            <span>Изменить логин</span>
            <ChevronRight size={17} />
          </a>
          <a href="/auth/recovery">
            <KeyRound size={19} />
            <span>
              {account.recovery ? 'Обновить резервный код' : 'Создать резервный код'}
              <small>Для восстановления пароля без почты</small>
            </span>
            <ChevronRight size={17} />
          </a>
        </>
      )}
    </section>
  )
}
type ProfileProps = {
  source: Versioned<Profile>
  save: (value: Profile, rev: number) => Promise<Versioned<Profile>>
  busy: boolean
  dirty: RefObject<boolean>
}
function ProfileForm({ source, save, busy, dirty }: ProfileProps) {
  const { at, toast, nav, close } = useApp()
  const confirm = useConfirm()
  const [form, setForm] = useState(source.value)
  const [error, setError] = useState('')
  const [invalid, setInvalid] = useState<FieldKey | null>(null)
  const modified = (Object.keys(form) as FieldKey[]).some((k) => form[k] !== source.value[k])
  const hasSaved = Object.values(source.value).some(Boolean)
  const name = [form.lastName, form.firstName, form.middleName]
    .map((s) => s.trim())
    .filter(Boolean)
    .join(' ')
  const initials = [form.firstName, form.lastName]
    .map((s) => Array.from(s.trim())[0] || '')
    .join('')
    .toLocaleUpperCase('ru')
  useLayoutEffect(() => {
    if (!modified) return
    dirty.current = true
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => {
      dirty.current = false
      window.removeEventListener('beforeunload', warn)
    }
  }, [modified, dirty])

  const bind = (key: FieldKey) => ({
    value: form[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
      setForm((prev) => ({ ...prev, [key]: e.target.value }))
      setInvalid(null)
      setError('')
    },
    'aria-invalid': invalid === key,
    'aria-describedby': invalid === key ? 'profileError' : undefined,
    id: 'profile-' + key,
    autoComplete: 'off',
    disabled: busy,
  })
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy || !modified) return
    const result = profileSchema.safeParse(form)
    if (!result.success) {
      const issue = result.error.issues[0]
      const key = issue.path[0] as FieldKey
      setError(issue.message)
      setInvalid(key)
      document.getElementById('profile-' + key)?.focus()
      return
    }
    try {
      setError('')
      const updated = await save(result.data, source.rev)
      setForm(updated.value)
      toast('Профиль сохранён')
    } catch (err) {
      setError(message(err))
    }
  }
  const clear = () =>
    confirm(
      'Очистить профиль?',
      'Имя, дата рождения, почта и телефон будут удалены. Записи, анализы, настройки обзора и пароль сохранятся.',
      async () => {
        await save(blankProfile, source.rev)
        setForm(blankProfile)
        setError('')
        setInvalid(null)
        close()
        toast('Профиль очищен')
      },
      'Очистить',
    )
  return (
    <div className="profileGrid">
      <form className="panel profileForm" autoComplete="off" noValidate onSubmit={submit}>
        <div className="profileIntro">
          <span className="profileAvatar" aria-hidden="true">
            {initials || <UserRound size={30} />}
          </span>
          <div>
            <h2>{name || 'Личные данные'}</h2>
            <small>
              {modified
                ? 'Есть несохранённые изменения'
                : hasSaved
                  ? 'Данные сохранены'
                  : 'Все поля необязательны'}
            </small>
          </div>
        </div>
        <div className="profileFields">
          <Field label="Фамилия">
            <input {...bind('lastName')} maxLength={100} placeholder="Фамилия" />
          </Field>
          <Field label="Имя">
            <input {...bind('firstName')} maxLength={100} placeholder="Имя" />
          </Field>
          <Field label="Отчество">
            <input {...bind('middleName')} maxLength={100} placeholder="Если есть" />
          </Field>
          <Field label="Дата рождения">
            <input {...bind('birthDate')} type="date" min="1900-01-01" max={at} />
          </Field>
        </div>
        <h3>Контакты</h3>
        <div className="profileFields">
          <Field label="Электронная почта">
            <span className="profileInput">
              <Mail size={17} />
              <input {...bind('email')} type="email" placeholder="name@example.org" maxLength={254} />
            </span>
          </Field>
          <Field label="Телефон">
            <span className="profileInput">
              <Phone size={17} />
              <input {...bind('phone')} type="tel" maxLength={32} placeholder="С кодом страны" />
            </span>
          </Field>
        </div>
        <small>
          Контактные данные используются только в профиле. Они не меняют настройки входа и восстановления
          пароля.
        </small>
        {!!error && (
          <div id="profileError" role="alert">
            <Hint tone="warn">{error}</Hint>
          </div>
        )}
        <div className="profileActions">
          {hasSaved && (
            <button type="button" className="textDanger" disabled={busy} onClick={clear}>
              <Trash2 size={16} />
              Очистить профиль
            </button>
          )}
          <div className="actions">
            {modified && (
              <Button
                disabled={busy}
                onClick={() => {
                  setForm(source.value)
                  setError('')
                  setInvalid(null)
                }}
              >
                Отменить
              </Button>
            )}
            <Button type="submit" variant="primary" disabled={!modified || busy}>
              {busy ? <LoaderCircle className="spin" size={17} /> : <Check size={18} />}Сохранить
            </Button>
          </div>
        </div>
      </form>
      <div className="profileSide">
        {sessionContext && <AccessPanel />}
        <section className="panel profileShortcuts">
          <h2>Главный экран</h2>
          <button type="button" onClick={() => nav('home/indicators')}>
            <ListFilter size={19} />
            <span>
              Показатели анализов<small>Выбрать и изменить порядок</small>
            </span>
            <ChevronRight size={17} />
          </button>
          <button type="button" onClick={() => nav('home/layout')}>
            <Settings2 size={19} />
            <span>
              Настроить обзор<small>Оценка, запасы и дневник</small>
            </span>
            <ChevronRight size={17} />
          </button>
        </section>
        <section className="panel profilePrivacy">
          <h3>
            <ShieldCheck size={19} />
            Хранение данных
          </h3>
          <p>
            {remote
              ? 'Профиль доступен после входа в этот журнал. На других устройствах откройте тот же сайт.'
              : 'Профиль хранится на этом компьютере. С отдельной копией сайта данные не синхронизируются.'}
          </p>
          <p>
            Профиль и выбор показателей хранятся отдельно от журнала. Они не входят в выгрузку записей или
            резервную копию журнала.
          </p>
          <button type="button" className="link" onClick={() => nav('data')}>
            Управление данными
            <ArrowRight size={15} />
          </button>
        </section>
      </div>
    </div>
  )
}
export function ProfilePage({ dirty }: { dirty: RefObject<boolean> }) {
  const { snapshot, problem, busy, save, reload } = usePreferences('profile')
  return (
    <>
      <Head title="Профиль" sub="Личные данные и настройки журнала">
        {signedIn && (
          <a className="btn secondary" href="/auth/password">
            <KeyRound size={17} />
            Сменить пароль
          </a>
        )}
      </Head>
      {snapshot ? (
        <ProfileForm dirty={dirty} source={snapshot} busy={busy} save={save} />
      ) : problem ? (
        <div className="panel stack">
          <Hint tone="warn">{problem}</Hint>
          <Button onClick={reload}>Повторить</Button>
        </div>
      ) : (
        <div className="panel inlineInfo">
          <CircleUserRound size={20} />
          Открываю профиль…
        </div>
      )}
    </>
  )
}
