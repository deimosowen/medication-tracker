import { test, expect, type APIRequestContext, type Page } from '@playwright/test'
import { today, plusDays, fullDate } from '../../shared/dates'
import { emptyDb, newLab, newEntry } from '../../shared/model'
import { blankProfile, defaultDashboard } from '../../shared/preferences'

const headers = { 'X-Medlog': 'local' }
const at = today()
const date = (lag: number) => plusDays(at, -lag)
function examples(n = 8) {
  const d = emptyDb(at)
  d.drugs.push({
    id: 'h',
    form: 'injection',
    name: 'Энантат',
    unit: 'мг',
    aliases: [],
    color: 0,
    note: '',
    archived: false,
  })
  for (let i = 0; i < n; i++) {
    const ago = 20 * (n - i)
    d.entries.push({
      ...newEntry('h', date(ago + (i % 5) + 1)),
      time: '12:00',
      state: 'recorded',
      sourceKey: 'r' + i,
      amount: 42,
    })
    d.labs.push({
      ...newLab(date(ago)),
      code: '64TES',
      name: 'Тестостерон',
      time: '08:00',
      value: String(19 + i),
      unit: 'нмоль/л',
    })
  }
  d.entries.push({ ...newEntry('h', date(2)), time: '12:00', amount: 42, state: 'done', debit: false })
  d.labs.push(
    { ...newLab(date(11)), code: 'FERR', name: 'Ферритин', value: '60', unit: 'мкг/л' },
    { ...newLab(date(4)), code: 'FERR', name: 'Ферритин', value: '63', unit: 'мкг/л' },
    { ...newLab(date(1)), code: '', name: 'Показатель без кода', value: '<5', unit: 'г/л' },
  )
  return d
}
async function get(request: APIRequestContext, name: string) {
  const res = await request.get('/api/' + name, { headers })
  expect(res.url()).toMatch(/^http:\/\/127\.0\.0\.1:45491\//)
  expect(res.ok()).toBeTruthy()
  expect(res.headers()['cache-control']).toContain('no-store')
  return res.json()
}
async function set(request: APIRequestContext, name: string, data: unknown) {
  const before = await get(request, name === 'restore' ? 'data' : name)
  const res = await request.post('/api/' + name, {
    headers: { ...headers, 'X-Revision': String(before.rev) },
    data,
  })
  expect(res.ok(), res.ok() ? '' : await res.text()).toBeTruthy()
}
async function reset(request: APIRequestContext) {
  await set(request, 'profile', blankProfile)
  await set(request, 'overview', defaultDashboard)
}
async function home(page: Page) {
  await page.goto('/#/home')
  await expect(page.locator('.labBox')).toBeVisible()
}
const errors: string[] = []
test.beforeEach(async ({ request, page }) => {
  errors.length = 0
  page.on('pageerror', (e) => errors.push(e.message))
  await reset(request)
  await set(request, 'restore', examples())
})
test.afterEach(async ({ request }) => {
  await reset(request)
  expect(errors).toEqual([])
})

test('Оценка на главной обновляется по часам, не зависит от выбранного дня и совпадает с аналитикой', async ({
  page,
  request,
}) => {
  const before = await get(request, 'data')
  const profileRequests: string[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/api/profile')) profileRequests.push(r.method())
  })
  await page.clock.setFixedTime(new Date(at + 'T10:13:00'))
  await home(page)
  const current = page.locator('.currentLevel')
  await expect(current.locator('time')).toHaveText('10:13')
  await expect(current.locator('.currentNumber')).toContainText('нмоль/л')
  await expect(current.locator('.currentStats strong')).toHaveCount(2)
  await expect(current).toContainText('5 проверок')
  await page.locator('.weekItem[aria-pressed=false]').first().click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(current.locator('time')).toHaveAttribute('datetime', at + 'T10:13')
  await page.clock.setFixedTime(new Date(at + 'T13:32:00'))
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(current.locator('time')).toHaveText('13:32')
  const level = await current.locator('.currentNumber b').innerText()
  const stats = await current.locator('.currentStats strong').allTextContents()
  await current.locator('button').first().click()
  await expect(page.locator('.lcNumber b')).toHaveText(level)
  await expect(page.locator('.lcStats strong')).toHaveText(stats)
  await expect(page.getByLabel('Время расчёта')).toHaveValue('13:32')
  expect(await get(request, 'data')).toEqual(before)
  expect(profileRequests).toEqual([])
})

test('При недостатке истории чисел нет, при отсутствии проверок нет нулевой погрешности', async ({
  page,
  request,
}) => {
  await set(request, 'restore', examples(1))
  await home(page)
  await expect(page.locator('.currentEmpty')).toContainText('минимум три')
  await expect(page.locator('.currentNumber')).toHaveCount(0)
  await set(request, 'restore', examples(3))
  await page.reload()
  await expect(page.locator('.currentStats')).toContainText('Пока нет проверок')
  await expect(page.locator('.currentStats strong')).toHaveCount(1)
  await page.getByRole('button', { name: 'Настроить обзор' }).click()
  const modal = page.getByRole('dialog')
  await modal.getByRole('switch').uncheck()
  await modal.getByRole('button', { name: 'Применить' }).click()
  await expect(modal).toBeHidden()
  await page.reload()
  await expect(page.locator('.labBox')).toBeVisible()
  await expect(page.locator('.currentLevel')).toHaveCount(0)
  expect((await get(request, 'overview')).value).toEqual({ showLevel: false, indicators: null })
  await page.goto('/#/profile')
  await page.locator('.profileShortcuts button').last().click()
  await modal.getByRole('switch').check()
  await modal.getByRole('button', { name: 'Применить' }).click()
  await expect(page.locator('.currentLevel')).toBeVisible()
})

test('Поиск и порядок показателей из разных визитов сохраняются на другом устройстве и после восстановления', async ({
  page,
  request,
  browser,
  baseURL,
}) => {
  await page.setViewportSize({ width: 320, height: 680 })
  const original = await get(request, 'data')
  await home(page)
  await expect(page.locator('.readingName b')).toHaveText(['Показатель без кода'])
  await page.getByRole('button', { name: 'Выбрать показатели', exact: true }).click()
  const modal = page.getByRole('dialog')
  const search = modal.getByRole('searchbox')
  await search.fill('fErR')
  await modal.getByRole('button', { name: /Добавить · Ферритин/ }).click()
  await search.fill('тесто')
  await modal.getByRole('button', { name: /Добавить · Тестостерон/ }).click()
  await search.fill('')
  await modal.getByRole('button', { name: /Добавить · Показатель без кода/ }).click()
  await modal.getByRole('button', { name: 'Выше · Тестостерон' }).click()
  await modal.getByRole('button', { name: 'Сохранить' }).click()
  await expect(modal).toBeHidden()
  await expect(page.locator('.readingName b')).toHaveText(['Тестостерон', 'Ферритин', 'Показатель без кода'])
  await expect(page.locator('.readingName time')).toHaveText([
    fullDate(date(20)),
    fullDate(date(4)),
    fullDate(date(1)),
  ])
  await expect(page.locator('.reading .labValue b')).toHaveText(['26', '63', '<5'])
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toMatch(/64TES|FERR|показатель/i)
  expect(await get(request, 'data')).toEqual(original)
  await set(request, 'restore', examples())
  const desktop = await browser.newPage({ baseURL })
  try {
    await home(desktop)
    await expect(desktop.locator('.readingName b')).toHaveText([
      'Тестостерон',
      'Ферритин',
      'Показатель без кода',
    ])
    await desktop.locator('.selectReadings').click()
    await desktop.getByRole('button', { name: 'Убрать · Тестостерон' }).click()
    await desktop.keyboard.press('Escape')
    await expect(desktop.locator('.readingName b')).toHaveCount(3)
    await desktop.locator('.selectReadings').click()
    await desktop.getByRole('button', { name: 'Последний визит' }).click()
    await desktop.getByRole('button', { name: 'Сохранить', exact: true }).click()
    await expect(desktop.locator('.readingName b')).toHaveText(['Показатель без кода'])
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(page.locator('.readingName b')).toHaveText(['Показатель без кода'])
  } finally {
    await desktop.close()
  }
})
test('Профиль на телефоне сохраняется отдельно, предупреждает о потере правок и очищается по подтверждению', async ({
  page,
  request,
}) => {
  const before = await get(request, 'data')
  const mail = ['demo', 'example.org'].join('@')
  const sample = {
    lastName: 'Пример',
    firstName: 'Демо',
    middleName: 'Тест',
    email: mail,
    birthDate: '2000-02-29',
    phone: '+1 (555) 010-0101',
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await home(page)
  await page.getByRole('link', { name: 'Профиль', exact: true }).first().click()
  const form = page.locator('.profileForm')
  await form.getByLabel('Электронная почта').fill('bad')
  await form.getByRole('button', { name: 'Сохранить' }).click()
  await expect(form.getByRole('alert')).toContainText('Проверьте адрес')
  await expect(form.getByLabel('Электронная почта')).toBeFocused()
  for (const [key, value] of Object.entries(sample)) await form.locator('#profile-' + key).fill(value)
  await expect(form.locator('.profileAvatar')).toHaveText('ДП')
  await form.getByRole('button', { name: 'Сохранить' }).click()
  await expect(form).toContainText('Данные сохранены')
  await page.reload()
  for (const [key, value] of Object.entries(sample))
    await expect(form.locator('#profile-' + key)).toHaveValue(value)
  expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toContain(mail)
  expect((await get(request, 'profile')).value).toEqual(sample)
  expect(await get(request, 'data')).toEqual(before)
  await form.locator('#profile-firstName').fill('Черновик')
  await page.locator('.bottomNav a').first().click()
  await expect(page.getByRole('dialog')).toContainText('Перейти без сохранения')
  await page.getByRole('dialog').getByRole('button', { name: 'Отмена' }).click()
  await expect(form.locator('#profile-firstName')).toHaveValue('Черновик')
  await page.locator('.bottomNav a').first().click()
  await page.getByRole('dialog').getByRole('button', { name: 'Перейти', exact: true }).click()
  await expect(page.locator('.labBox')).toBeVisible()
  await page.locator('.mobileProfile').click()
  await expect(form.locator('#profile-firstName')).toHaveValue(sample.firstName)
  await form.getByRole('button', { name: 'Очистить профиль' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Очистить', exact: true }).click()
  await expect(form.locator('#profile-firstName')).toHaveValue('')
  expect((await get(request, 'profile')).value).toEqual(blankProfile)
  expect(await get(request, 'data')).toEqual(before)
  await page.locator('.profileShortcuts button').first().click()
  await expect(page.getByRole('dialog')).toHaveAccessibleName('Показатели на главной')
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL(/#\/home$/)
})
test('Защита настроек, независимые версии и отказ от замены правок другого устройства', async ({
  page,
  request,
}) => {
  for (const name of ['profile', 'overview']) {
    const url = '/api/' + name
    expect((await request.get(url)).status()).toBe(403)
    expect(
      (await request.get(url, { headers: { ...headers, Origin: 'https://example.invalid' } })).status(),
    ).toBe(403)
    expect((await request.post(url, { headers, data: {} })).status()).toBe(409)
    const snapshot = await get(request, name)
    const revision = { ...headers, 'X-Revision': String(snapshot.rev) }
    expect((await request.post(url, { headers: revision, data: { extra: 'field' } })).status()).toBe(400)
    expect(await get(request, name)).toEqual(snapshot)
  }
  await page.goto('/#/profile')
  const form = page.locator('.profileForm')
  await form.locator('#profile-firstName').fill('Моя правка')
  await set(request, 'profile', { ...blankProfile, firstName: 'Другая правка' })
  await form.getByRole('button', { name: 'Сохранить' }).click()
  await expect(form.getByRole('alert')).toContainText('другом окне')
  await expect(form.locator('#profile-firstName')).toHaveValue('Моя правка')
  expect((await get(request, 'profile')).value.firstName).toBe('Другая правка')
  await form.getByRole('button', { name: 'Отменить' }).click()
  await home(page)
  await page.locator('.selectReadings').click()
  await page.getByRole('button', { name: /Добавить · Ферритин/ }).click()
  await set(request, 'overview', { showLevel: false, indicators: ['64TES'] })
  await page.getByRole('dialog').getByRole('button', { name: 'Сохранить' }).click()
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('другом окне')
  expect((await get(request, 'overview')).value).toEqual({ showLevel: false, indicators: ['64TES'] })
})
test('Из настроек можно выбрать показатели и скрыть оценку, не потеряв изменения', async ({
  page,
  request,
}) => {
  await home(page)
  await page.getByRole('button', { name: 'Настроить обзор' }).click()
  await page.getByRole('switch').uncheck()
  await page.getByRole('button', { name: 'Выбрать показатели анализов' }).click()
  const picker = page.getByRole('dialog', { name: 'Показатели на главной' })
  await picker.getByRole('button', { name: /Добавить · Ферритин/ }).click()
  await picker.getByRole('button', { name: 'Сохранить' }).click()
  await expect(picker).toBeHidden()
  await page.getByRole('button', { name: 'Применить' }).click()
  await expect(page.locator('.currentLevel')).toHaveCount(0)
  await expect(page.locator('.readingName b')).toHaveText(['Ферритин'])
  expect((await get(request, 'overview')).value).toEqual({ showLevel: false, indicators: ['FERR'] })
  expect(await page.evaluate(() => document.body.style.overflow)).toBe('')
})

test('Кнопки приёма остаются в пределах расписания на телефоне, планшете и компьютере', async ({
  page,
  request,
}) => {
  const data = examples()
  data.entries.push({ ...newEntry('h', at), time: '12:00', state: 'planned', amount: 42 })
  await set(request, 'restore', data)
  await home(page)
  await page.evaluate(() => document.fonts.ready)
  const actions = page.locator('.agenda .entryLine.planned .rowActions')
  await expect(actions.getByRole('button')).toHaveCount(3)
  for (const width of [
    320, 375, 425, 426, 430, 480, 520, 540, 560, 680, 765, 766, 800, 801, 844, 960, 961, 1024, 1090, 1136,
    1366,
  ]) {
    await page.setViewportSize({ width, height: width === 844 ? 390 : 800 })
    const fits = await actions.evaluate((row) => {
      const card = row.closest('.todayBox')!.getBoundingClientRect()
      return (
        document.documentElement.scrollWidth <= window.innerWidth &&
        Array.from(row.querySelectorAll('button')).every((btn) => {
          const box = btn.getBoundingClientRect()
          return box.width > 0 && box.left >= card.left && box.right <= card.right
        })
      )
    })
    expect(fits, 'Ширина ' + width).toBe(true)
  }
})
