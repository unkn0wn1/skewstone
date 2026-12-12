import { defineConfig } from 'playwright/test'

export default defineConfig({
  testDir: 'tests/a11y',
  fullyParallel: true,
  workers: 2,
  retries: 0,
  timeout: 60_000,
  reporter: [
    ['list'],
    ['json', { outputFile: 'tests/a11y-results/report.json' }],
  ],
  use: {
    baseURL: process.env.SITE_QUALITY_ORIGIN ?? 'http://127.0.0.1:4173',
    channel: 'chrome',
    launchOptions: { args: ['--no-sandbox', '--disable-dev-shm-usage'] },
    viewport: { width: 360, height: 640 },
    isMobile: true,
    trace: 'off',
  },
  outputDir: 'tests/a11y-results',
})
