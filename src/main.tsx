import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowRight,
  BookOpen,
  CalendarDays,
  ChartNoAxesCombined,
  ChartSpline,
  Check,
  ChevronRight,
  Database,
  FlaskConical,
  HeartPulse,
  HelpCircle,
  LayoutGrid,
  LoaderCircle,
  LockKeyhole,
  LogOut,
  Menu,
  Package,
  Plus,
  RefreshCw,
  Search,
  UserRound,
  X,
} from 'lucide-react'
import { type Change, type Db } from '../shared/model'
import { today, validDay } from '../shared/dates'
import { groupLabs } from '../shared/labs'
import { stockInfo } from '../shared/stock'
import {
  AppContext,
  Button,
  Confirm,
  Hint,
  IconButton,
  Modal,
  api,
  cx,
  logout,
  message,
  remote,
  signedIn,
  ownerAccess,
  timeStamp,
  useApp,
  type ModalState,
  type Model,
  type Status,
} from './core'
import { Calendar, EntryModal } from './schedule'
import { Home } from './overview'
import { ProfilePage } from './profile'
import { Finder } from './finder'
import { Catalog, Inventory, StockModals } from './inventory'
import { Analysis, InvitroLoginButton, LabModals } from './analysis'
import { DataScreen, Diary, NoteModal, Report } from './records'
import { InvitroLogin } from './invitro'
import './style.css'
import './components.css'
import './mobile.css'
import './planner.css'
import './remote.css'
import { Insights } from './insights'
import './workspace.css'
import './overview.css'
import './preferences.css'

const menu = [
  { id: 'home', icon: LayoutGrid, label: 'Обзор' },
  { id: 'calendar', icon: CalendarDays, label: 'Календарь' },
  { id: 'stock', icon: Package, label: 'Запасы' },
  { id: 'labs', icon: FlaskConical, label: 'Анализы' },
  { id: 'insights', icon: ChartSpline, label: 'Аналитика' },
  { id: 'diary', icon: HeartPulse, label: 'Дневник' },
  { id: 'report', icon: ChartNoAxesCombined, label: 'Отчёты' },
  { id: 'catalog', icon: BookOpen, label: 'Справочник' },
  { id: 'data', icon: Database, label: 'Данные' },
  { id: 'profile', icon: UserRound, label: 'Профиль' },
]
function route() {
  const [p, s] = location.hash.replace(/^#\/?/, '').split('/')
  let sub = ''
  try {
    sub = decodeURIComponent(s || '')
  } catch {
    /* Неполная ссылка. */
  }
  const known = menu.some((m) => m.id === p) || (ownerAccess && remote && p === 'invitro')
  return { page: known ? p : 'home', sub }
}
function LogoutButton() {
  return (
    <Button className="remoteLogout" title="Выйти" onClick={logout}>
      <LogOut size={17} />
      Выйти
    </Button>
  )
}
function Sidebar() {
  const { page, day, at, status, open, db, sync, setDay } = useApp()
  const [expanded, setExpanded] = useState(false)
  const find = () => {
    setExpanded(false)
    open({ type: 'find' })
  }
  const brand = (
    <a className="brand" href="#/home" onClick={() => setExpanded(false)}>
      <img src="/icon.svg?v=2" width={37} height={37} alt="" />
      MedLog
    </a>
  )
  const item = (m: (typeof menu)[number]) => (
    <a
      href={'#/' + m.id}
      key={m.id}
      aria-current={page === m.id ? 'page' : undefined}
      onClick={() => {
        setExpanded(false)
        if (page === m.id) {
          if (page === 'home') setDay(at)
          window.scrollTo(0, 0)
        }
      }}
    >
      <m.icon size={20} strokeWidth={1.85} />
      {m.label}
    </a>
  )
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExpanded(false)
      if (
        (e.ctrlKey || e.metaKey) &&
        !e.altKey &&
        !e.shiftKey &&
        e.code === 'KeyK' &&
        !document.querySelector('dialog[open]')
      ) {
        e.preventDefault()
        setExpanded(false)
        open({ type: 'find' })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])
  return (
    <>
      <div className={cx('mobileTop', signedIn && 'remoteTop')}>
        {brand}
        <IconButton title="Поиск по журналу" onClick={find}>
          <Search size={20} />
        </IconButton>
        <a
          href="#/profile"
          className="mobileProfile iconBtn"
          aria-label="Профиль"
          title="Профиль"
          aria-current={page === 'profile' ? 'page' : undefined}
          onClick={() => setExpanded(false)}
        >
          <UserRound size={20} />
        </a>
        {signedIn && !expanded && <LogoutButton />}
        <IconButton title="Меню" onClick={() => setExpanded(true)}>
          <Menu />
        </IconButton>
      </div>
      {expanded && <button className="scrim" aria-label="Закрыть меню" onClick={() => setExpanded(false)} />}
      <aside className={cx('sidebar', expanded && 'expanded')}>
        <div className="sideBrand">
          {brand}
          <IconButton title="Закрыть меню" onClick={() => setExpanded(false)}>
            <X />
          </IconButton>
        </div>
        <button
          type="button"
          className="searchTrigger"
          onClick={find}
          aria-keyshortcuts="Control+k Meta+k"
          aria-label="Поиск по журналу"
        >
          <Search size={18} /> Поиск{' '}
          <kbd>{/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K'}</kbd>
        </button>
        <nav aria-label="Основное меню">
          {menu.slice(0, 7).map(item)}
          <div className="navLabel">Управление</div>
          {menu.slice(7).map(item)}
        </nav>
        <div className="sideBottom">
          <button
            type="button"
            className="helpLink"
            onClick={() => {
              setExpanded(false)
              open({ type: 'help' })
            }}
          >
            <HelpCircle size={18} />
            Как пользоваться
          </button>
          {ownerAccess && (
            <div className="syncCard">
              <div className="syncHead">
                <span className="invMark">
                  <FlaskConical size={17} />
                </span>
                <b>ИНВИТРО</b>
                <IconButton
                  title={status?.running ? 'Загрузка анализов' : 'Обновить анализы'}
                  onClick={() => {
                    setExpanded(false)
                    void sync()
                  }}
                >
                  <RefreshCw className={status?.running ? 'spin' : ''} size={16} />
                </IconButton>
              </div>
              <button
                type="button"
                className="syncText"
                onClick={() => {
                  setExpanded(false)
                  open({ type: 'sync' })
                }}
              >
                {status?.running
                  ? 'Идёт загрузка…'
                  : status?.error
                    ? 'Проверить подключение'
                    : db.lastSync
                      ? 'Обновлено ' + timeStamp(db.lastSync)
                      : remote
                        ? 'Вход и обновление'
                        : 'Подключить кабинет'}
              </button>
            </div>
          )}
          {!remote && (
            <div className="localInfo">
              <LockKeyhole size={14} />
              Данные на этом ПК
            </div>
          )}
        </div>
        {signedIn && (
          <div className="remoteExit">
            <LogoutButton />
          </div>
        )}
      </aside>
      <nav className="bottomNav" aria-label="Быстрые разделы">
        {menu.slice(0, 2).map(item)}
        <button
          type="button"
          className="quickCreate"
          aria-label={page === 'home' ? 'Добавить приём' : 'Быстрая запись'}
          onClick={() => open({ type: 'entry', date: page === 'home' || page === 'calendar' ? day : at })}
        >
          <Plus size={25} strokeWidth={2.2} />
        </button>
        {menu.slice(2, 4).map(item)}
      </nav>
    </>
  )
}
function Dialogs({ modal }: { modal: ModalState }) {
  const { status, close, sync, cancel, db, nav } = useApp()
  switch (modal.type) {
    case 'find':
      return <Finder />
    case 'entry':
      return <EntryModal data={modal} />
    case 'stock':
    case 'drug':
    case 'pack':
    case 'calc':
    case 'dispose':
      return <StockModals data={modal} />
    case 'lab':
    case 'pdf':
    case 'visit':
      return <LabModals data={modal} />
    case 'note':
      return <NoteModal data={modal} />
    case 'confirm':
      return <Confirm data={modal} />
    case 'sync':
      return (
        <Modal title="Данные ИНВИТРО" size="small">
          <div className="modalContent stack">
            {status?.running ? (
              <>
                <div className="inlineInfo">
                  <LoaderCircle className="spin" />
                  {status.message || 'Запуск…'}
                </div>
                {!remote && (
                  <p>
                    Если потребуется вход, введите данные только в отдельном окне ИНВИТРО. Дождитесь загрузки
                    раздела «Динамика результатов».
                  </p>
                )}
              </>
            ) : (
              <>
                {status?.error ? (
                  <Hint tone="warn">{status.error}</Hint>
                ) : status?.result ? (
                  <Hint tone="ok">
                    Новых результатов — {status.result.added}. Изменено — {status.result.updated}. Без
                    изменений — {status.result.same}.
                  </Hint>
                ) : null}
                <p>
                  Сохранено результатов — <b>{db.labs.filter((l) => l.origin === 'invitro').length}</b>.{' '}
                  {db.lastSync ? 'Последнее обновление ' + timeStamp(db.lastSync) + '.' : ''}
                </p>
                {!remote && (
                  <p>
                    Обновление открывает отдельное окно Edge или Chrome. Приложение получает только результаты
                    из раздела «Динамика» и сверяет номер заказа и код исследования.
                  </p>
                )}
                {!remote && status?.docker && !status.ready && (
                  <Hint tone="warn">
                    Для входа запустите <b>start.bat</b> в папке проекта. Оставьте его окно открытым во время
                    импорта.
                  </Hint>
                )}
              </>
            )}
          </div>
          <div className="modalFoot">
            {status?.running ? (
              <>
                <Button onClick={() => void cancel()}>Остановить</Button>
                <Button variant="primary" onClick={close}>
                  Свернуть
                </Button>
              </>
            ) : (
              <>
                {remote ? <InvitroLoginButton /> : <Button onClick={close}>Закрыть</Button>}
                <Button variant="primary" onClick={() => void sync()}>
                  <RefreshCw size={16} />
                  Обновить
                </Button>
              </>
            )}
          </div>
        </Modal>
      )
    case 'help':
      return (
        <Modal title="Как пользоваться журналом">
          <div className="modalContent tips">
            {[
              [
                'home',
                'Обзор и быстрый поиск',
                'Листайте неделю стрелками или смахивайте даты на телефоне. Кнопка с ползунками меняет порядок блоков. Лупа или Ctrl+K открывает поиск по препарату, показателю и дате. Знак «+» внизу экрана добавляет запись на выбранный день.',
              ],
              [
                'calendar',
                'Отметки и план',
                'Нажмите на дату в неделе или календаре. Выберите прошлое количество или укажите его в одном из двух связанных полей. Несколько приёмов можно повторить вместе. Проверьте дату и статус перед сохранением.',
              ],
              [
                'stock',
                'Упаковки и запас',
                'Пополните запас целыми упаковками и укажите остаток открытой. Калькулятор показывает, на сколько хватит, не меняя календарь.',
              ],
              [
                'catalog',
                'Справочник',
                'Здесь задаются названия, форма, единицы и варианты упаковок. Для разных концентраций создайте отдельные варианты.',
              ],
              [
                'labs',
                'Результаты анализов',
                'Нажмите на показатель, чтобы открыть историю и посмотреть записи о приёмах рядом с датами измерений.',
              ],
              [
                'profile',
                'Профиль и главный экран',
                'Заполните контакты или выберите показатели для обзора. Настройки и личные данные сохраняются отдельно от записей журнала.',
              ],
              [
                'data',
                'Сохранность данных',
                remote
                  ? 'В разделе «Данные» можно сменить пароль, скачать резервную копию или восстановить журнал из файла.'
                  : 'Скачайте резервную копию перед переносом на другой компьютер. Не публикуйте её.',
              ],
            ].map(([page, title, text]) => (
              <button
                type="button"
                key={page}
                className="tipRow"
                onClick={() => {
                  close()
                  nav(page)
                }}
              >
                <span>
                  <b>{title}</b>
                  <small>{text}</small>
                </span>
                <ChevronRight size={18} />
              </button>
            ))}
          </div>
          <div className="modalFoot">
            <Button variant="primary" onClick={close}>
              Понятно
            </Button>
          </div>
        </Modal>
      )
  }
}
function App() {
  const [db, setDb] = useState<Db | null>(null)
  const [loadError, setLoadError] = useState('')
  const [locationState, setLocation] = useState(route)
  const profileDirty = useRef(false)
  const { page, sub } = locationState
  const [day, setDay] = useState(() => (page === 'calendar' && validDay(sub) ? sub : today()))
  const [at, setAt] = useState(today)
  const [modal, setModal] = useState<ModalState | null>(null)
  const [notice, setNotice] = useState<{ s: string; reverse?: Change; rev?: number } | null>(null)
  const [status, setStatus] = useState<Status | null>(null)
  const pollTimer = useRef<number>(0)
  const pollId = useRef(0)
  const notified = useRef(false)
  const writing = useRef(false)
  const toast = useCallback((s: string) => setNotice({ s }), [])
  const close = useCallback(() => setModal(null), [])
  const reload = useCallback(async () => {
    try {
      const result = await api<Db>('data')
      setDb((prev) => (prev && prev.rev > result.rev ? prev : result))
      setLoadError('')
    } catch (e) {
      setLoadError(message(e))
    }
  }, [])
  const accept = (data: Db, s?: string) => {
    setDb(data)
    setModal(null)
    if (s) toast(s)
  }
  const save: Model['save'] = async (changes, s = 'Сохранено', reverse) => {
    if (!db || writing.current) return
    writing.current = true
    try {
      const data = await api<Db>('change', { body: changes, rev: db.rev })
      accept(data)
      setNotice({ s, reverse, rev: data.rev })
    } finally {
      writing.current = false
    }
  }
  const poll = useCallback(async () => {
    clearTimeout(pollTimer.current)
    const request = ++pollId.current
    let next = 12000
    try {
      const result = await api<Status>('sync')
      if (request !== pollId.current) return
      setStatus(result)
      if (result.running) {
        next = 850
        notified.current = true
      } else if (notified.current) {
        notified.current = false
        if (result.result) toast(`ИНВИТРО · новых ${result.result.added}, изменено ${result.result.updated}`)
        else if (result.error) toast(result.error)
      }
    } catch {
      next = 8000
    }
    if (request === pollId.current) pollTimer.current = window.setTimeout(poll, next)
  }, [toast])
  // Пока открыта форма, оставляем её на той версии, с которой начато редактирование.
  useEffect(() => {
    if (
      db &&
      status?.rev != null &&
      status.rev > db.rev &&
      (!modal || modal.type === 'sync') &&
      !writing.current
    )
      void reload()
  }, [status, db?.rev, modal, reload])
  const sync = async () => {
    setModal({ type: 'sync' })
    if (status?.running) return
    try {
      const s = await api<Status>('sync', { body: {} })
      setStatus(s)
      notified.current = true
      void poll()
    } catch (e) {
      toast(message(e))
    }
  }
  const cancel = async () => {
    try {
      await api('cancel', { body: {} })
      void poll()
    } catch (e) {
      toast(message(e))
    }
  }
  useEffect(() => {
    void reload()
    void poll()
    const change = (event: HashChangeEvent) => {
      const newRoute = route()
      if (profileDirty.current && newRoute.page !== 'profile') {
        history.replaceState(history.state, '', event.oldURL)
        setModal({
          type: 'confirm',
          title: 'Перейти без сохранения?',
          description: 'В профиле есть несохранённые изменения.',
          submit: 'Перейти',
          action: async () => {
            profileDirty.current = false
            location.hash = new URL(event.newURL).hash
            setModal(null)
          },
        })
        return
      }
      setLocation(newRoute)
      setModal(null)
      if (newRoute.page === 'calendar' && validDay(newRoute.sub)) setDay(newRoute.sub)
      if (newRoute.page === 'home') setDay(today())
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', change)
    const focus = () => {
      if (!document.hidden) void poll()
    }
    document.addEventListener('visibilitychange', focus)
    return () => {
      pollId.current++
      clearTimeout(pollTimer.current)
      window.removeEventListener('hashchange', change)
      document.removeEventListener('visibilitychange', focus)
    }
  }, [reload, poll])
  useEffect(() => {
    const clock = window.setInterval(() => {
      const t = today()
      if (t !== at) {
        setDay((d) => (d === at ? t : d))
        setAt(t)
      }
    }, 30000)
    return () => clearInterval(clock)
  }, [at])
  useEffect(() => {
    if (!notice) return
    const t = window.setTimeout(() => setNotice(null), notice.reverse ? 7000 : 3600)
    return () => clearTimeout(t)
  }, [notice])
  useEffect(() => {
    const title = page === 'invitro' ? 'Вход в ИНВИТРО' : menu.find((x) => x.id === page)?.label
    document.title = title + ' · MedLog'
  }, [page])
  const nav = (s: string) => {
    location.hash = '/' + s
    setModal(null)
  }
  const byId = useMemo(() => new Map(db?.drugs.map((d) => [d.id, d])), [db])
  const stocks = useMemo(
    () =>
      db
        ? db.drugs
            .map((d) => stockInfo(db, d, at))
            .sort(
              (a, b) =>
                Number(!!b.balances.length) - Number(!!a.balances.length) ||
                (b.latest?.date ?? '').localeCompare(a.latest?.date ?? ''),
            )
        : [],
    [db, at],
  )
  const groups = useMemo(() => groupLabs(db?.labs ?? []), [db])
  if (!db)
    return (
      <div className="loading">
        {loadError ? (
          <>
            <b>{loadError}</b>
            <Button onClick={reload}>Повторить</Button>
            {signedIn && <LogoutButton />}
          </>
        ) : (
          <>
            <LoaderCircle className="spin" />
            Открываю журнал…
          </>
        )}
      </div>
    )
  const model: Model = {
    db,
    byId,
    stocks,
    groups,
    day,
    at,
    setDay(value) {
      if (page === 'calendar' && validDay(value)) window.history.replaceState(null, '', '#/calendar/' + value)
      setDay(value)
    },
    nav,
    page,
    sub,
    open: setModal,
    close,
    save,
    accept,
    status,
    sync,
    cancel,
    toast,
    reload,
  }
  const Screen =
    (
      {
        home: Home,
        calendar: Calendar,
        stock: Inventory,
        catalog: Catalog,
        labs: Analysis,
        insights: Insights,
        diary: Diary,
        report: Report,
        data: DataScreen,
        ...(remote && ownerAccess ? { invitro: InvitroLogin } : {}),
      } as Record<string, () => React.ReactNode>
    )[page] ?? Home
  return (
    <AppContext.Provider value={model}>
      <Sidebar />
      <main className={page === 'home' ? 'overview' : undefined}>
        {loadError && (
          <Hint tone="warn">
            {loadError}{' '}
            <button className="link" onClick={reload}>
              Обновить
            </button>
          </Hint>
        )}
        {page === 'profile' ? <ProfilePage dirty={profileDirty} /> : <Screen />}
      </main>
      {modal && <Dialogs key={modal.type} modal={modal} />}
      {notice && (
        <div className="toast" role="status">
          <Check size={18} />
          {notice.s}
          {notice.reverse && notice.rev === db.rev && (
            <button
              onClick={() => void save(notice.reverse!, 'Изменение отменено').catch((e) => toast(message(e)))}
            >
              Отменить <ArrowRight size={15} />
            </button>
          )}
          <IconButton title="Скрыть" onClick={() => setNotice(null)}>
            <X size={15} />
          </IconButton>
        </div>
      )}
    </AppContext.Provider>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
