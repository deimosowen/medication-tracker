import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Keyboard,
  LoaderCircle,
  LockKeyhole,
  Maximize,
  Monitor,
  RotateCw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import type RFB from '@novnc/novnc'
import { api, Button, Head, IconButton, message, sessionContext, useApp } from './core'
import './invitro.css'

type State = 'idle' | 'starting' | 'ready' | 'complete' | 'error'
type Status = { state: State; message?: string }
function request(action: 'open' | 'status' | 'close') {
  return api<Status>('invitro/' + action, { body: {} })
}
function closeWindow() {
  void fetch('/api/invitro/close', {
    method: 'POST',
    headers: { 'X-Medlog': 'local', 'X-Journal-Context': sessionContext },
    keepalive: true,
  }).catch(() => {})
}

export function InvitroLogin() {
  const { nav, sync } = useApp()
  const [status, setStatus] = useState<Status>({ state: 'idle' })
  const [connected, setConnected] = useState(false)
  const [zoom, setZoom] = useState(false)
  const [keyboard, showKeyboard] = useState(false)
  const [expanded, expand] = useState(false)
  const [retry, reconnect] = useState(0)
  const [broken, setBroken] = useState(false)
  const screen = useRef<HTMLDivElement>(null)
  const client = useRef<RFB | null>(null)
  const owned = useRef(false)
  const running = status.state === 'starting' || status.state === 'ready'
  async function begin() {
    setStatus({ state: 'starting' })
    setBroken(false)
    owned.current = true
    try {
      const answer = await request('open')
      if (owned.current) setStatus(answer)
    } catch (e) {
      owned.current = false
      setStatus({ state: 'error', message: message(e) })
    }
  }
  function stop() {
    if (owned.current) closeWindow()
    owned.current = false
    setStatus({ state: 'idle' })
    expand(false)
  }
  useEffect(() => {
    const cleanup = () => {
      if (owned.current) closeWindow()
      owned.current = false
    }
    window.addEventListener('pagehide', cleanup)
    return () => {
      window.removeEventListener('pagehide', cleanup)
      cleanup()
    }
  }, [])
  useEffect(() => {
    if (!running) return
    let cancelled = false,
      timer = 0,
      failed = 0
    const poll = async () => {
      try {
        const s = await request('status')
        if (cancelled || !owned.current) return
        failed = 0
        if (s.state !== 'starting' && s.state !== 'ready') {
          owned.current = false
          expand(false)
          setStatus(
            s.state === 'idle'
              ? { state: 'error', message: 'Время соединения истекло. Откройте кабинет заново.' }
              : s,
          )
          return
        }
        setStatus(s)
      } catch (e) {
        if (++failed >= 4 && !cancelled) {
          expand(false)
          setStatus({ state: 'error', message: message(e) })
          return
        }
      }
      if (!cancelled) timer = window.setTimeout(poll, 1200)
    }
    timer = window.setTimeout(poll, 1600)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [running])
  useEffect(() => {
    if (status.state !== 'ready') return
    let cancelled = false
    setBroken(false)
    setConnected(false)
    async function connect() {
      const { default: Viewer } = await import('@novnc/novnc')
      if (cancelled || !screen.current) return
      const rfb = new Viewer(screen.current, 'wss://' + location.host + '/api/invitro/display', {
        shared: false,
      })
      client.current = rfb
      rfb.scaleViewport = true
      rfb.clipViewport = true
      rfb.showDotCursor = true
      rfb.addEventListener('connect', () => {
        if (!cancelled) {
          setConnected(true)
          rfb.focus({ preventScroll: true })
        }
      })
      rfb.addEventListener('disconnect', () => {
        if (!cancelled) {
          setConnected(false)
          setBroken(true)
        }
      })
    }
    void connect().catch(() => {
      if (!cancelled) setBroken(true)
    })
    return () => {
      cancelled = true
      client.current?.disconnect()
      client.current = null
      setConnected(false)
    }
  }, [status.state, retry])
  useEffect(() => {
    if (!client.current) return
    client.current.scaleViewport = !zoom
    client.current.dragViewport = zoom && navigator.maxTouchPoints > 0
  }, [zoom, connected])
  useEffect(() => {
    if (!expanded) return
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = overflow
    }
  }, [expanded])
  const success = status.state === 'complete'
  return (
    <div className="portal">
      <button className="link" onClick={() => nav('labs')}>
        <ArrowLeft size={16} />К анализам
      </button>
      <Head title="Вход в ИНВИТРО" sub="Загрузка результатов из личного кабинета в журнал" />
      {!running ? (
        <section className="panel portalIntro">
          <div className="portalSign">{success ? <CheckCircle2 size={26} /> : <Monitor size={26} />}</div>
          <div>
            <h2>
              {success
                ? 'Кабинет подключён'
                : status.state === 'error'
                  ? 'Не удалось завершить вход'
                  : 'Подключите кабинет ИНВИТРО'}
            </h2>
            {success ? (
              <p>
                Вход сохранён. Можно загрузить анализы в журнал. Приложение сверит номер заказа и код
                исследования, чтобы не добавить один результат дважды.
              </p>
            ) : (
              <>
                {status.state === 'error' && <p role="alert">{status.message}</p>}
                <p>
                  Откройте кабинет прямо здесь. Проверьте адрес ИНВИТРО в окне браузера, войдите на сайте
                  лаборатории и перейдите в «Динамика результатов».
                </p>
                <p>
                  На вход есть 15 минут. После подтверждения окно закроется, а сайт «MedLog» сохранит сеанс
                  ИНВИТРО для следующих обновлений.
                </p>
              </>
            )}
            <div className="actions">
              {success ? (
                <Button variant="primary" onClick={() => void sync()}>
                  Загрузить анализы <ArrowRight size={17} />
                </Button>
              ) : (
                <Button variant="primary" onClick={() => void begin()}>
                  Открыть ИНВИТРО <ArrowRight size={17} />
                </Button>
              )}
              <Button onClick={() => nav('labs')}>Вернуться к анализам</Button>
            </div>
          </div>
        </section>
      ) : (
        <section className={'panel portalActive' + (expanded ? ' wide' : '')}>
          <div className="portalTools">
            <b>
              <LockKeyhole size={16} />
              {connected ? 'Кабинет ИНВИТРО' : 'Подключение'}
            </b>
            <div className="actions">
              {connected && (
                <>
                  <IconButton
                    title="Цифровая клавиатура"
                    aria-pressed={keyboard}
                    onClick={() => showKeyboard(!keyboard)}
                  >
                    <Keyboard size={18} />
                  </IconButton>
                  <IconButton title={zoom ? 'Вписать в окно' : 'Увеличить'} onClick={() => setZoom(!zoom)}>
                    {zoom ? <ZoomOut /> : <ZoomIn />}
                  </IconButton>
                  <IconButton
                    title={expanded ? 'Свернуть' : 'На весь экран'}
                    onClick={() => expand(!expanded)}
                  >
                    <Maximize size={17} />
                  </IconButton>
                </>
              )}
              <IconButton title="Закрыть окно входа" onClick={stop}>
                <X />
              </IconButton>
            </div>
          </div>
          <p>
            Войдите на сайте лаборатории и откройте «Динамика результатов». Номер телефона и код вводите
            только в окне ИНВИТРО.
          </p>
          <div className="portalCanvas">
            <div ref={screen} className="portalView" />
            {!connected && (
              <div className="portalBusy" role="status">
                {broken ? (
                  <>
                    <span>Связь прервалась. Проверяем результат входа…</span>
                    <Button onClick={() => reconnect((n) => n + 1)}>
                      <RotateCw size={16} />
                      Переподключиться
                    </Button>
                  </>
                ) : (
                  <>
                    <LoaderCircle className="spin" />
                    Открываем окно лаборатории…
                  </>
                )}
              </div>
            )}
          </div>
          {keyboard && connected && (
            <div className="portalPad" aria-label="Цифровая клавиатура">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '⌫', 'Ввод'].map((key) => (
                <Button
                  key={key}
                  onClick={() => {
                    const k =
                      key === '⌫'
                        ? ([0xff08, 'Backspace'] as const)
                        : key === 'Ввод'
                          ? ([0xff0d, 'Enter'] as const)
                          : ([key.charCodeAt(0), 'Digit' + key] as const)
                    client.current?.sendKey(k[0], k[1])
                  }}
                >
                  {key}
                </Button>
              ))}
            </div>
          )}
          <small>На телефоне можно повернуть экран и включить цифровую клавиатуру кнопкой сверху.</small>
        </section>
      )}
    </div>
  )
}
