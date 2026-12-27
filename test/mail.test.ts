import { strict as assert } from 'node:assert'
import { randomBytes } from 'node:crypto'
import test from 'node:test'
import { mailAddress, mailService, type Notice } from '../server/mail.js'
import { letter, resendSender } from '../server/relay.js'
import { authPage } from '../server/auth-page.js'
import type { MailAccounts } from '../server/database.js'

test('Почтовый адрес нормализуется, одиночный получатель не допускает заголовки и списки', () => {
  assert.equal(mailAddress('  Test+A@EXAMPLE.INVALID '), 'test+a@example.invalid')
  for (const s of [
    'a',
    'user@',
    '@example.invalid',
    'a..b@example.invalid',
    'x@-test.invalid',
    'x@domain',
    'x@a.b\nBcc: other@example.invalid',
    'a@example.invalid,b@example.invalid',
    'user <x@example.invalid>',
    'x@a..b',
    'user@127.0.0.1',
    'a'.repeat(65) + '@example.invalid',
  ])
    assert.equal(mailAddress(s), '')
})
test('Код связан с назначением и случайным запросом. Хранилище не получает открытый код или номер формы', async () => {
  const notices: Notice[] = []
  const calls: string[][] = []
  const db: MailAccounts = {
    async issueEmail(_action, _address, addressKey, ticket, proof) {
      calls.push([addressKey, ticket, proof])
      return 'send'
    },
    async completeEmail(_action, ticket, proof) {
      if (calls[0][1] === ticket && calls[0][2] === proof)
        return { account_id: 'verified', previous_email: null }
      return null
    },
  }
  const out = mailService(db, async (notice) => {
    if (notice) notices.push(notice)
    return true
  })
  const { ticket } = await out.issue('signup', 'first@example.invalid')
  const notice = notices[0]
  assert(notice.kind === 'signup')
  assert.match(notice.code, /^[0-9]{8}$/)
  assert(calls[0].every((key) => /^[a-f0-9]{64}$/.test(key) && key !== ticket))
  assert.equal(await out.confirm('reset', ticket, notice.code), null)
  assert.equal(await out.confirm('signup', randomBytes(32).toString('base64url'), notice.code), null)
  assert.equal(await out.confirm('signup', ticket, notice.code), 'verified')
  const offline = mailService(db, async () => {
    throw Error('offline')
  })
  assert.equal((await offline.issue('signup', 'second@example.invalid')).status, 'offline')
})
test('Письмо Resend отправляется только на фиксированный HTTPS адрес и не содержит ни профиля, ни данных входа', async () => {
  const fake = randomBytes(24).toString('base64url')
  const sample: Notice = { kind: 'reset', to: 'sample@example.invalid', code: '01234567' }
  let called = false
  const send = resendSender(
    'sender@example.invalid',
    () => fake,
    async (url, params) => {
      called = true
      assert.equal(String(url), 'https://api.resend.com/emails')
      assert.equal(params?.method, 'POST')
      assert.equal(params?.redirect, 'error')
      const h = new Headers(params?.headers)
      assert(h.get('Authorization') === 'Bearer ' + fake)
      assert(h.get('Idempotency-Key'))
      const raw = String(params?.body)
      assert(!raw.includes(fake))
      const payload = JSON.parse(raw)
      assert.deepEqual(payload.to, [sample.to])
      assert(!payload.subject.includes(sample.code))
      assert(payload.text.includes(sample.code) && payload.html.includes(sample.code))
      assert(!payload.html.includes(sample.to))
      assert(!/лекарств|анализ|тестостерон|инъекци|инвитро|href=|<img/i.test(raw))
      return new Response('{}', { status: 200 })
    },
  )
  await send(sample)
  assert(called)
  for (const kind of ['password-updated', 'email-updated'] as const) {
    const n = letter({ kind, to: sample.to })
    assert(!n.text.includes(sample.to))
    assert(!n.text.includes('undefined'))
  }
})
test('Регистрация с подтверждением запрашивает пароль только после отправки кода', () => {
  const first = authPage({ kind: 'register', nonce: 'test', mailEnabled: true })
  assert.match(first, /name="email"/)
  assert.doesNotMatch(first, /name="password"/)
  const second = authPage({
    kind: 'verify',
    nonce: 'test',
    mailEnabled: true,
    email: '<test>@example.invalid',
    ticket: 'test',
  })
  assert.match(second, /autocomplete="one-time-code"/)
  assert.match(second, /name="password"/)
  assert.doesNotMatch(second, /<test>/)
  const login = authPage({ kind: 'login', nonce: 'test', mailEnabled: true })
  assert.match(login, /href="\/auth\/forgot"/)
  const forgot = authPage({ kind: 'forgot', nonce: 'test', mailEnabled: true })
  assert.match(forgot, /href="\/auth\/recover"/)
})
