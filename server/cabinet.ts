import { chromium, type BrowserContext } from 'playwright-core'
import path from 'node:path'

const origin = 'https://lk3.invitro.ru'
const allowed = new Set([origin, 'https://www.invitro.ru'])
export type SourceRow = Record<string, unknown>

export async function collectCabinet(
  dir: string,
  onState: (msg: string) => void,
  signal?: AbortSignal,
): Promise<SourceRow[]> {
  onState('Открываю окно ИНВИТРО')
  let ctx: BrowserContext | undefined
  for (const channel of ['msedge', 'chrome']) {
    try {
      ctx = await chromium.launchPersistentContext(path.join(dir, 'invitro-profile'), {
        channel,
        headless: false,
        viewport: null,
        args: ['--window-size=1160,860', '--no-first-run'],
      })
      break
    } catch {
      /* Попробовать второй установленный браузер. */
    }
  }
  if (!ctx)
    throw Error(
      'Не удалось запустить Edge или Chrome. Закройте отдельное окно ИНВИТРО, если оно уже открыто.',
    )
  const cancel = () => {
    void ctx?.close().catch(() => {})
  }
  signal?.addEventListener('abort', cancel, { once: true })
  try {
    let closed = false
    ctx.on('close', () => {
      closed = true
    })
    let rows: SourceRow[] | undefined
    let bad = false
    ctx.on('response', async (res) => {
      const url = new URL(res.url())
      if (!allowed.has(url.origin) || !/\/api\/dynamics\/?$/.test(url.pathname) || !res.ok()) return
      try {
        const payload = await res.json()
        if (!Array.isArray(payload)) bad = true
        else rows = payload
      } catch {
        bad = true
      }
    })
    const page = ctx.pages()[0] || (await ctx.newPage())
    const open = async () => {
      try {
        await page.goto(origin + '/dynamics', { waitUntil: 'domcontentloaded', timeout: 45000 })
      } catch {
        if (!closed && !rows) onState('Проверьте загрузку страницы ИНВИТРО в открытом окне')
      }
    }
    await open()
    let loggedOut = false,
      didReturn = false,
      changed = 0,
      last = ''
    const until = Date.now() + 20 * 60_000
    while (!rows) {
      if (signal?.aborted || closed || page.isClosed())
        throw Error('Окно ИНВИТРО закрыто до получения результатов')
      if (bad) throw Error('Формат результатов изменился. Можно загрузить бланк из файла.')
      if (Date.now() > until) throw Error('Истекло время ожидания входа. Откройте ИНВИТРО ещё раз.')
      const u = new URL(page.url())
      const login = !allowed.has(u.origin) || /login|auth|sign-in/.test(u.pathname)
      if (login) loggedOut = true
      if (last !== u.pathname) {
        changed = Date.now()
        last = u.pathname
        onState(
          login
            ? 'Войдите в ИНВИТРО в отдельном окне'
            : /dynamics/.test(u.pathname)
              ? 'Жду загрузки динамики результатов'
              : 'Выберите «Динамика результатов» в кабинете',
        )
      }
      if (
        loggedOut &&
        !login &&
        !didReturn &&
        !u.pathname.includes('dynamics') &&
        Date.now() - changed > 3500
      ) {
        didReturn = true
        await open()
      }
      await new Promise((resolve) => setTimeout(resolve, 450))
    }
    return rows
  } finally {
    signal?.removeEventListener('abort', cancel)
    await ctx.close().catch(() => {})
  }
}
