import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

/**
 * L2 集成测试：真实进程/网络语义，串行执行（fileParallelism=false），
 * 引擎类用例须自管独立 userData / XDG_STATE_HOME（testing-standards §4）。
 */
export default defineConfig({
  resolve: {
    alias: {
      '@riccon/shared': resolve(__dirname, '../../packages/shared/src/index.ts')
    }
  },
  test: {
    environment: 'node',
    include: ['tests/integration/**/*.test.ts'],
    passWithNoTests: true,
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 30_000
  }
})
