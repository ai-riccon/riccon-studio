import { defineConfig } from '@playwright/test'

/**
 * L5 E2E：Playwright 驱动真实 Electron + 真实 opencode 引擎（禁 mock 被测对象）。
 * 隔离：每用例独立临时 userData + 独立 XDG_STATE_HOME + 随机端口（fixtures/app.ts）。
 * 串行执行：单实例语义与引擎状态共享，不并行。
 */
export default defineConfig({
  testDir: '.',
  testMatch: '**/*.spec.ts',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: '../playwright-report' }]
  ],
  use: {
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure'
  }
})
