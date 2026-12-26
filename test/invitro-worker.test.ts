import { strict as assert } from 'node:assert'
import { EventEmitter, once } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import test, { type TestContext } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import type { BrowserContext, Page, Route } from 'playwright-core'
import { atomic, bridgeReady, requestResults } from '../server/bridge.js'
import { restrictPages, serveInvitro, visitCabinet } from '../server/invitro-worker.js'

// Все ответы генерируются в памяти. Тесты не запускают браузер и не используют профиль.
const root = 'https://lk3.invitro.ru'
const signal = new AbortController().signal
function mock(
  status: number,
  route = '/dynamics',
  respond?: (events: EventEmitter, page: EventEmitter) => void,
) {
  const events = new EventEmitter()
  const frame = new EventEmitter()
  const page = Object.assign(frame, {
    goto: async (target: string) => {
      assert.equal(target, root + '/dynamics')
      respond?.(events, frame)
      return { status: () => status, ok: () => status >= 200 && status < 300 }
    },
    waitForLoadState: async () => {},
    mainFrame: () => frame,
    url: () => root + route,
    isClosed: () => false,
  })
  return Object.assign(events, { pages: () => [page] }) as unknown as BrowserContext
}
function response(data: unknown, status = 200, origin = root) {
  return {
    url: () => origin + '/site/api/dynamics?test=ignored',
    status: () => status,
    ok: () => status === 200,
    request: () => ({ method: () => 'GET', isNavigationRequest: () => false }),
    json: async () => data,
  }
}
const sample = { code: 'TEST', value: 1, outbound: false, inz: 'fake', other: 'лишнее поле' }
test('Проверка доступности сообщает об успехе только через семь секунд стабильной работы', async () => {
  const logs: string[] = []
  const start = Date.now()
  await visitCabinet(mock(200, '/dynamics?test=ignored'), 'probe', signal, (s) => {
    assert.ok(Date.now() - start >= 7000)
    logs.push(s)
  })
  assert.deepEqual(logs, ['ИНВИТРО HTTP 200'])
  await assert.rejects(
    visitCabinet(mock(403), 'probe', signal, () => {}),
    /HTTP 403/,
  )
})
test('Ручной вход не выдаёт данные в очередь. Фоновая загрузка оставляет разрешённые поля', async () => {
  for (const mode of ['login', 'worker'] as const) {
    const context = mock(200, '/dynamics', (events) => {
      events.emit('response', response([{ code: 'outside' }], 200, 'https://other.example.test'))
      events.emit('response', response([sample]))
    })
    const logs: string[] = []
    const result = await visitCabinet(context, mode, signal, (s) => logs.push(s))
    assert.deepEqual(logs, ['ИНВИТРО HTTP 200'])
    assert.deepEqual(
      result,
      mode === 'login' ? [] : [{ code: 'TEST', value: 1, outbound: false, inz: 'fake' }],
    )
  }
})
test('Обработчик сразу распознаёт отсутствие входа, отказ HTTP и неожиданный формат', async () => {
  const visit = (context: BrowserContext) => visitCabinet(context, 'worker', signal, () => {})
  await assert.rejects(visit(mock(200, '/login')), /Войти в ИНВИТРО/)
  await assert.rejects(
    visit(mock(200, '/login', (e) => e.emit('response', response([], 401)))),
    /Войти в ИНВИТРО/,
  )
  await assert.rejects(
    visit(mock(200, '/dynamics', (e) => e.emit('response', response([], 403)))),
    /HTTP 403/,
  )
  await assert.rejects(
    visit(mock(200, '/dynamics', (e) => e.emit('response', response([{ code: { invalid: true } }])))),
    /формат/,
  )
})
test('Протокол очереди совместим с сайтом. Текст внутренних ошибок за пределы обработчика не выходит', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'medication-invitro-test-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const stop = new AbortController()
  const logs: string[] = []
  let calls = 0
  const orphan = path.join(dir, randomUUID() + '.login-ready')
  atomic(orphan, 1)
  const running = serveInvitro(
    dir,
    stop.signal,
    async () => {
      if (calls++) throw Error('внутреннее сообщение с адресом')
      return [{ code: 'TEST' }]
    },
    (s) => logs.push(s),
    async () => assert.fail('Неожиданный запуск ручного входа'),
  )
  try {
    assert.ok(bridgeReady(dir))
    assert.equal(fs.existsSync(orphan), false)
    assert.deepEqual(await requestResults(dir, () => {}, signal), [{ code: 'TEST' }])
    await assert.rejects(
      requestResults(dir, () => {}, signal),
      /^Error: ИНВИТРО не удалось открыть браузер$/,
    )
    assert.deepEqual(fs.readdirSync(dir), ['ready'])
  } finally {
    stop.abort()
    await running
  }
  assert.deepEqual(logs, ['ИНВИТРО обработчик готов'])
  assert.deepEqual(fs.readdirSync(dir), [])
})
test('Ручной вход допускает 401 и 403 API до завершения входа, но не отказ основной страницы', async () => {
  let ready = false
  const context = mock(200, '/login', (events) => {
    events.emit('response', response([], 401))
    events.emit('response', response([], 403))
    events.emit('response', response({ retry: true }))
    setTimeout(() => events.emit('response', response([sample])), 60)
  })
  assert.deepEqual(
    await visitCabinet(
      context,
      'login',
      signal,
      () => {},
      () => {
        ready = true
      },
    ),
    [],
  )
  assert.equal(ready, true)
  const blocked = mock(200, '/login', (events, page) => {
    events.emit('response', {
      ...response([], 403),
      frame: () => page,
      request: () => ({ isNavigationRequest: () => true }),
    })
  })
  for (const ctx of [mock(403), blocked]) {
    let opened = false
    await assert.rejects(
      visitCabinet(
        ctx,
        'login',
        signal,
        () => {},
        () => {
          opened = true
        },
      ),
      /HTTP 403/,
    )
    assert.equal(opened, false)
  }
})

test('Авария вкладки во время входа или проверки распознаётся без ожидания таймаута', async () => {
  for (const mode of ['login', 'worker', 'probe'] as const) {
    const context = mock(200, '/dynamics', (_, page) => setTimeout(() => page.emit('crash'), 15))
    const logs: string[] = []
    await assert.rejects(
      visitCabinet(context, mode, signal, (s) => logs.push(s)),
      /аварийно/,
    )
    if (mode === 'probe') assert.deepEqual(logs, [])
  }
})

async function until(test: () => boolean) {
  const limit = Date.now() + 4000
  while (!test() && Date.now() < limit) await delay(35)
  assert.ok(test(), 'Очередь не ответила за четыре секунды')
}
function queue(t: TestContext, login: Parameters<typeof serveInvitro>[4]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'medication-invitro-test-'))
  const stop = new AbortController()
  let loads = 0
  const run = serveInvitro(
    dir,
    stop.signal,
    async () => {
      loads++
      return [{ code: 'TEST' }]
    },
    () => {},
    login,
  )
  t.after(async () => {
    stop.abort()
    await run
    fs.rmSync(dir, { recursive: true, force: true })
  })
  const post = (body: unknown = { created: Date.now() }) => {
    const base = path.join(dir, randomUUID())
    atomic(base + '.login', body)
    return {
      request: base + '.login',
      ready: base + '.login-ready',
      result: base + '.login-result',
      response: async () => {
        await until(() => fs.existsSync(base + '.login-result'))
        return JSON.parse(fs.readFileSync(base + '.login-result', 'utf8'))
      },
    }
  }
  return { dir, post, loads: () => loads }
}

test('Вход через очередь выдаёт только готовность и успех, исключая параллельную обработку профиля', async (t) => {
  let finish = () => {}
  const { post, dir, loads } = queue(t, async (signal, ready) => {
    ready()
    await new Promise<void>((resolve) => {
      finish = resolve
      signal.addEventListener('abort', () => resolve(), { once: true })
    })
  })
  const first = post()
  await until(() => fs.existsSync(first.ready))
  assert.equal(fs.readFileSync(first.ready, 'utf8'), '1')
  assert.equal(bridgeReady(dir), true)
  const next = post()
  assert.match((await next.response()).error, /Уже выполняется запрос/)
  await assert.rejects(
    requestResults(dir, () => {}, signal),
    /Уже выполняется запрос/,
  )
  assert.equal(loads(), 0)
  assert.equal(fs.existsSync(first.result), false)
  finish()
  assert.deepEqual(await first.response(), { ok: true })
  assert.equal(fs.existsSync(first.ready), false)
  assert.deepEqual(await requestResults(dir, () => {}, signal), [{ code: 'TEST' }])
})

test('Удаление команды отменяет вход и убирает готовность без публикации результата', async (t) => {
  let closed = false
  const { post, dir } = queue(t, async (signal, ready) => {
    ready()
    await once(signal, 'abort')
    closed = true
  })
  const login = post()
  await until(() => fs.existsSync(login.ready))
  fs.unlinkSync(login.request)
  await until(() => closed && !fs.existsSync(login.ready))
  assert.equal(fs.existsSync(login.result), false)
  assert.ok(bridgeReady(dir))
})

test('Вход не принимает команды, адреса и старые запросы. Произвольные сообщения браузера скрыты', async (t) => {
  let calls = 0
  const { post } = queue(t, async () => {
    calls++
    throw Error('Внутренний адрес с секретом')
  })
  for (const request of [
    { created: Date.now(), url: root },
    { created: '0' },
    { created: Date.now() - 40000 },
    null,
  ]) {
    const attempt = post(request)
    const result = await attempt.response()
    assert.match(result.error, /устарел|неверный формат/)
    assert.equal(fs.existsSync(attempt.ready), false)
  }
  assert.equal(calls, 0)
  const failed = post()
  assert.deepEqual(await failed.response(), { error: 'ИНВИТРО не удалось открыть браузер' })
  assert.equal(calls, 1)
})
test('Окна вне ИНВИТРО закрываются. Навигация на посторонний сайт и передача файлов блокируются', async () => {
  const main = new EventEmitter()
  let routeHandler: (r: Route) => Promise<void>
  const context = Object.assign(new EventEmitter(), {
    route: async (_glob: string, handle: typeof routeHandler) => {
      routeHandler = handle
    },
    pages: () => [main],
  })
  await restrictPages(context as unknown as BrowserContext, main as unknown as Page)
  for (const [url, blocked] of [
    [root + '/login', false],
    ['https://www.invitro.ru/profile', false],
    ['https://lk3.invitro.ru.other.example.test/', true],
    ['http://lk3.invitro.ru/login', true],
    ['file:///test', true],
  ] as const) {
    let closed = false
    context.emit(
      'page',
      Object.assign(new EventEmitter(), {
        url: () => url,
        close: async () => {
          closed = true
        },
      }),
    )
    assert.equal(closed, blocked)
    let decision = ''
    await routeHandler!({
      request: () => ({
        url: () => url,
        isNavigationRequest: () => true,
        resourceType: () => 'document',
        frame: () => ({ parentFrame: () => null }),
      }),
      abort: async () => {
        decision = 'abort'
      },
      continue: async () => {
        decision = 'continue'
      },
    } as unknown as Route)
    assert.equal(decision, blocked ? 'abort' : 'continue')
  }
  let downloaded = true
  let files: unknown
  main.emit('download', {
    cancel: async () => {
      downloaded = false
    },
  })
  main.emit('filechooser', {
    setFiles: async (f: unknown) => {
      files = f
    },
  })
  assert.equal(downloaded, false)
  assert.deepEqual(files, [])
})
