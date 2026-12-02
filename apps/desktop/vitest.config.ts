import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

/** L1 单元测试：node 环境；renderer 组件测试在后续批次按需切换 jsdom。 */
export default defineConfig({
  resolve: {
    alias: {
      '@riccon/shared': resolve(__dirname, '../../packages/shared/src/index.ts')
    }
  },
  test: {
    environment: 'node',
    include: ['src/**/__tests__/**/*.test.{ts,tsx}', 'src/**/*.test.{ts,tsx}'],
    exclude: ['**/node_modules/**', 'out/**', 'dist/**', 'tests/**', 'e2e/**']
  }
})
