import { mkdtemp, rm } from 'node:fs/promises'
import net from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import {
  _electron,
  test as base,
  type ElectronApplication,
  type Page
} from '@playwright/test'

/**
 * E2E 隔离基座（testing-standards §4）：
 * - 每用例独立临时 userData（--user-data-dir）与独立 XDG_STATE_HOME（opencode service 注册隔离）
 * - 随机空闲端口经 RICCON_ENGINE_PORT 注入（引擎实现后消费）
 * - teardown 关闭应用进程并删除临时目录
 */

const desktopRoot = path.resolve(__dirname, '../..')

export async function allocateFreePort(): Promise<number> {
  return await new Promise((resolvePort, reject) => {
    const server = net.createServer()
    server.unref()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      if (address === null || typeof address === 'string') {
        server.close()
        reject(new Error('failed to allocate a free TCP port'))
        return
      }
      const { port } = address
      server.close(() => resolvePort(port))
    })
  })
}

async function makeTempDir(prefix: string): Promise<string> {
  return await mkdtemp(path.join(tmpdir(), `riccon-e2e-${prefix}-`))
}

export type AppFixtures = {
  userDataDir: string
  stateDir: string
  enginePort: number
  app: ElectronApplication
  window: Page
}

export const test = base.extend<AppFixtures>({
  userDataDir: async (_fixtures, use) => {
    const dir = await makeTempDir('userdata')
    try {
      await use(dir)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  },

  stateDir: async (_fixtures, use) => {
    const dir = await makeTempDir('state')
    try {
      await use(dir)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  },

  enginePort: async (_fixtures, use) => {
    await use(await allocateFreePort())
  },

  app: async ({ userDataDir, stateDir, enginePort }, use) => {
    const electronApp = await _electron.launch({
      args: ['.', `--user-data-dir=${userDataDir}`],
      cwd: desktopRoot,
      env: {
        ...process.env,
        XDG_STATE_HOME: stateDir,
        RICCON_ENGINE_PORT: String(enginePort),
        ELECTRON_ENABLE_LOGGING: '1'
      }
    })
    try {
      await use(electronApp)
    } finally {
      await electronApp.close()
    }
  },

  window: async ({ app }, use) => {
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    await use(page)
  }
})

export const expect = test.expect
