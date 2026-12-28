import { test, expect } from '@playwright/test'
import { emptyDb, newLab } from '../../shared/model'
import { today, plusDays } from '../../shared/dates'
import ExcelJS from 'exceljs'
test.beforeEach(async ({ baseURL }) => {
  // Only use the disposable Playwright fixture.
  expect(baseURL).toBe('http://127.0.0.1:45491')
})

test('Два визита и результаты без единиц', async ({ page, request }) => {
  const at = today()
  const db = emptyDb(at)
  const headers = { 'X-Medlog': 'local' }
  const read = async () => await (await request.get('/api/data', { headers })).json()
  db.labs = [
    { ...newLab(at), name: 'Тестовый показатель', value: '3', unit: '' },
    { ...newLab(plusDays(at, -7)), name: 'Тестовый показатель', value: '2', unit: '' },
  ]
  db.visits = [
    {
      id: 'm1',
      date: at,
      label: 'Ручная отметка',
      sourceKey: '',
      link: 'https://lk3.invitro.ru/orders/example-manual',
    },
  ]
  db.labs[0].visitId = 'm1'
  const reset = await request.post('/api/restore', {
    data: db,
    headers: { ...headers, 'X-Revision': String((await read()).rev) },
  })
  expect(reset.ok()).toBe(true)
  const wb = new ExcelJS.Workbook()
  const sheet = wb.addWorksheet('Приемы')
  sheet.addRow(['Дата', 'Альфа', 'Анализы'])
  sheet.addRow([at, '', { text: 'Из книги', hyperlink: 'https://lk3.invitro.ru/orders/example-sheet' }])
  const write = await request.post('/api/sheet?save=yes', {
    headers: {
      ...headers,
      'X-Revision': String((await read()).rev),
      'Content-Type': 'application/octet-stream',
    },
    data: Buffer.from(await wb.xlsx.writeBuffer()),
  })
  expect(write.ok()).toBe(true)
  const copy = await read()
  await page.goto('/#/labs')
  await page.getByRole('button', { name: 'Сравнить' }).click()
  const delta = await page.locator('.compareRow .delta').innerText()
  await page.locator('button.compareRow').first().click()
  const panel = page.locator('.detailPanel')
  await expect(panel).toBeVisible()
  const refs = await panel
    .locator('.metricRef a')
    .evaluateAll((nodes) => nodes.map((a) => a.getAttribute('href')))
  const detail = await panel.locator('.metricRef b').allTextContents()
  expect(copy.visits).toHaveLength(2)
  expect(copy.labs.find((l: { value: string }) => l.value === '3').visitId).toBeNull()
  expect(refs).toEqual([])
  expect(delta.trim()).toBe('—')
  expect(detail).toEqual([])

  await page.goto('/#/labs/day-' + at)
  await expect(page.getByText('Несколько отметок', { exact: false })).toBeVisible()
  await expect(page.getByText(/Ручная отметка · из календаря/)).toBeVisible()
  await expect(page.getByText(/Из книги · из таблицы/)).toBeVisible()
  const dayOrders = page.getByRole('link', { name: 'Заказ ИНВИТРО' })
  await expect(dayOrders).toHaveCount(2)
  await expect(dayOrders.first()).toHaveAttribute('href', 'https://lk3.invitro.ru/orders/example-manual')
  await expect(dayOrders.last()).toHaveAttribute('href', 'https://lk3.invitro.ru/orders/example-sheet')
})
