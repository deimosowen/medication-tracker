import { strict as assert } from 'node:assert'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import test, { type TestContext } from 'node:test'
import { authPage, type FormKind } from '../server/auth-page.js'
import type { Accounts } from '../server/database.js'
import { createAuth, createVerifier } from '../server/auth.js'

const host = 'medlog.example.test'
const origin = 'https://' + host
const outside = 'other.example.test'
const makePassword = (length = 24) => ('Aa0+&=' + randomBytes(length).toString('base64url')).slice(0, length)

type Options = {
  host?: string
  origin?: string | null
  cookie?: string
  form?: Record<string, string>
}
type Reply = { status: number; html: string; cookies: string[] }

async function fixture(t: TestContext) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'medlog-auth-test-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'password')
  const password = makePassword()
  const verifier = await createVerifier(password)
  assert.ok(verifier && !verifier.includes(password))
  fs.writeFileSync(file, verifier, { flag: 'wx', mode: 0o600 })
  const sessions = new Set<string>()
  const read = () => fs.readFileSync(file, 'utf8')
  const accounts: Accounts = {
    async credentials(name) {
      return name === 'demo' ? { id: 'one', verifier: read() } : null
    },
    async register() {
      return null
    },
    async start(id, expected, key) {
      if (id !== 'one' || expected !== read()) return false
      sessions.add(key)
      return true
    },
    async session(key) {
      return sessions.has(key)
        ? {
            id: 'one',
            login: 'demo',
            owner: true,
            context: 'test-context',
            recovery: false,
            expires: Date.now() + 60000,
          }
        : null
    },
    async end(key) {
      sessions.delete(key)
    },
    async edit(key, expected, field, value) {
      if (!sessions.has(key) || field !== 'password' || expected !== read()) return false
      fs.writeFileSync(file, value)
      sessions.clear()
      return true
    },
    async recover() {
      return null
    },
  }
  let auth = createAuth(origin, accounts)
  const server = http.createServer((req, res) => {
    void auth(req, res).then(
      (allowed) => {
        if (allowed) res.writeHead(204).end()
        else if (!res.writableEnded) res.writeHead(500).end()
      },
      () => res.destroy(),
    )
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())))
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const port = address.port

  function send(route: string, opts: Options = {}): Promise<Reply> {
    const body =
      opts.form &&
      new URLSearchParams({
        ...(route === '/auth/login' ? { login: 'demo' } : { context: 'test-context' }),
        ...opts.form,
      }).toString()
    const headers: Record<string, string> = { Host: opts.host ?? host }
    if (opts.origin !== null) headers.Origin = opts.origin ?? origin
    if (opts.cookie) headers.Cookie = opts.cookie
    if (body !== undefined) {
      headers['Content-Type'] = 'application/x-www-form-urlencoded'
      headers['Content-Length'] = String(Buffer.byteLength(body))
    }
    // Host и Origin имитируют прокси. Сетевой адрес всегда локальный, редиректы не выполняются.
    return new Promise((resolve, reject) => {
      const request = http.request(
        {
          hostname: '127.0.0.1',
          port,
          path: route,
          method: opts.form ? 'POST' : 'GET',
          headers,
          agent: false,
        },
        (res) => {
          let html = ''
          res.setEncoding('utf8')
          res.on('data', (text: string) => {
            html += text
          })
          res.once('error', reject)
          res.once('end', () =>
            resolve({
              status: res.statusCode ?? 0,
              html,
              cookies: res.headers['set-cookie'] ?? [],
            }),
          )
        },
      )
      request.once('error', reject)
      request.setTimeout(8000, () => request.destroy(Error('Истекло время ожидания тестового сервера')))
      request.end(body)
    })
  }
  async function login(value = password) {
    const reply = await send('/auth/login', { form: { password: value } })
    assert.equal(reply.status, 303)
    const cookie = reply.cookies.find((line) => line.startsWith('__Host-'))
    assert.ok(cookie)
    assert.match(cookie, /^__Host-[^=; ]+=[^; ]+/)
    for (const attr of ['Secure', 'HttpOnly', 'SameSite=Strict', 'Path=/']) {
      assert.ok(
        cookie.split(';').some((s) => s.trim().toLowerCase() === attr.toLowerCase()),
        attr,
      )
    }
    assert.doesNotMatch(cookie, /;\s*Domain=/i)
    return cookie.split(';')[0]
  }
  const restart = () => {
    auth = createAuth(origin, accounts)
  }
  return { send, login, password, file, restart }
}

test('Гостю доступна форма входа. Защищённые запросы и файлы приложения требуют сессию', async (t) => {
  const { send } = await fixture(t)
  const root = await send('/')
  assert.equal(root.status, 200)
  assert.match(root.html, /<form\b[^>]*action\s*=\s*["']?\/auth\/login\b/i)
  assert.match(root.html, /<form\b[^>]*method\s*=\s*["']?post\b/i)
  assert.match(root.html, /<input\b[^>]*name\s*=\s*["']?password\b/i)
  for (const route of ['/api/data', '/api/overview', '/api/profile']) {
    assert.equal((await send(route)).status, 401)
    assert.equal((await send(route, { form: {} })).status, 401)
  }
  assert.equal((await send('/assets/app.js')).status, 401)
  assert.equal((await send('/assets/app.css')).status, 401)
})

test('Проверяются Host и Origin, включая пустой и отсутствующий Origin формы', async (t) => {
  const { send, password, login } = await fixture(t)
  assert.equal((await send('/', { host: outside })).status, 403)
  const form = { password }
  assert.equal((await send('/auth/login', { form, host: outside })).status, 403)
  for (const invalid of ['https://' + outside, 'http://' + host, 'null', '', null]) {
    assert.equal((await send('/auth/login', { form, origin: invalid })).status, 403)
  }
  const cookie = await login()
  assert.equal((await send('/api/data', { cookie, host: outside })).status, 403)
  for (const route of ['/api/data', '/api/overview', '/api/profile', '/auth/logout', '/auth/password']) {
    assert.equal((await send(route, { cookie, origin: 'https://' + outside, form: {} })).status, 403)
  }
  assert.equal((await send('/api/data', { cookie })).status, 204)
})

test('После верного пароля сессия открывает журнал. Выход аннулирует её на сервере', async (t) => {
  const { send, login } = await fixture(t)
  const failed = await send('/auth/login', { form: { password: makePassword() } })
  assert.equal(failed.status, 401)
  const cookie = await login()
  assert.equal((await send('/', { cookie })).status, 204)
  for (const route of ['/api/data', '/api/overview', '/api/profile']) {
    assert.equal((await send(route, { cookie })).status, 204)
    assert.equal((await send(route, { cookie, form: {} })).status, 204)
  }
  assert.equal((await send('/auth/logout', { cookie, form: {} })).status, 303)
  for (const route of ['/api/data', '/api/overview', '/api/profile']) {
    assert.equal((await send(route, { cookie })).status, 401)
  }
})

test('Ошибки текущего пароля, длины и подтверждения не меняют сохранённый пароль', async (t) => {
  const { send, login, file, password: current } = await fixture(t)
  const cookie = await login()
  const before = fs.readFileSync(file, 'utf8')
  const valid = makePassword()
  const short = makePassword(14)
  const long = makePassword(129)
  for (const form of [
    { current, password: short, confirm: short },
    { current, password: long, confirm: long },
    { current, password: valid, confirm: makePassword() },
    { current: makePassword(), password: valid, confirm: valid },
  ]) {
    const { status } = await send('/auth/password', { cookie, form })
    assert.ok([400, 401, 403, 422].includes(status), 'Ожидался отказ при некорректной форме')
    assert.equal(fs.readFileSync(file, 'utf8'), before)
  }
  await login(current)
})

test('Смена пароля принимает обе границы длины, отзывает все сессии и требует повторного входа', async (t) => {
  const { send, login, password, file, restart } = await fixture(t)
  let current = password
  for (const length of [15, 128]) {
    const first = await login(current)
    const other = await login(current)
    assert.notEqual(first, other)
    assert.equal((await send('/api/data', { cookie: first })).status, 204)
    const next = makePassword(length)
    const reply = await send('/auth/password', {
      cookie: first,
      form: { current, password: next, confirm: next },
    })
    assert.equal(reply.status, 303)
    for (const cookie of [first, other, ...reply.cookies.map((line) => line.split(';')[0])]) {
      assert.equal((await send('/api/data', { cookie })).status, 401)
    }
    assert.ok(!fs.readFileSync(file, 'utf8').includes(next))
    assert.equal((await send('/auth/login', { form: { password: current } })).status, 401)
    restart()
    await login(next)
    current = next
  }
})

test('Не позднее седьмого неверного пароля с одного адреса сервер возвращает 429', async (t) => {
  const { send } = await fixture(t)
  for (let attempt = 1; attempt <= 7; attempt++) {
    const { status } = await send('/auth/login', { form: { password: makePassword() } })
    if (status === 429) {
      assert.ok(attempt > 1)
      return
    }
    assert.equal(status, 401)
  }
  assert.fail('Сервер позволил больше шести попыток с одного адреса')
})

test('Все формы входа и восстановления используют те же иконки, что и журнал', () => {
  const links = (html: string) =>
    [...html.matchAll(/<link rel="(?:apple-touch-)?icon" href="([^"]+)"/g)].map((m) => m[1])
  const expected = links(fs.readFileSync('index.html', 'utf8'))
  assert.deepEqual(
    expected.map((s) => s.split('?')[0]),
    ['/favicon.ico', '/icon.svg', '/apple-touch-icon.png'],
  )
  const kinds: FormKind[] = [
    'login',
    'register',
    'password',
    'rename',
    'recover',
    'recovery',
    'issued',
    'email',
    'verify-email',
    'forgot',
    'reset',
    'verify',
  ]
  for (const kind of kinds) {
    const html = authPage({ kind, nonce: 'test', mailEnabled: true })
    assert.deepEqual(links(html), expected, kind)
    assert.ok(html.includes('<header><img src="' + expected[1] + '"'), kind)
  }
})
