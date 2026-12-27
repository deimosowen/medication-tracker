import { test, expect, type Page, type APIRequestContext } from '@playwright/test'
import { emptyDb, type Db, newLab, newEntry } from '../../shared/model'
import { today, plusDays, fullDate, localDate } from '../../shared/dates'
import { ledger } from '../../shared/stock'
const at = today()
const headers = { 'X-Medlog': 'local' }
function seed() {
  const db = emptyDb(at)
  db.drugs = [
    {
      id: 'a',
      name: 'Альфа',
      unit: 'мг',
      form: 'injection',
      aliases: [],
      color: 0,
      note: '',
      archived: false,
    },
    { id: 'b', name: 'Бета', unit: 'мг', form: 'tablet', aliases: [], color: 2, note: '', archived: false },
  ]
  db.packs = [{ id: 'p', drugId: 'a', kind: 'vial', size: 10, strength: 100, name: '', archived: false }]
  db.lots = [{ id: 'stock', packId: 'p', date: at, count: 2, open: 3.5, expiry: null, note: '' }]
  db.entries = [
    { ...newEntry('a', at), amount: 50 },
    { ...newEntry('a', plusDays(at, 2)), amount: null },
  ]
  db.labs = [
    {
      ...newLab(at),
      name: 'Тестовый показатель',
      code: 'TEST',
      value: '6.2',
      unit: 'г/л',
      ref: '4 - 6',
      flag: true,
    },
    {
      ...newLab(plusDays(at, -7)),
      name: 'Тестовый показатель',
      code: 'TEST',
      value: '5.2',
      unit: 'г/л',
      ref: '4 - 6',
    },
  ]
  return db
}
async function read(request: APIRequestContext): Promise<Db> {
  const response = await request.get('/api/data', { headers })
  expect(response.ok()).toBeTruthy()
  return response.json()
}
async function reset(request: APIRequestContext, data = seed()) {
  const db = await read(request)
  const res = await request.post('/api/restore', {
    headers: { ...headers, 'X-Revision': String(db.rev) },
    data,
  })
  expect(res.ok()).toBeTruthy()
}
async function home(page: Page) {
  await page.goto('/#/home')
  await expect(page.getByRole('heading', { name: 'Обзор' })).toBeVisible()
}
const save = async (page: Page, name = 'Сохранить') => {
  const dlg = page.getByRole('dialog')
  await dlg.getByRole('button', { name, exact: true }).click()
  await expect(dlg).toBeHidden()
}
const errors: string[] = []
test.beforeEach(async ({ request, page }) => {
  errors.length = 0
  page.on('pageerror', (err) => errors.push(err.message))
  await reset(request)
})
test.afterEach(() => expect(errors).toEqual([]))
test('План → выполнение → пропуск → отмена, количество и сохранность после перезагрузки', async ({
  page,
  request,
}) => {
  await home(page)
  await expect(page.locator('.heroCount')).toContainText('23,5 мл')
  await page.getByRole('button', { name: 'Отметить', exact: true }).click()
  await expect(page.getByLabel('Списать из запаса')).toBeChecked()
  await expect(page.getByText('Будет списано', { exact: false })).toContainText('0,5 мл')
  await save(page, 'Сохранить и списать')
  expect(ledger(await read(request), 'a').total).toBe(2300)
  await page.reload()
  await expect(page.locator('.heroCount')).toContainText('23 мл')
  await page.getByRole('button', { name: 'Изменить · Альфа' }).click()
  await page.getByRole('button', { name: 'Пропуск', exact: true }).click()
  await save(page)
  expect(ledger(await read(request), 'a').total).toBe(2350)
  await page.getByRole('button', { name: 'Вернуть в план' }).click()
  await page.getByRole('button', { name: 'Пропустить · Альфа' }).click()
  await expect(page.getByText('Пропущено', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Отменить', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Пропустить · Альфа' })).toBeVisible()
  expect(ledger(await read(request), 'a').total).toBe(2350)
})
test('Справочник → новая упаковка → открытая пачка → половина таблетки', async ({ page, request }) => {
  await page.goto('/#/catalog')
  const row = page.locator('.drugCard').filter({ hasText: 'Бета' })
  await row.getByRole('button', { name: 'Упаковка' }).click()
  const dlg = page.getByRole('dialog')
  await dlg.getByLabel('Штук в упаковке').fill('12')
  await dlg.getByLabel('В одной таблетке').fill('2')
  await save(page)
  await row.getByRole('button', { name: 'Пополнить' }).click()
  await dlg.getByLabel('Целых упаковок').fill('1')
  await dlg.getByLabel('Остаток открытой').fill('3,5')
  await save(page, 'Пополнить')
  expect(ledger(await read(request), 'b').total).toBe(31)
  await home(page)
  await page.getByRole('button', { name: 'Добавить приём' }).click()
  await dlg.getByLabel('Препарат', { exact: true }).selectOption('b')
  await dlg.getByRole('button', { name: 'Выполнено' }).click()
  await dlg.getByRole('textbox', { name: 'Количество', exact: true }).fill('1')
  await save(page, 'Сохранить и списать')
  expect(ledger(await read(request), 'b').total).toBe(30)
})
test('Серия, пропуск в будущем, фильтр и просмотр по дням', async ({ page, request }) => {
  await page.goto('/#/calendar')
  await page.getByRole('button', { name: 'Расписание', exact: true }).click()
  const dlg = page.getByRole('dialog')
  await dlg.getByLabel('Препарат', { exact: true }).selectOption('b')
  await dlg.getByRole('textbox', { name: 'Количество', exact: true }).fill('0,5')
  await dlg.getByLabel('Интервал, дней').fill('3')
  await dlg.getByLabel('По дату включительно').fill(plusDays(at, 9))
  await save(page, 'Добавить в календарь')
  const series = (await read(request)).entries.filter((x) => x.series)
  expect(series.length).toBe(4)
  expect(new Set(series.map((e) => e.series)).size).toBe(1)
  await page.getByRole('button', { name: 'Пропустить · Бета' }).click()
  await expect(page.getByText('Пропущено', { exact: true }).last()).toBeVisible()
  expect((await read(request)).entries.filter((e) => e.state === 'skipped')).toHaveLength(1)
  await page.getByRole('button', { name: 'Список', exact: true }).click()
  await page.getByLabel('Препарат', { exact: true }).selectOption('b')
  await expect(page.locator('.monthlyList')).toContainText('Бета')
  await expect(page.locator('.monthlyList')).not.toContainText('Альфа')
})
test('Калькулятор учитывает открытый бочонок и оставляет данные без изменений', async ({ page, request }) => {
  await home(page)
  const before = await read(request)
  await page.locator('.heroEstimate').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Интервал, дней').fill('2')
  await expect(dialog.locator('.calcResult')).toContainText('47 приёмов')
  await expect(dialog.locator('.calcResult')).toContainText('93')
  await dialog.getByLabel('Расход за приём').fill('150')
  await expect(dialog.locator('.calcResult')).toContainText('15 приёмов')
  await page.keyboard.press('Escape')
  expect(await read(request)).toEqual(before)
})
test('Результаты, фильтр, сравнение с приёмами препаратов, исправление и удаление ручной записи', async ({
  page,
  request,
}) => {
  await page.goto('/#/labs')
  await page.getByLabel('Вне референса', { exact: true }).check()
  await page.locator('.ltRow').first().click()
  await expect(page.locator('.metricRef')).toContainText('+1 г/л')
  await expect(page.locator('.context')).toContainText('Приёмы на дату анализа')
  await page.getByRole('button', { name: 'Результат', exact: true }).click()
  const dlg = page.getByRole('dialog')
  await dlg.getByLabel('Дата сдачи').fill(plusDays(at, -2))
  await dlg.getByLabel('Результат', { exact: true }).fill('5,8')
  await dlg.getByRole('textbox', { name: /^Референс/ }).fill('4 - 6')
  await save(page)
  await expect(page.locator('.historyLab')).toHaveCount(3)
  await page
    .locator('.historyLab')
    .filter({ hasText: fullDate(plusDays(at, -2)) })
    .getByRole('button', { name: 'Редактировать результат' })
    .click()
  await dlg.getByLabel('Результат', { exact: true }).fill('5,9')
  await save(page)
  await expect(page.locator('.historyLabs')).toContainText('5,9')
  await page
    .locator('.historyLab')
    .filter({ hasText: '5,9' })
    .getByRole('button', { name: 'Редактировать результат' })
    .click()
  await dlg.getByRole('button', { name: 'Удалить' }).click()
  await save(page, 'Удалить')
  expect((await read(request)).labs.length).toBe(2)
})
test('Локальные данные недоступны чужому сайту, конфликт версий не затирает записи', async ({ request }) => {
  expect((await request.get('/api/data')).status()).toBe(403)
  expect(
    (await request.get('/api/data', { headers: { ...headers, origin: 'https://example.org' } })).status(),
  ).toBe(403)
  const db = await read(request)
  expect(
    (
      await request.post('/api/change', {
        headers: { ...headers, 'X-Revision': String(db.rev - 1) },
        data: { remove: { entries: [db.entries[0].id] } },
      })
    ).status(),
  ).toBe(409)
  expect(
    (
      await request.post('/api/restore', {
        headers: { ...headers, 'X-Revision': String(db.rev) },
        data: { schema: 1, labs: [] },
      })
    ).status(),
  ).toBe(400)
  expect(await read(request)).toEqual(db)
})
test('Пустой журнал запускается, можно добавить препарат', async ({ page, request }) => {
  await reset(request, emptyDb())
  await home(page)
  await page.getByRole('button', { name: 'Создать препарат' }).click()
  await page.getByRole('dialog').getByLabel('Название', { exact: true }).fill('Новый')
  await save(page)
  expect((await read(request)).drugs.at(0)?.name).toBe('Новый')
})
for (const width of [360, 768, 1280]) {
  test(`Основные экраны без горизонтальной прокрутки, ширина ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 820 })
    await home(page)
    for (const route of [
      'home',
      'calendar',
      'stock',
      'catalog',
      'diary',
      'report',
      'data',
      'labs',
      'labs/TEST',
    ]) {
      await page.goto('/#/' + route)
      await page.waitForTimeout(100)
      await expect(page.locator('h1')).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth), route).toBeLessThanOrEqual(
        width,
      )
    }
  })
}
test('Ввод части таблетки и объёма со сверкой в базовой единице', async ({ page, request }) => {
  const db = seed()
  db.packs.push({ id: 'tabs', drugId: 'b', kind: 'tablet', size: 10, strength: 4, name: '', archived: false })
  db.lots.push({ id: 'b-lot', date: at, packId: 'tabs', count: 1, open: 0, note: '', expiry: null })
  await reset(request, db)
  await home(page)
  const dlg = page.getByRole('dialog')
  await page.getByRole('button', { name: 'Добавить приём' }).click()
  await dlg.getByLabel('Препарат', { exact: true }).selectOption('b')
  await dlg.getByRole('button', { name: 'Выполнено' }).click()
  await dlg.getByRole('textbox', { name: 'Таблеток' }).fill('0,5')
  await expect(dlg.getByRole('textbox', { name: 'Количество' })).toHaveValue('2')
  await save(page, 'Сохранить и списать')
  expect(ledger(await read(request), 'b').total).toBe(38)
  await page.locator('.entryLine.planned').getByRole('button', { name: 'Отметить' }).click()
  await expect(dlg.getByRole('textbox', { name: 'Объём' })).toHaveValue('0,5')
  await dlg.getByRole('textbox', { name: 'Объём' }).fill('1,25')
  await expect(dlg.getByRole('textbox', { name: 'Количество' })).toHaveValue('125')
  await save(page, 'Сохранить и списать')
  expect(ledger(await read(request), 'a').total).toBe(2225)
})
test('Две даты, разница, результаты и отметки в календаре', async ({ page }) => {
  await page.goto('/#/labs')
  await page.getByRole('button', { name: 'Сравнить' }).click()
  await expect(page.locator('.compareRow .delta')).toHaveText('+1')
  await expect(page.locator('.compareDates')).toContainText('Общих показателей · 1')
  await page.locator('button.compareRow').first().click()
  await expect(page.locator('.detailPanel')).toContainText('6,2')
  await page.getByRole('button', { name: /Все за/ }).click()
  await page.getByRole('button', { name: 'Календарь', exact: true }).click()
  await expect(page.locator('.dayDetails')).toContainText('Анализы')
})
test('Скачивание и восстановление копии через интерфейс', async ({ page, request }) => {
  await page.goto('/#/data')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Скачать копию' }).click()
  const file = await download
  const path = await file.path()
  expect(file.suggestedFilename()).toMatch(/\.json$/)
  await reset(request, emptyDb())
  await page.reload()
  await page.locator('input[accept=".json"]').setInputFiles(path)
  await save(page, 'Восстановить')
  expect((await read(request)).entries.length).toBe(2)
})
test('Просроченная версия и нехватка запаса оставляют форму открытой', async ({ page, request }) => {
  await home(page)
  await page.getByRole('button', { name: 'Отметить' }).click()
  const dlg = page.getByRole('dialog')
  await dlg.getByRole('textbox', { name: 'Количество' }).fill('9999')
  await dlg.getByRole('button', { name: 'Сохранить и списать' }).click()
  await expect(dlg.getByRole('alert')).toContainText('не хватает')
  await dlg.getByRole('textbox', { name: 'Количество' }).fill('25')
  await reset(request)
  await dlg.getByRole('button', { name: 'Сохранить и списать' }).click()
  await expect(dlg.getByRole('alert')).toContainText('изменились')
  expect(ledger(await read(request), 'a').total).toBe(2350)
})
test('Другая вкладка видит новый остаток, пока форма не открыта', async ({ page, request }) => {
  await home(page)
  const d = seed()
  d.lots[0].count = 3
  await reset(request, d)
  const refresh = async () => {
    const check = page.waitForResponse('**/api/sync')
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await check
  }
  await refresh()
  await expect(page.locator('.heroCount')).toContainText('33,5 мл')
  await page.getByRole('button', { name: 'Отметить' }).click()
  const dlg = page.getByRole('dialog')
  await dlg.getByRole('textbox', { name: 'Количество' }).fill('12,5')
  await reset(request)
  await refresh()
  await expect(dlg.getByRole('textbox', { name: 'Количество' })).toHaveValue('12,5')
  await expect(page.locator('.heroCount')).toContainText('33,5 мл')
  await dlg.getByRole('button', { name: 'Отмена' }).click()
  await expect(page.locator('.heroCount')).toContainText('23,5 мл')
})
test('Приближённый пересчёт объёма не меняет точное введённое количество', async ({ page, request }) => {
  const d = seed()
  d.packs[0].strength = 3
  await reset(request, d)
  await home(page)
  await page.getByRole('button', { name: 'Отметить' }).click()
  const dlg = page.getByRole('dialog')
  const volume = dlg.getByRole('textbox', { name: 'Объём' })
  await expect(volume).toHaveValue('16,666667')
  await expect(dlg).toContainText('приблизительно')
  const qty = dlg.getByRole('textbox', { name: 'Количество' })
  await expect(qty).toHaveValue('50')
  await qty.fill('4,5')
  await expect(volume).toHaveValue('1,5')
  await expect(qty).toHaveValue('4,5')
  await expect(dlg).not.toContainText('приблизительно')
  await expect(dlg.getByRole('alert')).toHaveCount(0)
})
function historySeed() {
  const d = seed()
  const yesterday = plusDays(at, -1)
  d.asOf = yesterday
  d.lots[0].date = yesterday
  d.packs.push({ id: 'amp', drugId: 'b', kind: 'ampoule', size: 1, strength: 40, name: '', archived: false })
  d.lots.push({ id: 'b-lot', date: yesterday, packId: 'amp', count: 3, open: 0, note: '', expiry: null })
  d.drugs[1].form = 'injection'
  d.entries = [
    {
      ...newEntry('a', yesterday),
      state: 'done',
      amount: 50,
      time: '12:00',
      site: 'прошлое место',
      note: 'прошлая заметка',
      series: 'previous',
    },
    { ...newEntry('b', yesterday), state: 'done', amount: 20 },
    { ...newEntry('a', plusDays(at, 2)), amount: null },
  ]
  return d
}
test('День в месяце → карточка из истории → план с точной датой без списания', async ({ page, request }) => {
  const d = historySeed()
  await reset(request, d)
  const next = plusDays(at, 1)
  await page.goto('/#/calendar/' + next)
  await page
    .locator('.monthGrid')
    .getByRole('button', { name: localDate(next), exact: true })
    .click()
  const dlg = page.getByRole('dialog')
  await expect(dlg).toContainText(localDate(next))
  await dlg.locator('.quickDrug').filter({ hasText: 'Альфа' }).click()
  await expect(dlg.getByLabel('Дата', { exact: true })).toHaveValue(next)
  await expect(dlg.getByRole('textbox', { name: 'Объём' })).toHaveValue('0,5')
  await expect(dlg.getByRole('textbox', { name: 'Количество' })).toHaveValue('50')
  await expect(dlg.getByRole('button', { name: 'Выполнено' })).toHaveCount(0)
  await save(page)
  const saved = await read(request)
  expect(saved.entries.at(-1)).toMatchObject({
    drugId: 'a',
    date: next,
    amount: 50,
    site: '',
    time: '',
    note: '',
    series: null,
    state: 'planned',
    debit: false,
  })
  expect(ledger(saved, 'a').total).toBe(2350)
})
test('Дата недели → количество в миллилитрах → подтверждение и отмена', async ({ page, request }) => {
  await reset(request, historySeed())
  await home(page)
  await page
    .locator('.week')
    .getByRole('button', { name: localDate(at), exact: true })
    .click()
  const dlg = page.getByRole('dialog')
  await dlg.locator('.quickDrug').filter({ hasText: 'Альфа' }).click()
  await dlg.getByRole('textbox', { name: 'Объём' }).fill('1,2')
  await expect(dlg.getByRole('textbox', { name: 'Количество' })).toHaveValue('120')
  await dlg.getByRole('button', { name: 'Выполнено' }).click()
  await save(page, 'Сохранить и списать')
  await expect(page.locator('.entryLine.done')).toContainText('120 мг · 1,2 мл')
  expect(ledger(await read(request), 'a').total).toBe(2230)
  await page.getByRole('button', { name: 'Отменить', exact: true }).click()
  await expect(page.locator('.entryLine.done')).toHaveCount(0)
  expect(ledger(await read(request), 'a').total).toBe(2350)
})
test('Существующая пустая запись открывается без подстановки. Можно взять количество из истории без дубля', async ({
  page,
  request,
}) => {
  await reset(request, historySeed())
  await home(page)
  const before = await read(request)
  await page.locator('.nextEvent').click()
  const dlg = page.getByRole('dialog')
  await expect(dlg.locator('.quickDrug').filter({ hasText: 'Альфа' })).toHaveCount(0)
  await dlg.getByRole('button', { name: 'Указать количество' }).click()
  const qty = dlg.getByRole('textbox', { name: 'Количество', exact: true })
  await expect(qty).toHaveValue('')
  await dlg.locator('.historyPills button').first().click()
  await expect(qty).toHaveValue('50')
  await page.keyboard.press('Escape')
  expect(await read(request)).toEqual(before)
  await page.getByRole('button', { name: 'Указать количество' }).click()
  await dlg.locator('.historyPills button').first().click()
  await save(page)
  const data = await read(request)
  expect(data.entries.length).toBe(before.entries.length)
  expect(data.entries.at(-1)).toMatchObject({
    state: 'planned',
    debit: false,
    amount: 50,
    id: before.entries.at(-1)!.id,
  })
})
test('Группа из истории подтверждается и отменяется целиком. В ампуле отдельно показаны объём приёма и списание', async ({
  page,
  request,
}) => {
  await reset(request, historySeed())
  await home(page)
  const before = await read(request)
  await page.getByRole('button', { name: /Повторить/ }).click()
  const dlg = page.getByRole('dialog')
  await expect(dlg.locator('input:checked')).toHaveCount(2)
  await dlg.getByRole('checkbox').first().uncheck()
  await expect(dlg.locator('input:checked')).toHaveCount(1)
  await dlg.getByRole('checkbox').first().check()
  await dlg.getByRole('button', { name: 'Выполнено' }).click()
  await expect(dlg).toContainText('20 мг · 0,5 мл')
  await expect(dlg).toContainText('Спишется 1 мл')
  expect(await read(request)).toEqual(before)
  await save(page, 'Сохранить и списать')
  const result = await read(request)
  expect(result.entries.length).toBe(before.entries.length + 2)
  expect(ledger(result, 'b').total).toBe(80)
  await expect(page.locator('.entryLine.done').filter({ hasText: 'Бета' })).toContainText('20 мг · 0,5 мл')
  await page.getByRole('button', { name: 'Отменить', exact: true }).click()
  await expect(page.locator('.entryLine.done')).toHaveCount(0)
  expect((await read(request)).entries).toEqual(before.entries)
})
test('Разные концентрации требуют выбрать партию. Смена партии сохраняет мг', async ({ page, request }) => {
  const d = historySeed()
  d.packs.push({ ...d.packs[0], id: 'strong', strength: 200 })
  d.lots.push({ ...d.lots[0], id: 'strong-lot', packId: 'strong' })
  await reset(request, d)
  await home(page)
  await page.locator('.quickDrug').filter({ hasText: 'Альфа' }).click()
  const dlg = page.getByRole('dialog')
  const volume = dlg.getByRole('textbox', { name: 'Объём' })
  await expect(volume).toHaveCount(0)
  await dlg.getByLabel(/^Партия/).selectOption('strong-lot')
  await expect(volume).toHaveValue('0,25')
  await volume.fill('0,75')
  await dlg.getByLabel(/^Партия/).selectOption('stock')
  await expect(volume).toHaveValue('1,5')
  await expect(dlg.getByRole('textbox', { name: 'Количество' })).toHaveValue('150')
})
test('Телефон. Фильтры открываются по кнопке, после смены даты сохраняется новый день', async ({
  page,
  request,
}) => {
  await reset(request, historySeed())
  await page.setViewportSize({ width: 360, height: 720 })
  await page.goto('/#/calendar')
  const filters = page.getByRole('button', { name: 'Фильтры', exact: true })
  await expect(filters).toBeVisible()
  await expect(page.getByLabel('Статус', { exact: true })).toBeHidden()
  await filters.click()
  await page.getByLabel('Препарат', { exact: true }).selectOption('b')
  await page.getByRole('button', { name: /Фильтры/ }).click()
  await page
    .locator('.monthGrid')
    .getByRole('button', { name: localDate(at), exact: true })
    .click()
  const dlg = page.getByRole('dialog')
  await dlg.getByRole('button', { name: 'Добавить · Бета' }).click()
  await dlg.locator('.historyPills button').first().click()
  const tomorrow = plusDays(at, 1)
  await dlg.getByLabel('Дата', { exact: true }).fill(tomorrow)
  await save(page)
  await expect(page).toHaveURL(new RegExp(tomorrow + '$'))
  await page.reload()
  await expect(page.locator('.dayDetails')).toContainText('Бета')
  expect((await read(request)).entries.at(-1)).toMatchObject({ date: tomorrow, drugId: 'b', amount: 20 })
})
test('Если задан один вариант упаковки без поступления, доступен пересчёт по справочнику', async ({
  page,
  request,
}) => {
  const d = seed()
  d.lots = []
  await reset(request, d)
  await home(page)
  await page.getByRole('button', { name: 'Отметить', exact: true }).click()
  const dlg = page.getByRole('dialog')
  await expect(dlg).toContainText('По упаковке из справочника')
  await expect(dlg.getByRole('textbox', { name: 'Объём' })).toHaveValue('0,5')
  await expect(dlg.getByLabel('Списать из запаса')).toHaveCount(0)
  await save(page)
  expect((await read(request)).entries[0]).toMatchObject({ debit: false, amount: 50 })
})
test('Поиск с клавиатуры открывает дату, препарат по синониму и результат без изменений журнала', async ({
  page,
  request,
}) => {
  const data = seed()
  data.drugs[0].aliases = ['Другое название']
  await reset(request, data)
  const before = await read(request)
  await home(page)
  const find = page.getByRole('combobox', { name: 'Препарат, показатель или дата' })
  await page.keyboard.press('Control+k')
  await expect(find).toBeFocused()
  await find.fill('дРУГОЕ')
  await expect(page.getByRole('option')).toHaveCount(1)
  await find.press('Enter')
  const dlg = page.getByRole('dialog')
  await expect(dlg.getByLabel('Препарат', { exact: true })).toHaveValue('a')
  await expect(dlg.getByRole('textbox', { name: 'Количество' })).toHaveValue('')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+k')
  await find.fill('31.02.2025')
  await expect(dlg).toContainText('Совпадений нет')
  await find.fill('4.3.2025')
  await find.press('Enter')
  await expect(page).toHaveURL(/calendar\/2025-03-04$/)
  await expect(page.locator('.monthGrid [aria-pressed=true]')).toHaveAttribute(
    'aria-label',
    localDate('2025-03-04'),
  )
  await page.keyboard.press('Control+k')
  await find.fill('тестовый пок')
  await find.press('Enter')
  await expect(page.locator('h1')).toContainText('Тестовый показатель')
  expect(await read(request)).toEqual(before)
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain('дРУГОЕ')
})

test('Поиск на телефоне сохраняет выбранную дату и не подставляет чужое количество', async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 360, height: 720 })
  const next = plusDays(at, 3)
  await page.goto('/#/calendar/' + next)
  await page.getByRole('button', { name: 'Поиск по журналу' }).click()
  const find = page.getByRole('combobox', { name: 'Препарат, показатель или дата' })
  await find.fill('Альфа')
  await page.getByRole('option', { name: /Альфа/ }).click()
  const dlg = page.getByRole('dialog')
  await expect(dlg.getByLabel('Дата', { exact: true })).toHaveValue(next)
  await expect(dlg.getByRole('textbox', { name: 'Объём' })).toHaveValue('')
  await expect(dlg.getByRole('button', { name: 'Сейчас' })).toHaveCount(0)
  await dlg.getByLabel('Время', { exact: true }).fill('09:47')
  await dlg.getByRole('textbox', { name: 'Объём' }).fill('0,35')
  await save(page)
  expect((await read(request)).entries.at(-1)).toMatchObject({
    date: next,
    time: '09:47',
    state: 'planned',
    debit: false,
    amount: 35,
  })
})

test('Быстрое добавление сворачивает записи, выбор даты показывает их открытыми', async ({
  page,
  request,
}) => {
  const before = await read(request)
  await page.setViewportSize({ width: 390, height: 750 })
  await home(page)
  await page.locator('.quickCreate').click()
  const dlg = page.getByRole('dialog')
  await expect(dlg.locator('.entryLine')).toBeHidden()
  await dlg.locator('summary').click()
  await expect(dlg.locator('.entryLine')).toBeVisible()
  await dlg.getByRole('button', { name: /Бета/ }).click()
  await expect(dlg.getByLabel('Препарат', { exact: true })).toHaveValue('b')
  await page.keyboard.press('Escape')
  await page.locator('.weekItem[aria-pressed=true]').click()
  await expect(dlg.locator('.entryLine')).toBeVisible()
  await dlg.getByRole('button', { name: 'Отметить', exact: true }).click()
  await expect(dlg.getByLabel('Время', { exact: true })).toHaveValue('')
  await dlg.getByRole('button', { name: 'Сейчас', exact: true }).click()
  await expect(dlg.getByLabel('Время', { exact: true })).toHaveValue(/^\d{2}:\d{2}$/)
  await page.keyboard.press('Escape')
  expect(await read(request)).toEqual(before)
})

test('Повтор времени требует выбора и сохраняет только выбранное время и количество', async ({
  page,
  request,
}) => {
  await reset(request, historySeed())
  await home(page)
  await page.locator('.quickDrug').filter({ hasText: 'Альфа' }).click()
  const dlg = page.getByRole('dialog')
  await expect(dlg.getByLabel('Время', { exact: true })).toHaveValue('')
  await dlg.getByRole('button', { name: '12:00', exact: true }).click()
  await expect(dlg.getByLabel('Время', { exact: true })).toHaveValue('12:00')
  await save(page)
  expect((await read(request)).entries.at(-1)).toMatchObject({
    date: at,
    time: '12:00',
    state: 'planned',
    amount: 50,
    note: '',
    site: '',
    debit: false,
  })
})

test('Вид обзора сохраняется без названий препаратов, анализов и записей в хранилище браузера', async ({
  page,
  request,
}) => {
  const d = seed()
  for (let n = 3; n <= 6; n++) d.entries.push({ ...newEntry('a', plusDays(at, n)), amount: 50 })
  await reset(request, d)
  const before = await read(request)
  await home(page)
  await expect(page.locator('.upcomingRow')).toHaveCount(2)
  await page.getByRole('button', { name: 'Настроить обзор' }).click()
  const dlg = page.getByRole('dialog')
  await dlg.getByRole('button', { name: 'Анализы', exact: true }).click()
  await dlg.getByRole('button', { name: 'Четыре дня' }).click()
  await dlg.getByRole('checkbox').uncheck()
  await dlg.getByRole('button', { name: 'Применить' }).click()
  await page.reload()
  await expect(page.locator('.upcomingRow')).toHaveCount(4)
  await expect(page.locator('.overviewRail > section:first-child')).toHaveClass(/labBox/)
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('overview-layout-v1')!))).toEqual({
    labsFirst: true,
    diary: false,
    moreDays: true,
  })
  expect(await read(request)).toEqual(before)
  await page.locator('.reading').first().click()
  await expect(page.locator('h1')).toContainText('Тестовый показатель')
})

test('Неделя с переходом через Новый год, навигация, фильтр, добавление из пустого дня', async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 320, height: 680 })
  await page.goto('/#/calendar/2025-12-31')
  await page.getByRole('button', { name: 'Неделя', exact: true }).click()
  await expect(page.locator('.weekRow')).toHaveCount(7)
  const date = '2026-01-02'
  await expect(page.getByRole('button', { name: localDate(date), exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Следующая неделя' }).click()
  await expect(page).toHaveURL(/calendar\/2026-01-07$/)
  await page.reload()
  await expect(page.locator('.weekRow')).toHaveCount(7)
  await page.getByRole('button', { name: 'Предыдущая неделя' }).click()
  await page.getByRole('button', { name: 'Фильтры' }).click()
  await page.getByLabel('Препарат', { exact: true }).selectOption('b')
  await page.getByRole('button', { name: /Фильтры/ }).click()
  await page.getByRole('button', { name: localDate(date), exact: true }).click()
  const dlg = page.getByRole('dialog')
  await dlg.getByRole('button', { name: 'Добавить · Бета' }).click()
  await dlg.getByRole('textbox', { name: 'Количество' }).fill('1')
  await save(page)
  await expect(page.locator('.weekRow[aria-pressed=true]')).toContainText('Бета')
  expect((await read(request)).entries.at(-1)).toMatchObject({ drugId: 'b', date, amount: 1, debit: false })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
})
