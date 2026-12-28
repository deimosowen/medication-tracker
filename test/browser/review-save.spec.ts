import { test, expect, type Page, type APIRequestContext } from '@playwright/test'
import { emptyDb, type Db, newEntry } from '../../shared/model'
import { today } from '../../shared/dates'

test.beforeEach(async ({ baseURL }) => {
  // Never run these write scenarios against an existing journal.
  expect(baseURL).toBe('http://127.0.0.1:45491')
})

const headers = { 'X-Medlog': 'local' }
async function read(request: APIRequestContext): Promise<Db> {
  const r = await request.get('/api/data', { headers })
  expect(r.ok()).toBe(true)
  return await r.json()
}
async function fixture(page: Page, request: APIRequestContext) {
  const data = emptyDb(today())
  for (const name of ['Альфа', 'Бета']) {
    const id = name === 'Альфа' ? 'a' : 'b'
    data.drugs.push({
      id,
      name,
      unit: 'мг',
      form: 'tablet',
      aliases: [],
      color: 0,
      note: '',
      archived: false,
    })
    data.entries.push({ ...newEntry(id, today()), amount: 50, time: id === 'a' ? '10:00' : '11:00' })
  }
  const current = await read(request)
  const r = await request.post('/api/restore', {
    headers: { ...headers, 'X-Revision': String(current.rev) },
    data,
  })
  expect(r.ok()).toBe(true)
  await page.goto('/#/home')
  await expect(page.getByRole('heading', { name: 'Обзор' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Пропустить · Альфа' })).toBeVisible()
}
function barrier() {
  let release!: () => void
  const ready = new Promise<void>((r) => {
    release = r
  })
  return { ready, release }
}
async function hold(page: Page, path: string) {
  const arrived = barrier(),
    go = barrier()
  await page.route(
    '**/api/' + path,
    async (route) => {
      const response = await route.fetch()
      arrived.release()
      await go.ready
      await route.fulfill({ response })
    },
    { times: 1 },
  )
  return { arrived: arrived.ready, release: go.release }
}
test('Два пропуска при медленном ответе', async ({ page, request }) => {
  await fixture(page, request)
  const held = await hold(page, 'change')
  let posts = 0
  page.on('request', (r) => {
    if (r.url().endsWith('/api/change')) posts++
  })
  await page.getByRole('button', { name: 'Пропустить · Альфа' }).click()
  await held.arrived
  const second = page.getByRole('button', { name: 'Пропустить · Бета' })
  try {
    await expect(second).toBeDisabled()
    await expect(page.locator('.toast')).toContainText('Сохраняю')
  } finally {
    held.release()
  }
  await expect(page.locator('.toast')).toContainText('Пропущено без списания')
  await expect(second).toBeEnabled()
  expect(posts).toBe(1)
  expect((await read(request)).entries.filter((x) => x.state === 'skipped')).toHaveLength(1)
  await second.click()
  await expect(second).toHaveCount(0)
  expect(posts).toBe(2)
  expect((await read(request)).entries.map((x) => x.state)).toEqual(['skipped', 'skipped'])
})
test('Ответ по одному приёму не закрывает редактор другого', async ({ page, request }) => {
  await fixture(page, request)
  const held = await hold(page, 'change')
  await page.getByRole('button', { name: 'Пропустить · Альфа' }).click()
  await held.arrived
  const edit = page.locator('.entryMain').filter({ hasText: 'Бета' }).first()
  const modal = page.getByRole('dialog')
  try {
    await edit.click()
    await expect(modal).toBeVisible()
    await modal.getByRole('textbox', { name: 'Количество' }).fill('37')
    await expect(modal.getByRole('button', { name: 'Сохранить', exact: true })).toBeDisabled()
  } finally {
    held.release()
  }
  await expect(page.locator('.toast')).toContainText('Пропущено без списания')
  await expect(modal).toBeVisible()
  await expect(modal.getByRole('textbox', { name: 'Количество' })).toHaveValue('37')
  await modal.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await expect(modal).toBeHidden()
  const actual = await read(request)
  expect(actual.entries.find((e) => e.drugId === 'a')?.state).toBe('skipped')
  expect(actual.entries.find((e) => e.drugId === 'b')?.amount).toBe(37)
})
test('Редактор не перезаписывает правку из другой вкладки, если загрузка началась до открытия', async ({
  page,
  request,
}) => {
  await fixture(page, request)
  const v1 = await read(request)
  const a = v1.entries.find((e) => e.drugId === 'a')!
  const held = await hold(page, 'data')
  const update = await request.post('/api/change', {
    headers: { ...headers, 'X-Revision': String(v1.rev) },
    data: { put: { entries: [{ ...a, note: 'правка во второй вкладке' }] } },
  })
  expect(update.ok()).toBe(true)
  const v2: Db = await update.json()
  expect(v2.rev).toBeGreaterThan(v1.rev)
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await held.arrived
  await page.locator('.entryMain').filter({ hasText: 'Альфа' }).first().click()
  const modal = page.getByRole('dialog')
  await modal.getByRole('textbox', { name: 'Количество' }).fill('37')
  const response = page.waitForResponse('**/api/data')
  held.release()
  await response
  await page.waitForLoadState('networkidle')
  const save = page.waitForResponse('**/api/change')
  await modal.getByRole('button', { name: 'Сохранить', exact: true }).click()
  const r = await save
  expect(r.request().headers()['x-revision']).toBe(String(v1.rev))
  expect(r.status()).toBe(409)
  await expect(modal.getByRole('alert')).toContainText('изменились')
  await expect(modal.getByRole('textbox', { name: 'Количество' })).toHaveValue('37')
  expect(await read(request)).toEqual(v2)
  await modal.getByRole('button', { name: 'Отмена', exact: true }).click()
  await expect(page.locator('.entryMain').filter({ hasText: 'Альфа' }).first()).toContainText(
    'правка во второй вкладке',
  )
})
