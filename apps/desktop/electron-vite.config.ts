import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'

/**
 * 三段式构建：main / preload 为 CJS（research R2），renderer 为 Web 产物。
 * @opencode/client 为 ESM-only（externalize + 运行时动态 import()，T013 落地）；
 * 本批即使未安装该依赖，external 规则也必须就位，防止未来被打包器内联转换破坏。
 */
export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin({ exclude: ['@riccon/shared'] })],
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
