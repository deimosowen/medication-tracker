import fs from 'node:fs'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { chromium, type BrowserContext, type Page, type Response } from 'playwright-core'
import { atomic } from './bridge.js'

const target = 'https://lk3.invitro.ru/dynamics'
const origins = new Set([new URL(target).origin, 'https://www.invitro.ru'])
const fields = [
  'time',
  'code',
  'shortName',
  'value',
  'unit',
  'refMin',
  'refMax',
  'refText',
  'outbound',
  'inz',
  'laboratoryComment',
] as const
const loginRequired =
  'Нажмите «Войти в ИНВИТРО». После входа откройте «Динамика результатов» и повторите обновление.'
const loginDuration = 15 * 60_000
const expired = 'ИНВИТРО время входа истекло'
const crashed = 'ИНВИТРО страница Chromium аварийно завершилась'
const busy = 'Уже выполняется запрос ИНВИТРО. Дождитесь завершения.'
const unavailable = 'ИНВИТРО HTTP недоступен'
const invalid = 'ИНВИТРО изменил формат результатов. Проверьте раздел «Динамика результатов».'
const cancelled = 'ИНВИТРО загрузка отменена'
type Mode = 'worker' | 'login' | 'probe'
type Row = Partial<Record<(typeof fields)[number], string | number | boolean | null>>

// Не передаём в очередь и логи исключения Chromium, содержимое страниц или адреса переходов.
class SafeStatus extends Error {}
function safeMessage(error: unknown) {
  return error instanceof SafeStatus ? error.message : 'ИНВИТРО не удалось открыть браузер'
}

function selectFields(value: unknown): Row[] {
  if (!Array.isArray(value)) throw new SafeStatus(invalid)
  return value.map((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new SafeStatus(invalid)
    const row: Row = {}
    for (const key of fields) {
      const field: unknown = item[key]
      if (field === undefined) continue
      if (
        field !== null &&
        typeof field !== 'string' &&
        typeof field !== 'number' &&
        typeof field !== 'boolean'
      )
        throw new SafeStatus(invalid)
      row[key] = field
    }
    return row
  })
}

function allowed(url: string) {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && !u.username && !u.password && origins.has(u.origin)
  } catch {
    return false
  }
}

export async function restrictPages(context: BrowserContext, main: Page) {
  // Не читаем отправляемые формы и не меняем обмен сайта с сервером.
  // Проверяем только адрес верхнего документа и окон, включая переходы после редиректа.
  await context.route('**/*', async (route) => {
    const req = route.request()
    let block = req.isNavigationRequest() && req.resourceType() === 'document' && !allowed(req.url())
    if (block) {
      try {
        block = !req.frame().parentFrame()
      } catch {
        /* Пока окно не создано, считаем переход верхнеуровневым. */
      }
    }
    if (block) await route.abort('blockedbyclient').catch(() => {})
    else await route.continue().catch(() => {})
  })
  const secure = (page: Page) => {
    const closeOutside = () => {
      if (!allowed(page.url())) void page.close().catch(() => {})
    }
    page.on('download', (download) => void download.cancel().catch(() => {}))
    page.on('filechooser', (chooser) => void chooser.setFiles([]).catch(() => {}))
    page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame()) closeOutside()
    })
    if (page !== main) closeOutside()
  }
  context.on('page', secure)
  for (const page of context.pages()) secure(page)
}

export async function visitCabinet(
  context: BrowserContext,
  mode: Mode,
  signal: AbortSignal,
  log: (s: string) => void,
  ready: () => void = () => {},
): Promise<Row[]> {
  const page = context.pages()[0] ?? (await context.newPage())
  let rows: Row[] | undefined
  let problem: SafeStatus | undefined
  const onCrash = () => {
    problem = new SafeStatus(crashed)
  }
  const onResponse = async (res: Response) => {
    try {
      if (res.status() === 403 && res.request().isNavigationRequest() && res.frame() === page.mainFrame()) {
        problem = new SafeStatus('ИНВИТРО HTTP 403')
        return
      }
      if (mode === 'probe') return
      const url = new URL(res.url())
      if (!origins.has(url.origin) || !/^\/(?:site\/)?api\/dynamics\/?$/.test(url.pathname)) return
      if (res.request().method() === 'OPTIONS') return
      // Во время ручного входа API может отвечать отказом, пока пользователь ещё на форме.
      if (mode === 'login' && !res.ok()) return
      if (res.status() === 401) {
        problem = new SafeStatus(loginRequired)
        return
      }
      if (!res.ok()) {
        problem = new SafeStatus('ИНВИТРО динамика HTTP ' + res.status())
        return
      }
      const payload: unknown = await res.json()
      if (!Array.isArray(payload)) throw new SafeStatus(invalid)
      // Во время ручного входа подтверждаем лишь получение ответа. Результаты не сохраняются.
      rows = mode === 'login' ? [] : selectFields(payload)
    } catch {
      if (mode === 'worker') problem ??= new SafeStatus(invalid)
    }
  }
  page.on('crash', onCrash)
  context.on('response', onResponse)
  const check = () => {
    if (signal.aborted) throw new SafeStatus(cancelled)
    if (problem) throw problem
    if (page.isClosed()) throw new SafeStatus('ИНВИТРО окно закрыто до получения результатов')
  }
  try {
    if (signal.aborted) throw new SafeStatus(cancelled)
    const response = await page.goto(target, { waitUntil: 'commit', timeout: 15_000 }).catch(() => null)
    if (!response) {
      check()
      throw new SafeStatus(unavailable)
    }
    const status = response.status()
    if (mode !== 'probe') log('ИНВИТРО HTTP ' + status)
    if (status === 401 && mode === 'worker') throw new SafeStatus(loginRequired)
    if (!response.ok()) throw new SafeStatus('ИНВИТРО HTTP ' + status)
    check()
    const until = Date.now() + (mode === 'login' ? loginDuration : mode === 'probe' ? 7000 : 12_000)
    if (mode === 'login') {
      const visible = await page.waitForLoadState('domcontentloaded', { timeout: 15_000 }).then(
        () => true,
        () => false,
      )
      check()
      if (!visible || !allowed(page.url())) throw new SafeStatus(unavailable)
      ready()
    }
    while (Date.now() < until) {
      check()
      if (rows) return rows
      if (mode === 'worker') {
        const url = new URL(page.url())
        if (!origins.has(url.origin) || /\/(?:login|auth|sign-?in)(?:\/|$)/i.test(url.pathname))
          throw new SafeStatus(loginRequired)
      }
      await delay(250)
    }
    check()
    if (mode === 'probe') {
      log('ИНВИТРО HTTP ' + status)
      return []
    }
    throw new SafeStatus(mode === 'login' ? expired : loginRequired)
  } finally {
    page.off('crash', onCrash)
    context.off('response', onResponse)
  }
}

async function openProfile(mode: Mode, signal: AbortSignal, log: (s: string) => void, ready?: () => void) {
  const context = await chromium.launchPersistentContext('/profile', {
    executablePath: '/usr/bin/chromium',
    headless: false,
    acceptDownloads: false,
    serviceWorkers: 'block',
    locale: 'ru-RU',
    viewport: null,
    timeout: 15_000,
    handleSIGINT: false,
    handleSIGTERM: false,
    args: ['--lang=ru-RU', '--window-size=1280,820', '--window-position=0,0', '--no-first-run'],
  })
  const cancel = () => {
    void context.close().catch(() => {})
  }
  signal.addEventListener('abort', cancel, { once: true })
  try {
    if (signal.aborted) throw new SafeStatus(cancelled)
    const page = context.pages()[0] ?? (await context.newPage())
    await restrictPages(context, page)
    return await visitCabinet(context, mode, signal, log, ready)
  } finally {
    signal.removeEventListener('abort', cancel)
    await context.close().catch(() => {})
  }
}

const filePattern =
  /^([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\.(request|status|result|login|login-ready|login-result)$/
type Load = (signal: AbortSignal) => Promise<Row[]>
type Login = (signal: AbortSignal, ready: () => void) => Promise<void>

function requestCreated(file: string) {
  const invalidRequest = new SafeStatus(
    'Запрос ИНВИТРО устарел или имеет неверный формат. Повторите действие.',
  )
  try {
    const stat = fs.lstatSync(file)
    if (!stat.isFile() || stat.size > 256 || Math.abs(Date.now() - stat.mtimeMs) > 30_000)
      throw invalidRequest
    const input = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (
      !input ||
      typeof input !== 'object' ||
      Object.keys(input).length !== 1 ||
      !Number.isSafeInteger(input.created)
    )
      throw invalidRequest
    const age = Date.now() - input.created
    if (age < -5000 || age > 30_000) throw invalidRequest
    return input.created as number
  } catch {
    throw invalidRequest
  }
}

async function processRequest(base: string, manual: boolean, signal: AbortSignal, load: Load, login: Login) {
  const request = base + (manual ? '.login' : '.request')
  const result = base + (manual ? '.login-result' : '.result')
  const status = base + (manual ? '.login-ready' : '.status')
  const controller = new AbortController()
  const cancel = () => controller.abort()
  const present = () => !signal.aborted && fs.existsSync(request)
  signal.addEventListener('abort', cancel, { once: true })
  const timer = setInterval(() => {
    if (!present()) cancel()
  }, 200)
  let timeout: ReturnType<typeof setTimeout> | undefined
  let timedOut = false
  try {
    const created = requestCreated(request)
    if (!present()) return
    if (manual) {
      timeout = setTimeout(
        () => {
          timedOut = true
          cancel()
        },
        Math.min(loginDuration, created + loginDuration - Date.now()),
      )
      await login(controller.signal, () => {
        if (present() && !controller.signal.aborted) atomic(status, 1)
      })
      if (timedOut) throw new SafeStatus(expired)
      if (present() && !controller.signal.aborted) atomic(result, { ok: true })
    } else {
      atomic(status, 'Проверяю сеанс ИНВИТРО')
      const rows = await load(controller.signal)
      if (present() && !controller.signal.aborted) atomic(result, { rows })
    }
  } catch (error) {
    if (present()) atomic(result, { error: timedOut ? expired : safeMessage(error) })
  } finally {
    clearInterval(timer)
    clearTimeout(timeout)
    signal.removeEventListener('abort', cancel)
    if (manual || !present()) fs.rmSync(status, { force: true })
    if (!fs.existsSync(request)) fs.rmSync(result, { force: true })
  }
}

export async function serveInvitro(
  dir: string,
  signal: AbortSignal,
  load: Load,
  log: (s: string) => void,
  login: Login,
) {
  fs.mkdirSync(dir, { recursive: true })
  const ready = path.join(dir, 'ready')
  const ping = () => atomic(ready, 1)
  // После аварийного перезапуска не показываем отметку готовности от прежнего окна.
  for (const name of fs.readdirSync(dir)) {
    if (filePattern.exec(name)?.[2] === 'login-ready') fs.rmSync(path.join(dir, name), { force: true })
  }
  ping()
  const heartbeat = setInterval(() => {
    try {
      ping()
    } catch {
      /* При потере каталога клиент увидит устаревшую отметку. */
    }
  }, 4000)
  const shutdown = new AbortController()
  const lifecycle = AbortSignal.any([signal, shutdown.signal])
  let active: { file: string; job: Promise<void> } | undefined
  let failed = false
  log('ИНВИТРО обработчик готов')
  try {
    while (!signal.aborted) {
      if (failed) throw new SafeStatus('ИНВИТРО ошибка очереди')
      for (const name of fs.readdirSync(dir)) {
        if (signal.aborted) break
        const match = filePattern.exec(name)
        if (!match) continue
        const kind = match[2]
        const base = path.join(dir, match[1])
        const file = path.join(dir, name)
        const manual = kind.startsWith('login')
        const request = base + (manual ? '.login' : '.request')
        const result = base + (manual ? '.login-result' : '.result')
        if (active?.file === request) continue
        const stat = fs.lstatSync(file, { throwIfNoEntry: false })
        if (!stat?.isFile()) continue
        // Индикатор окна действителен только пока работает именно этот процесс входа.
        if (kind === 'login-ready') {
          fs.rmSync(file, { force: true })
          continue
        }
        const completed = fs.lstatSync(result, { throwIfNoEntry: false })
        if (completed && Date.now() - completed.mtimeMs > 120_000) {
          for (const stale of [request, base + (manual ? '.login-ready' : '.status'), result])
            fs.rmSync(stale, { force: true })
          continue
        }
        if (file !== request) {
          if (!fs.existsSync(request) && Date.now() - stat.mtimeMs > 120_000) fs.rmSync(file, { force: true })
          continue
        }
        if (completed) continue
        if (active) {
          atomic(result, { error: busy })
          continue
        }
        // Профиль один. Ожидающие запросы получают ответ о занятости, даже во время ручного входа.
        const job = processRequest(base, manual, lifecycle, load, login)
          .catch(() => {
            failed = true
          })
          .finally(() => {
            active = undefined
          })
        active = { file, job }
      }
      if (!signal.aborted) await delay(250)
    }
  } finally {
    clearInterval(heartbeat)
    fs.rmSync(ready, { force: true })
    shutdown.abort()
    await active?.job
  }
}

async function main() {
  const controller = new AbortController()
  process.on('SIGINT', () => controller.abort())
  process.on('SIGTERM', () => controller.abort())
  const mode: Mode = process.argv.includes('--probe')
    ? 'probe'
    : process.argv.includes('--login')
      ? 'login'
      : 'worker'
  let last = ''
  const log = (message: string) => {
    last = message
    console.log(message)
  }
  try {
    if (mode === 'worker') {
      await serveInvitro(
        '/bridge',
        controller.signal,
        (signal) => openProfile('worker', signal, log),
        log,
        async (signal, ready) => {
          await openProfile('login', signal, log, ready)
          log('ИНВИТРО вход подтверждён')
        },
      )
    } else {
      await openProfile(mode, controller.signal, log)
      if (mode === 'login') log('ИНВИТРО вход подтверждён')
    }
  } catch (error) {
    const status =
      mode === 'probe'
        ? error instanceof SafeStatus
          ? error.message
          : unavailable
        : mode === 'worker'
          ? 'ИНВИТРО ошибка очереди'
          : safeMessage(error)
    if (last !== status) log(status)
    process.exitCode = 1
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) void main()
