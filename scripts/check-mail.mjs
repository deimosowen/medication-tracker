import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright-core'

const folder = process.env.JOURNAL_FIXTURE_DIR ?? ''
assert(/^\.tmp\/mail-qa-[a-f0-9]{16}$/.test(folder))
const baseURL = 'http://127.0.0.1:45494'
const secure = () => randomBytes(20).toString('base64url')
const fake = (name) => name + '-' + randomBytes(4).toString('hex') + '@example.invalid'
const first = fake('member'),
  another = fake('other'),
  recovery = fake('recovery'),
  contact = fake('contact')
const secret = secure(),
  changed = secure(),
  bootstrap = secure()
function messages() {
  const read = spawnSync(
    'docker',
    [
      'compose',
      '--project-directory',
      '.',
      '-p',
      folder.slice(5),
      '-f',
      folder + '/base.yaml',
      '-f',
      folder + '/mail.yaml',
      'exec',
      '-T',
      'mailer',
      'cat',
      '/tmp/outbox',
    ],
    { encoding: 'utf8', windowsHide: true },
  )
  assert.equal(read.status, 0)
  return read.stdout
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((s) => JSON.parse(s))
}
async function letter(address, title) {
  for (let attempt = 0; attempt < 14; attempt++) {
    const found = messages().findLast((row) => row.address === address && row.title === title)
    if (found) return found
    await delay(250)
  }
  throw Error('Expected a synthetic mail notice.')
}
const browser = await chromium.launch({
  channel: process.env.TEST_BROWSER ?? (process.platform === 'win32' ? 'msedge' : undefined),
  headless: true,
})
const errors = []
async function open(width) {
  const p = await browser.newPage({ baseURL, viewport: { width, height: 850 }, locale: 'ru-RU' })
  p.setDefaultTimeout(7500)
  p.on('pageerror', () => errors.push('client error'))
  return p
}
async function screen(p, name) {
  const logo = p.locator('header > img:visible, .brand > img:visible').first()
  await logo.waitFor()
  await logo.evaluate((img) => img.decode())
  assert.equal(await logo.evaluate((img) => img.naturalWidth), 48, 'logo ' + name)
  assert.deepEqual(
    await p.evaluate(async () =>
      Promise.all(
        Array.from(
          document.querySelectorAll('link[rel="icon"],link[rel="apple-touch-icon"]'),
          async (link) => {
            const icon = new Image()
            icon.src = link.href
            await icon.decode()
            return icon.naturalWidth > 0 && icon.naturalWidth === icon.naturalHeight
          },
        ),
      ),
    ),
    [true, true, true],
    'icons ' + name,
  )
  await p.evaluate(() => document.fonts.ready)
  assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'width ' + name)
  if (process.argv.includes('--pictures'))
    await p.screenshot({ path: '.tmp/mail-screens/' + name + '.png', fullPage: true })
}
async function submit(p, action, fields, want, visit = true) {
  if (visit) await p.goto('/auth/' + action)
  for (const [id, value] of Object.entries(fields)) await p.locator('#' + id).fill(value)
  const [res] = await Promise.all([
    p.waitForResponse((r) => r.request().method() === 'POST' && r.url() === baseURL + '/auth/' + action),
    p.locator('form[action="/auth/' + action + '"] .submit').click(),
  ])
  assert.equal(res.status(), want, 'Unexpected status at ' + action + ' (' + res.status() + ')')
  await p.waitForLoadState('domcontentloaded')
}
const token = (p) => p.locator('input[name=ticket]').getAttribute('value')
const pageId = (p) => p.locator('meta[name="journal-context"]').getAttribute('content')
async function account(p) {
  const res = await p.request.get('/api/account', {
    headers: { 'X-Medlog': 'local', 'X-Journal-Context': await pageId(p) },
  })
  assert.equal(res.status(), 200)
  return await res.json()
}
async function form(p, action, fields, expect) {
  const res = await p.request.post('/auth/' + action, {
    form: fields,
    headers: { Origin: baseURL },
    maxRedirects: 0,
  })
  assert.equal(res.status(), expect, 'Unexpected result ' + action + ' (' + res.status() + ')')
}
const pair = (password) => ({ password, confirm: password })
try {
  const member = await open(390),
    guest = await open(1366),
    owner = await open(360),
    other = await open(320)
  // Only the three icons should be readable before login, including requests without cookies.
  for (const [file, type] of [
    ['icon.svg', 'image/svg+xml'],
    ['favicon.ico', 'image/x-icon'],
    ['apple-touch-icon.png', 'image/png'],
  ]) {
    const url = '/' + file
    const response = await member.request.get(url + '?v=2')
    assert.equal(response.status(), 200)
    assert.equal(response.headers()['content-type'], type)
    assert.equal(response.headers()['set-cookie'], undefined)
    assert.deepEqual(await response.body(), readFileSync('public/' + file))
    assert.equal((await member.request.head(url)).status(), 200)
  }
  for (const path of [
    '/assets/example.js',
    '/other.svg',
    '/fonts/golos-text-cyrillic-wght-normal.woff2',
    '/api/profile',
  ]) {
    assert.equal((await member.request.get(path)).status(), 401, path)
  }
  await member.goto('/auth/register')
  assert.equal(await member.locator('#password').count(), 0)
  await screen(member, 'register')
  await submit(member, 'register', { email: first.toUpperCase() }, 200, false)
  await member.locator('#otp').waitFor()
  const firstTicket = await token(member)
  await screen(member, 'verify')
  const signup = (await letter(first, 'Подтверждение регистрации')).code
  assert(signup.length === 8)
  assert(!(await member.content()).includes(signup))
  assert.equal((await member.request.get('/api/data')).status(), 401)
  await form(guest, 'register', { login: 'unverified', ...pair(secret) }, 400)
  await form(guest, 'reset', { ticket: firstTicket, otp: signup, ...pair(secret) }, 400)
  const wrong = signup === '00000000' ? '11111111' : '00000000'
  await submit(member, 'verify', { otp: wrong, ...pair(secret) }, 400, false)
  await submit(member, 'verify', { otp: signup, ...pair(secret) }, 303, false)
  await member.locator('.mailStatus').waitFor()
  const who = await account(member)
  assert(who.verifiedEmail === first && who.owner === false && who.login === first)
  await screen(member, 'member')
  for (const font of ['cyrillic', 'latin']) {
    const file = 'fonts/golos-text-' + font + '-wght-normal.woff2'
    const response = await member.request.get('/' + file)
    assert.equal(response.status(), 200)
    assert.deepEqual(await response.body(), readFileSync('public/' + file))
  }
  await form(guest, 'verify', { ticket: firstTicket, otp: signup, ...pair(secret) }, 400)
  await submit(other, 'register', { email: first }, 200)
  assert.equal(await other.locator('#otp').count(), 1)
  await submit(guest, 'forgot', { email: another }, 200)
  const notice = await guest.locator('main p').first().innerText()
  await guest.goto('/auth/forgot')
  await screen(guest, 'forgot')
  await submit(guest, 'forgot', { email: first }, 200, false)
  assert.equal(await guest.locator('main p').first().innerText(), notice)
  await screen(guest, 'reset')
  const reset = (await letter(first, 'Восстановление пароля')).code
  const resetTicket = await token(guest)
  const former = await pageId(member)
  await submit(guest, 'reset', { otp: reset, ...pair(changed) }, 303, false)
  await letter(first, 'Пароль изменён')
  assert.equal(
    (
      await member.request.get('/api/data', { headers: { 'X-Medlog': 'local', 'X-Journal-Context': former } })
    ).status(),
    401,
  )
  await form(other, 'reset', { ticket: resetTicket, otp: reset, ...pair(secret) }, 400)
  await submit(guest, 'login', { login: first, password: changed }, 303)
  assert.equal((await account(guest)).verifiedEmail, first)
  const setup = readFileSync(folder + '/access/owner-code.txt', 'utf8').trim()
  await submit(owner, 'recover', { login: 'owner', code: setup, ...pair(bootstrap) }, 303)
  await submit(owner, 'login', { login: 'owner', password: bootstrap }, 303)
  const initial = await account(owner)
  assert(initial.owner && !initial.verifiedEmail)
  await owner.goto('/#/profile')
  await owner.locator('#profile-email').fill(contact)
  const [saved] = await Promise.all([
    owner.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/api/profile')),
    owner.locator('.profileForm button[type=submit]').click(),
  ])
  assert.equal(saved.status(), 200)
  assert.equal((await account(owner)).verifiedEmail, null)
  await submit(other, 'forgot', { email: contact }, 200)
  await owner.locator('a[href="/auth/email"]').click()
  await screen(owner, 'bind')
  await submit(owner, 'email', { current: bootstrap, email: recovery }, 200, false)
  const binding = (await letter(recovery, 'Подтверждение электронной почты')).code
  await screen(owner, 'confirm')
  await submit(owner, 'verify-email', { otp: binding }, 303, false)
  await owner.locator('.mailStatus').waitFor()
  const bound = await account(owner)
  assert(bound.verifiedEmail === recovery && bound.login === 'owner' && bound.owner)
  await submit(other, 'login', { login: recovery, password: bootstrap }, 303)
  assert.equal((await account(other)).owner, true)
  const all = messages()
  assert(!all.some((x) => x.address === contact || x.address === another))
  assert.equal(all.filter((x) => x.title === 'Подтверждение регистрации').length, 1)
  assert.deepEqual(errors, [])
  console.log(
    'OK: email-first registration, blocked bypass, code purpose, wrong code, replay protection, equivalent recovery screens, session revocation, owner verification and isolated contact email.',
  )
} finally {
  await browser.close()
}
