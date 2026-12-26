import { defineConfig } from '@playwright/test'
const url = 'http://127.0.0.1:45491'
export default defineConfig({
  testDir: './test/browser',
  outputDir: '.tmp/browser-tests',
  workers: 1,
  timeout: 25000,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: url,
    channel: process.env.TEST_BROWSER ?? (process.platform === 'win32' ? 'msedge' : undefined),
    viewport: { width: 1366, height: 840 },
    locale: 'ru-RU',
    headless: true,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    actionTimeout: 4500,
  },
  webServer: {
    command: 'node --import tsx scripts/test-server.ts',
    url: url + '/health',
    reuseExistingServer: false,
    timeout: 20000,
  },
})
