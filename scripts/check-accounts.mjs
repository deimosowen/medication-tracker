import { strict as assert } from 'node:assert'
import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import ExcelJS from 'exceljs'
import { chromium } from 'playwright-core'

// Only use a fresh, disposable loopback Compose stack. Never target a real journal.
const baseURL = 'http://127.0.0.1:45493'
const tmp = process.env.JOURNAL_FIXTURE_DIR ?? '.tmp/testdata'
assert(/^\.tmp\/(testdata|journal-qa-[a-f0-9]{16})$/.test(tmp))
if (!process.argv.includes('--fixture') || !fs.existsSync(tmp + '/access/owner-code.txt'))
  throw Error('Start the isolated accounts fixture first.')
const password = () => randomBytes(24).toString('base64url')
const suffix = randomBytes(5).toString('hex')
const login = 'demo-' + suffix
const other = 'second-' + suffix
const secret = password()
const changed = password()
const events = []
const browser = await chromium.launch({
  channel: process.env.TEST_BROWSER ?? (process.platform === 'win32' ? 'msedge' : undefined),
  headless: true,
})
const page = async (width = 1366) => {
  const p = await browser.newPage({ baseURL, viewport: { width, height: 850 }, locale: 'ru-RU' })
  p.setDefaultTimeout(7500)
  p.on('pageerror', () => events.push('client error'))
  return p
}
async function capture(p, name) {
  await p.evaluate(() => document.fonts.ready)
  assert(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    'horizontal overflow ' + name,
  )
  if (process.argv.includes('--pictures'))
    await p.screenshot({ path: '.tmp/accounts/' + name + '.png', fullPage: true })
}
async function submit(p, action, values) {
  await p.goto('/auth/' + action)
  for (const [field, value] of Object.entries(values)) await p.locator('#' + field).fill(value)
  const [res] = await Promise.all([
    p.waitForResponse((r) => r.request().method() === 'POST' && r.url() === baseURL + '/auth/' + action),
    p.locator('button[type=submit]').click(),
  ])
  await p.waitForLoadState('domcontentloaded')
  return res.status()
}
const authData = (user, pass) => ({ login: user, password: pass, confirm: pass })
const context = (p) => p.locator('meta[name=journal-context]').getAttribute('content')
async function api(p, area, body, rev, marker, want = 200) {
  const req = await p.request.fetch('/api/' + area, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      Origin: baseURL,
      'X-Medlog': 'local',
      'X-Journal-Context': marker ?? (await context(p)),
      ...(rev === undefined ? {} : { 'X-Revision': String(rev) }),
    },
    data: body,
    maxRedirects: 0,
  })
  assert.equal(req.status(), want, 'unexpected API status for ' + area + ' (' + req.status() + ')')
  return req.json()
}
const checkOwner = (p) => api(p, 'account').then((a) => a.owner)
function records(tag) {
  const date = '2024-01-15',
    time = ''
  return {
    drugs: [{ id: 'sample', name: 'Sample ' + tag, form: 'tablet', unit: 'мг', color: 1 }],
    packs: [{ id: 'pack', drugId: 'sample', kind: 'tablet', size: 10, strength: 1 }],
    lots: [{ id: 'lot', packId: 'pack', date, count: 1, open: 0, expiry: null, note: tag }],
    entries: [{ id: 'entry', drugId: 'sample', date, time, amount: 1, state: 'planned', note: tag }],
    notes: [{ id: 'sample', date, time, note: tag, weight: null, sys: null, dia: null, pulse: null }],
    labs: [
      {
        id: 'lab',
        date,
        time,
        code: '',
        name: tag,
        value: '1',
        unit: '',
        low: null,
        high: null,
        ref: '',
        flag: null,
        comment: '',
        order: '',
        origin: 'manual',
      },
    ],
  }
}
try {
  const a = await page(),
    b = await page(390),
    guest = await page(320)
  for (const path of [
    '/api/account',
    '/api/data',
    '/api/profile',
    '/api/overview',
    '/api/sync',
    '/api/invitro/display',
    '/assets/main.js',
  ]) {
    const r = await guest.request.get(path)
    assert.equal(r.status(), 401)
  }
  await a.goto('/')
  await capture(a, 'login')
  await b.goto('/auth/register')
  await capture(b, 'register')
  await guest.goto('/auth/recover')
  await capture(guest, 'recover')
  assert.equal(await submit(a, 'register', authData(login, secret)), 303)
  await a.locator('.accountId').waitFor()
  await capture(a, 'account')
  assert.equal(await submit(b, 'register', authData(other, secret)), 303)
  await b.locator('.accountId').waitFor()
  await capture(b, 'profile-mobile')
  assert.equal(await submit(guest, 'register', authData(login.toUpperCase(), secret)), 409)
  assert.equal(await submit(guest, 'register', authData('owner', secret)), 400)
  const old = await context(a)
  assert.notEqual(old, await context(b))
  assert.equal(await checkOwner(a), false)
  assert.equal(await checkOwner(b), false)
  await a.locator('#profile-firstName').fill('Example')
  const [saved] = await Promise.all([
    a.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/api/profile')),
    a.locator('.profileForm button[type=submit]').click(),
  ])
  assert.equal(saved.status(), 200)
  assert.equal((await api(a, 'profile')).value.firstName, 'Example')
  assert.equal((await api(b, 'profile')).value.firstName, '')
  await api(a, 'overview', { indicators: ['sample'], showLevel: false }, 0)
  assert.equal((await api(b, 'overview')).value.indicators, null)
  const one = await api(a, 'change', { put: records('Alpha') }, 0)
  assert.equal(one.rev, 1)
  for (const list of Object.keys(records(''))) {
    assert.equal(one[list].length, 1)
    assert.equal((await api(b, 'data'))[list].length, 0)
  }
  await api(b, 'change', { put: records('Beta') }, 0)
  await api(b, 'change', { put: records('Stale') }, 1, old, 401)
  await api(a, 'change', { put: records('Stale') }, 0, undefined, 409)
  await api(a, 'restore', one, 1)
  assert.equal((await api(a, 'data')).labs[0].name, 'Alpha')
  assert.equal((await api(b, 'data')).labs[0].name, 'Beta')
  const wb = new ExcelJS.Workbook()
  const sheet = wb.addWorksheet('Demo')
  sheet.addRow(['Дата', 'Sample', 'Анализы'])
  sheet.addRow(['14.01.2024', '1 мг', ''])
  const workbook = await wb.xlsx.writeBuffer()
  const pre = await a.request.post('/api/sheet', {
    headers: {
      Origin: baseURL,
      'X-Medlog': 'local',
      'X-Journal-Context': await context(a),
      'X-Revision': '2',
    },
    data: Buffer.from(workbook),
  })
  assert.equal(pre.status(), 200)
  assert.equal((await pre.json()).entries, 1)
  const oldB = await context(b)
  const race = await Promise.all(
    [1, 2].map((n) =>
      b.request
        .post('/api/change', {
          headers: { Origin: baseURL, 'X-Medlog': 'local', 'X-Journal-Context': oldB, 'X-Revision': '1' },
          data: { put: records('Beta' + n) },
        })
        .then((r) => r.status()),
    ),
  )
  assert.deepEqual(race.sort(), [200, 409])
  await b.goto('/#/labs')
  await b.getByText('Из PDF', { exact: true }).first().waitFor()
  assert.equal(await b.locator('.syncCard').count(), 0)
  assert.equal(await b.getByText(/Войти в ИНВИТРО|Обновить из ИНВИТРО/).count(), 0)
  await capture(b, 'labs-mobile')
  for (const action of ['sync', 'cancel', 'invitro/open', 'invitro/status', 'invitro/close', 'insights']) {
    await api(b, action, {}, 2, undefined, 403)
  }
  const loginB = await context(b)
  await b.locator('.remoteLogout:visible').first().click()
  await b.locator('form[action="/auth/login"]').waitFor()
  await api(b, 'data', undefined, undefined, loginB, 401)
  assert.equal(await submit(b, 'login', { login, password: secret }), 303)
  const second = await context(b)
  await api(b, 'restore', one, 2, loginB, 401)
  assert.equal((await api(b, 'data')).notes[0].note, 'Alpha')
  assert.equal(await submit(a, 'recovery', { current: secret }), 200)
  const code = await a.locator('code#code').innerText()
  assert(code.length === 32)
  assert.equal(await submit(guest, 'recover', { ...authData(login, changed), code }), 303)
  await api(a, 'data', undefined, undefined, old, 401)
  await api(b, 'data', undefined, undefined, second, 401)
  assert.equal(await submit(guest, 'recover', { ...authData(login, secret), code }), 400)
  assert.equal(await submit(a, 'login', { login, password: secret }), 401)
  assert.equal(await submit(a, 'login', { login, password: changed }), 303)
  await context(a)
  const renamed = 'renamed-' + suffix
  assert.equal(await submit(a, 'rename', { login: renamed, current: changed }), 303)
  assert.equal(await submit(a, 'login', { login: renamed, password: changed }), 303)
  assert.equal((await api(a, 'profile')).value.firstName, 'Example')
  const final = password()
  assert.equal(await submit(a, 'password', { current: changed, password: final, confirm: final }), 303)
  assert.equal(await submit(a, 'login', { login: renamed, password: final }), 303)
  assert.equal((await api(a, 'data')).drugs[0].name, 'Sample Alpha')
  if (process.argv.includes('--activate')) {
    const setup = fs.readFileSync(tmp + '/access/owner-code.txt', 'utf8').trim()
    const ownerPass = password()
    assert.equal(await submit(guest, 'recover', { ...authData('owner', ownerPass), code: setup }), 303)
    assert.equal(await submit(guest, 'login', { login: 'owner', password: ownerPass }), 303)
    assert.equal(await checkOwner(guest), true)
    await guest.locator('.syncCard').waitFor({ state: 'attached' })
    assert.equal((await api(guest, 'data')).entries.length, 0)
  }
  assert.deepEqual(events, [])
  console.log(
    'OK: browser registration, owner access, account isolation, stale sessions, inventory, labs, backup, concurrency, recovery, login and password changes.',
  )
} finally {
  await browser.close()
}
