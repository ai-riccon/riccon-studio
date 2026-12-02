import { defineConfig } from '@playwright/test'

/**
 * 004 验收（spec-auditor）专用 Playwright 配置：
 * - 仅运行 converge-evidence/acceptance-004.spec.ts（审计证据工具，非产品测试）
 * - 真实 Electron + 真实 opencode 引擎（fixtures/app 隔离 userData/XDG/随机端口）
 */
export default defineConfig({
  testDir: '.',
  testMatch: 'acceptance-004.spec.ts',
  timeout: 300_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure'
  }
})
