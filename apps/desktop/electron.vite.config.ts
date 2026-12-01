import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'

/**
 * 三段式构建：main / preload 为 CJS（research R2），renderer 为 Web 产物。
 * @opencode/client 为 ESM-only：main 侧 externalize + 运行时动态 import()（T013）。
 * 注意：electron-vite 主进程走 Vite SSR 且 preset 设 `ssr.noExternal: true`，
 * 该模式下 `build.rollupOptions.external` 不保证生效，必须用 `ssr.external` 强制外部化；
 * 另保留 rollupOptions.external 与 resolveId 兜底（防止工具链升级后回退为内联 bundle）。
 */
export default defineConfig({
  main: {
    plugins: [
      externalizeDepsPlugin({ exclude: ['@riccon/shared'] }),
      {
        name: 'riccon:externalize-opencode-client',
        enforce: 'pre',
        resolveId(id) {
          if (id === '@opencode/client' || id.startsWith('@opencode/client/')) {
            return { id, external: true }
          }
        }
      }
    ],
    ssr: {
      external: ['@opencode/client']
    },
    build: {
      rollupOptions: {
        external: ['@opencode/client', /^@opencode\/client\//],
        input: {
          index: resolve(__dirname, 'src/main/index.ts')
        }
      }
    }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/preload/index.ts')
        }
      }
    }
  },
  renderer: {
    root: resolve(__dirname, 'src/renderer'),
    plugins: [react()],
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/renderer/index.html')
        }
      }
    }
  }
})
