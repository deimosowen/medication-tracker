import { test, expect, type APIRequestContext } from '@playwright/test'
import { emptyDb, newLab, newEntry, type Entry } from '../../shared/model'
import { today, plusDays, fullDate } from '../../shared/dates'

const at = today()
const headers = { 'X-Medlog': 'local' }
async function read(request: APIRequestContext) {
  const res = await request.get('/api/data', { headers })
  expect(res.url()).toMatch(/^http:\/\/127\.0\.0\.1:45491\//)
  return res.json()
}
function samples() {
  const db = emptyDb(at)
  for (const [id, name] of [
    ['a', 'Энантат'],
    ['b', 'Пропионат'],
    ['c', 'Анастразол'],
  ]) {
    db.drugs.push({
      id,
      name,
      unit: 'мг',
      form: id === 'c' ? 'tablet' : 'injection',
      aliases: [],
      color: 0,
      note: '',
      archived: false,
    })
  }
  const inject = (id: string, date: string, state: Entry['state'] = 'recorded') =>
    db.entries.push({
      ...newEntry(id, date),
      state,
      amount: 42,
      sourceKey: state === 'recorded' ? id + date : '',
    })
  for (const [i, lag] of [1, 2, 2, 3, 4, 4, 4, 5, 6].entries()) {
    const date = plusDays(at, -20 * (9 - i))
    inject(i === 1 ? 'b' : 'a', plusDays(date, -lag))
    if (i === 2) inject('a', date)
    inject('c', date)
    inject('c', plusDays(date, -4))
    db.labs.push({
      ...newLab(date),
      name: 'Тестостерон',
      code: '64TES',
      unit: 'нмоль/л',
      value: i === 0 ? '>45' : String([0, 24, 16, 29, 30, 17, 26, 34, 32][i]),
      time: '08:00',
    })
    db.labs.push({
      ...newLab(date),
      name: 'Эстрадиол',
      code: '62E2',
      unit: 'пмоль/л',
      value: i === 0 ? '<15' : String(i * 17),
      time: '08:00',
    })
  }
  inject('a', plusDays(at, -1), 'done')
  return db
}
test.beforeEach(async ({ request }) => {
  const db = await read(request)
  const res = await request.post('/api/restore', {
    data: samples(),
    headers: { ...headers, 'X-Revision': String(db.rev) },
  })
  expect(res.ok(), res.ok() ? '' : await res.text()).toBeTruthy()
})
test('Утро, точки измерений, фильтры и проверка даты не меняют журнал', async ({ page, request }) => {
  const before = await read(request)
  await page.goto('/#/labs')
  await page.getByText('Аналитика приёмов').click()
  await page.getByRole('link', { name: 'Сравнение', exact: true }).click()
  await expect(page.locator('.iaChart')).toContainText('8 из 9')
  await expect(page.locator('.iaMorning')).toContainText('Недостаточно данных')
  await expect(page.locator('.iaPoint')).toHaveCount(9)
  await page.locator('.iaPoint').first().click()
  await expect(page.locator('.iaPointInfo')).toContainText('>45 нмоль/л')
  await page.getByText('Параметры сравнения').click()
  await page.getByLabel('При неполном времени').uncheck()
  await expect(page.locator('.iaChart')).toContainText('7 из 9')
  await page.getByLabel('Учитывать инъекции').uncheck()
  await expect(page.locator('.iaChart')).toContainText('0 из 9')
  await page.getByLabel('Учитывать инъекции').check()
  await page.getByLabel('Фильтр сопоставлений').selectOption('out')
  await expect(page.locator('.iaHistory')).toContainText('Неясен порядок')
  await page.getByLabel('Фильтр сопоставлений').selectOption('all')
  await page.getByRole('button', { name: fullDate(plusDays(at, -20)), exact: true }).click()
  await expect(page.locator('.iaActual')).toContainText('32 нмоль/л')
  await expect(page.getByLabel('Дата оценки')).toHaveValue(plusDays(at, -20))
  await page.getByRole('button', { name: 'Сегодня', exact: true }).click()
  await page.getByRole('button', { name: 'На день позже' }).click()
  await expect(page.getByLabel('Дата оценки')).toHaveValue(plusDays(at, 1))
  await expect(page.locator('.iaMorning')).toContainText('будущей даты')
  await page.getByRole('button', { name: 'Открыть день' }).click()
  await expect(page).toHaveURL(new RegExp('calendar/' + plusDays(at, 1)))
  expect(await read(request)).toEqual(before)
})
test('Эстрадиол, локальный разбор и отказ при недоступном помощнике', async ({ page, request }) => {
  const before = await read(request)
  await page.goto('/#/insights/estradiol')
  await page.getByLabel('Фильтр по записям анастрозола').selectOption({ index: 2 })
  await page.locator('.e2Row').first().click()
  await expect(page.locator('.e2Details')).toContainText('Порядок неизвестен')
  await page.getByRole('link', { name: 'Разбор Qwen' }).click()
  await page.getByRole('button', { name: 'Разобрать данные' }).click()
  await expect(page.locator('.iaQwen')).toContainText('Нет связи с помощником')
  const invalid = await request.post('/api/insights', {
    headers: { ...headers, 'X-Revision': String(before.rev) },
    data: { day: at, morning: true, imported: true, prompt: 'Другой текст' },
  })
  expect(invalid.status()).toBe(400)
  await page.route('**/api/insights', async (route) => {
    expect(route.request().postDataJSON()).toEqual({ day: at, morning: true, imported: true })
    await route.fulfill({ json: { focus: ['timing'], facts: [{ id: 'timing', count: 9, total: 9 }] } })
  })
  await page.getByRole('button', { name: 'Разобрать данные' }).click()
  await expect(page.locator('.iaFact')).toContainText('9 из 9')
  await page.getByText('Посмотреть приёмы').click()
  await expect(page).toHaveURL(/insights\/estradiol/)
  expect(await read(request)).toEqual(before)
})
test('Аналитика помещается на узких и широких экранах', async ({ page }) => {
  for (const width of [1366, 990, 390, 320]) {
    await page.setViewportSize({ width, height: 890 })
    for (const tab of ['', '/history', '/estradiol', '/qwen']) {
      await page.goto('/#/insights' + tab)
      await expect(
        page.locator(
          tab === ''
            ? '.lcPanel'
            : tab === '/history'
              ? '.iaChart'
              : tab === '/qwen'
                ? '.iaQwen'
                : '.e2Table',
        ),
      ).toBeVisible()
      if (process.env.INSIGHT_SHOTS && (width === 1366 || width === 390))
        await page.screenshot({ path: '.tmp/' + width + (tab.slice(1) || 'insights') + '.png' })
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
        tab + ' ' + width,
      ).toBeLessThanOrEqual(width)
    }
  }
})
test('Уровень сейчас и на выбранный час пересчитывается без сохранения данных', async ({ page, request }) => {
  const before = await read(request)
  await page.goto('/#/insights')
  await expect(page.locator('.lcNumber')).toContainText('нмоль/л')
  await expect(page.locator('.lcLast')).toContainText('12:00')
  await expect(page.locator('.lcKicker')).toContainText('Оценка сейчас')
  await page.getByLabel('Дата расчёта').fill(plusDays(at, -1))
  await page.getByLabel('Время расчёта').fill('14:00')
  await expect(page.locator('.lcLast')).toContainText('прошло 2 ч 0 мин')
  await page.getByText('Время и записи инъекций').click()
  await page.getByLabel('Время инъекций без отметки').fill('12:30')
  await expect(page.locator('.lcLast')).toContainText('прошло 1 ч 30 мин')
  await page.getByLabel('Момент на графике').press('ArrowLeft')
  await expect(page.locator('.lcTooltip')).toContainText('12:00')
  await page.getByLabel('Учитывать записи из таблицы').uncheck()
  await expect(page.locator('.lcEmpty')).toContainText('три точных анализа')
  await page.getByLabel('Учитывать записи из таблицы').check()
  await page.getByRole('button', { name: 'Сейчас', exact: true }).click()
  await expect(page.locator('.lcKicker')).toContainText('Оценка сейчас')
  await expect(page.getByLabel('Дата расчёта')).toHaveValue(at)
  await page.getByText('Проверки по датам, нмоль/л').click()
  await expect(page.locator('.lcCheck').last()).toBeVisible()
  expect(await read(request)).toEqual(before)
})
