import { test, expect, type Locator } from '@playwright/test'

test('На сайте название журнала одинаково в шапке и меню', async ({ page }) => {
  // Включаем интерфейс сайта на тестовой базе, без входа в личный журнал.
  await page.route(/\/$/, async (route) => {
    const response = await route.fetch()
    const html = await response.text()
    await route.fulfill({
      response,
      body: html.replace('<head>', '<head><meta name="medlog-remote" content="1">'),
    })
  })
  await page.goto('/#/home')
  const checkLogo = async (container: Locator) => {
    const logo = container.locator('img')
    await expect(logo).toBeVisible()
    await expect(logo).toHaveJSProperty('naturalWidth', 48)
    await expect(logo).toHaveJSProperty('naturalHeight', 48)
    const favicon = await page.locator('link[rel="icon"][type="image/svg+xml"]').getAttribute('href')
    expect(await logo.getAttribute('src')).toBe(favicon)
  }
  const menu = page.locator('.sideBrand .brand')
  await expect(menu).toBeVisible()
  await checkLogo(menu)
  await expect(menu).toHaveText('MedLog')
  await expect(page.locator('.remoteExit .remoteLogout')).toBeVisible()
  await page.setViewportSize({ width: 360, height: 800 })
  const header = page.locator('.mobileTop .brand')
  await expect(header).toBeVisible()
  await checkLogo(header)
  await expect(header).toHaveText('MedLog')
  await expect(page.locator('.mobileTop .remoteLogout')).toBeVisible()
  await page.getByRole('button', { name: 'Меню', exact: true }).click()
  await expect(menu).toBeVisible()
  await checkLogo(menu)
  await expect(menu).toHaveText('MedLog')
  await page.getByRole('link', { name: 'Данные', exact: true }).click()
  await expect(page.getByText(/не синхронизируются автоматически/)).toBeVisible()
  await page.getByRole('button', { name: 'Войти в ИНВИТРО', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Вход в ИНВИТРО' })).toBeVisible()
  await expect(page.locator('.portal')).not.toContainText(/сервер/i)
})
