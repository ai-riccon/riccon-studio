import { defineConfig } from '@playwright/test'

/**
 * spec-auditor 006 E2E 验收专用配置（证据工具，非产品测试树）：
 * - 真实 Electron + 真实 opencode 引擎；隔离 userData/XDG/随机端口（复用 e2e/fixtures/app）
 * - 单 worker 串行；截图由用例显式落 acceptance/audit/screenshots
 */
export default defineConfig({
  testDir: '.',
  testMatch: 'audit-acceptance.spec.ts',
  timeout: 240_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: { trace: 'off', screenshot: 'off', video: 'off' }
})
