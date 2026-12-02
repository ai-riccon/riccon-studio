import { spawn } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import {
  _electron,
  test as base,
  type ElectronApplication,
  type Page
} from '@playwright/test'
import {
  allocateFreePort,
  isProcessAlive,
  readEngineRegistration,
  waitForProcessExit
} from './engine'

/**
 * E2E 隔离基座（testing-standards §4）：
 * - 每用例独立临时 userData（--user-data-dir）与独立 XDG_STATE_HOME（opencode service 注册隔离）
 * - 每用例独立 XDG_DATA_HOME/XDG_CACHE_HOME/XDG_CONFIG_HOME（禁止读取开发者真实 opencode.db）
 * - 随机空闲端口经 RICCON_ENGINE_PORT 注入（产品 locate 读取并传 `serve --port`）
 * - T048 冷启动稳定化：预置 models.dev 注册表 seed（`OPENCODE_MODELS_PATH` +
 *   `OPENCODE_DISABLE_MODELS_FETCH=1`），消除每用例网络抓取造成的冷启动抖动；
 *   seed 首次从 models.dev 官方 JSON 抓取后缓存于系统临时目录（仅供测试，不入库），
 *   每次启动复制到本用例临时根，跨用例/跨轮次结果一致
 * - teardown：关闭应用 → 仅清理本临时 state 目录注册的引擎进程（禁止误杀用户自装 opencode）
 *   → 删除临时目录
 * - launchStartedAt：应用 spawn 前的起始时间戳（SC-001 计时口径）
 */

const desktopRoot = path.resolve(__dirname, '../..')

/**
 * T048：models.dev 注册表 seed 缓存（系统临时目录，跨用例/轮次复用）。
 * models.dev api.json 约 6.7MB；模型注册表解析在引擎侧约 10s（isolated 探测：
 * seed 生效后 provider/integration 无网络可用）。缺少/过期时抓取官方源；
 * 抓取失败则退回引擎默认网络抓取（测试仍可运行，批次报告登记该情况）。
 */
const modelsSeedDir = path.join(tmpdir(), 'riccon-e2e-models-seed')
const modelsSeedPath = path.join(modelsSeedDir, 'models.json')
const modelsSeedMetaPath = path.join(modelsSeedDir, 'meta.json')
const MODELS_SEED_MIN_BYTES = 1_000_000
const MODELS_SEED_TTL_MS = 7 * 24 * 60 * 60 * 1000

let modelsSeedPromise: Promise<string | null> | null = null

async function readModelsSeedMeta(): Promise<{ size: number; fetchedAt: number } | null> {
  try {
    const meta = JSON.parse(await readFile(modelsSeedMetaPath, 'utf8')) as {
      size?: unknown
      fetchedAt?: unknown
    }
    if (typeof meta.size !== 'number' || typeof meta.fetchedAt !== 'number') {
      return null
    }
    return { size: meta.size, fetchedAt: meta.fetchedAt }
  } catch {
    return null
  }
}

async function modelsSeedIsValid(): Promise<boolean> {
  try {
    const meta = await readModelsSeedMeta()
    if (meta === null) {
      return false
    }
    const info = await stat(modelsSeedPath)
    return info.size === meta.size && info.size >= MODELS_SEED_MIN_BYTES
  } catch {
    return false
  }
}

/**
 * 确保 models.dev seed 可用，返回 seed 文件路径；不可用时返回 null（回退网络）。
 * 并发启动共享同一 Promise（workers=1 仍防御同进程重复解析）。
 */
export function ensureModelsSeed(): Promise<string | null> {
  modelsSeedPromise ??= (async () => {
    if (await modelsSeedIsValid()) {
      const meta = await readModelsSeedMeta()
      if (meta !== null && Date.now() - meta.fetchedAt < MODELS_SEED_TTL_MS) {
        return modelsSeedPath
      }
    }
    try {
      await mkdir(modelsSeedDir, { recursive: true })
      const response = await fetch('https://models.dev/api.json', {
        signal: AbortSignal.timeout(30_000)
      })
      if (!response.ok) {
        throw new Error(`models.dev HTTP ${response.status}`)
      }
      const text = await response.text()
      const bytes = Buffer.byteLength(text, 'utf8')
      if (bytes < MODELS_SEED_MIN_BYTES) {
        throw new Error(`models.dev payload too small: ${bytes}`)
      }
      const tempPath = `${modelsSeedPath}.${process.pid}.tmp`
      await writeFile(tempPath, text, 'utf8')
      await rename(tempPath, modelsSeedPath)
      await writeFile(
        modelsSeedMetaPath,
        JSON.stringify({ size: bytes, fetchedAt: Date.now(), source: 'https://models.dev/api.json' }),
        'utf8'
      )
      return modelsSeedPath
    } catch (error) {
      // 过期但完整的旧 seed 仍优于无 seed（避免每用例网络抖动）
      if (await modelsSeedIsValid()) {
        return modelsSeedPath
      }
      console.warn(
        `[e2e] models.dev seed unavailable, falling back to engine network fetch: ${String(error)}`
      )
      return null
    }
  })()
  return modelsSeedPromise
}

/** Windows 临时目录/文件句柄释放存在延迟：清理失败时重试（T044）。 */
export async function retryCleanup(
  task: () => Promise<void>,
  attempts = 40,
  delayMs = 300
): Promise<void> {
  let lastError: unknown = null
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      await task()
      return
    } catch (error) {
      lastError = error
      await new Promise((resolve) => setTimeout(resolve, delayMs))
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError))
}

/**
 * 兜底清理：外部扫描器（Defender/Search）可能短暂锁定临时工作空间目录（空目录 EBUSY/EPERM）。
 * 测试体不因清理失败而失败；派发 detached Node 进程在 worker 退出后继续重试删除。
 */
export function scheduleDeferredDirectoryRemoval(
  target: string,
  options: { delayMs?: number; attempts?: number; intervalMs?: number } = {}
): void {
  const delayMs = options.delayMs ?? 5_000
  const attempts = options.attempts ?? 720
  const intervalMs = options.intervalMs ?? 500
  const script = [
    `const fs=require('fs')`,
    `const target=${JSON.stringify(target)}`,
    `let n=0`,
    `const tick=()=>{try{fs.rmSync(target,{recursive:true,force:true});return}catch(e){if(++n<${attempts})setTimeout(tick,${intervalMs})}}`,
    `setTimeout(tick,${delayMs})`
  ].join(';')
  const child = spawn(process.execPath, ['-e', script], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true
  })
  child.unref()
}

/** 附件注入清单（仅未打包 + RICCON_E2E_ATTACHMENT_MANIFEST；产品路径仍走原生对话框）。 */
export interface AttachmentManifestFixture {
  dir: string
  path: string
  set(paths: readonly string[]): Promise<void>
  cleanup(): Promise<void>
}

export async function createAttachmentManifest(): Promise<AttachmentManifestFixture> {
  const dir = await mkdtemp(path.join(tmpdir(), 'riccon-e2e-attachment-'))
  const manifestPath = path.join(dir, 'attachments.json')
  await writeFile(manifestPath, '[]', 'utf8')
  process.env['RICCON_E2E_ATTACHMENT_MANIFEST'] = manifestPath
  return {
    dir,
    path: manifestPath,
    set: async (paths) => {
      await writeFile(manifestPath, JSON.stringify(paths), 'utf8')
    },
    cleanup: async () => {
      delete process.env['RICCON_E2E_ATTACHMENT_MANIFEST']
      await retryCleanup(async () => {
        await rm(dir, { recursive: true, force: true })
      })
    }
  }
}

export type AppFixtures = {
  userDataDir: string
  stateDir: string
  enginePort: number
  /** 应用进程 spawn 前的时间戳（约等于 spawn 时刻） */
  launchStartedAt: number
  /** 用例级附加环境变量（test.use({ extraEnv: {...} })） */
  extraEnv: Record<string, string>
  app: ElectronApplication
  window: Page
}

export interface LaunchAppOptions {
  userDataDir: string
  stateDir: string
  enginePort: number
  extraEnv?: Record<string, string>
}

/** 以隔离环境启动 Electron（app fixture 与"重启恢复"用例共用）。 */
export async function launchElectronApp(
  options: LaunchAppOptions
): Promise<ElectronApplication> {
  // T047：隔离全部 XDG 目录（DATA/CACHE 曾缺失 → 引擎读取开发者真实 opencode.db，
  // 设置页出现真实凭证 label（PII）并写入验收截图）。置于测试临时 userData 根内：
  // - 跨同测试 relaunch 复用（会话/模型持久状态仍在隔离 DB 中）；
  // - userDataDir fixture 的 retryCleanup（40×300ms 退避）统一清理（Windows 句柄 EBUSY）。
  const xdgDataHome = path.join(options.userDataDir, 'xdg-data')
  const xdgCacheHome = path.join(options.userDataDir, 'xdg-cache')
  const xdgConfigHome = path.join(options.userDataDir, 'xdg-config')
  await mkdir(xdgDataHome, { recursive: true })
  await mkdir(xdgCacheHome, { recursive: true })
  await mkdir(xdgConfigHome, { recursive: true })
  // T048：预置 models.dev 注册表（引擎支持 OPENCODE_MODELS_PATH/OPENCODE_DISABLE_MODELS_FETCH，
  // 二进制内 `models:{url,file,fetch}` 解析 env）。复制到本用例临时根后只读挂载，
  // 关闭网络抓取 → 冷启动时序稳定；seed 不可用时回退引擎默认网络行为。
  const modelsSeed = await ensureModelsSeed()
  let modelsEnv: Record<string, string> = {}
  if (modelsSeed !== null) {
    try {
      const seedTarget = path.join(options.userDataDir, 'models-seed.json')
      await copyFile(modelsSeed, seedTarget)
      modelsEnv = {
        OPENCODE_MODELS_PATH: seedTarget,
        OPENCODE_DISABLE_MODELS_FETCH: '1'
      }
    } catch (error) {
      console.warn(`[e2e] models seed copy failed, falling back to network fetch: ${String(error)}`)
    }
  }
  const electronApp = await _electron.launch({
    args: ['.', `--user-data-dir=${options.userDataDir}`],
    cwd: desktopRoot,
    env: {
      ...process.env,
      XDG_STATE_HOME: options.stateDir,
      XDG_DATA_HOME: xdgDataHome,
      XDG_CACHE_HOME: xdgCacheHome,
      XDG_CONFIG_HOME: xdgConfigHome,
      ...modelsEnv,
      RICCON_ENGINE_PORT: String(options.enginePort),
      RICCON_E2E_LAUNCH_STARTED_AT: String(Date.now()),
      ELECTRON_ENABLE_LOGGING: '1',
      ...options.extraEnv
    }
  })
  if (process.env['RICCON_E2E_DEBUG_MAIN'] !== undefined) {
    electronApp.process().stderr?.on('data', (chunk: Buffer) => {
      console.log('[electron-main]', chunk.toString().trim())
    })
  }
  return electronApp
}

/**
 * 兜底终止本临时 state 目录注册的引擎（禁止误杀用户进程）。
 * 引擎可能在应用关闭过程中被自动重启并改写 service.json → 最多复核 3 轮。
 */
export async function terminateRegisteredEngine(stateDir: string): Promise<void> {
  let lastPid: number | null = null
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const registration = await readEngineRegistration(stateDir)
    if (registration === null) {
      return
    }
    if (registration.pid === lastPid && !isProcessAlive(registration.pid)) {
      return
    }
    lastPid = registration.pid
    if (isProcessAlive(registration.pid)) {
      try {
        process.kill(registration.pid)
      } catch {
        // 进程可能已退出
      }
      await waitForProcessExit(registration.pid, 3_000)
    }
    await new Promise((resolve) => setTimeout(resolve, 300))
  }
}

/** 关闭应用并兜底清理本临时 state 目录注册的引擎（禁止误杀用户进程）。 */
export async function stopElectronApp(
  electronApp: ElectronApplication,
  stateDir: string
): Promise<void> {
  // 关闭前先捕获注册 PID：应用退出可能删除 service.json 但引擎子进程短暂存活，
  // 仅靠 close 后读取会漏杀并导致临时工作空间 EBUSY（B13/T052 同源 flake）。
  const beforeClose = await readEngineRegistration(stateDir)
  let electronProcess: ReturnType<ElectronApplication['process']> | null = null
  try {
    electronProcess = electronApp.process()
  } catch {
    // 应用已关闭时 process() 不可用；仍执行引擎兜底清理
  }
  const electronPid = electronProcess?.pid
  if (process.env['RICCON_E2E_DEBUG_CLEANUP'] !== undefined) {
    console.log('[cleanup] before close', { enginePid: beforeClose?.pid, electronPid })
  }
  await electronApp.close().catch(() => undefined)
  // 等待 Electron 主进程真正退出：close() resolve 时子进程/文件句柄可能尚未释放
  if (electronProcess !== null && electronPid !== undefined) {
    if (electronProcess.exitCode === null && electronProcess.signalCode === null) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 5_000)
        electronProcess?.once('exit', () => {
          clearTimeout(timer)
          resolve()
        })
      })
    }
    await waitForProcessExit(electronPid, 5_000)
  }
  if (beforeClose !== null && isProcessAlive(beforeClose.pid)) {
    if (process.env['RICCON_E2E_DEBUG_CLEANUP'] !== undefined) {
      console.log('[cleanup] killing pre-close engine', beforeClose.pid)
    }
    try {
      process.kill(beforeClose.pid)
    } catch {
      // 进程可能已退出
    }
    await waitForProcessExit(beforeClose.pid, 5_000)
  }
  if (process.env['RICCON_E2E_DEBUG_CLEANUP'] !== undefined) {
    console.log('[cleanup] before terminateRegistered', {
      electronAlive: electronPid !== undefined && isProcessAlive(electronPid),
      engineAlive: beforeClose !== null && isProcessAlive(beforeClose.pid)
    })
  }
  await terminateRegisteredEngine(stateDir)
}

export const test = base.extend<AppFixtures>({
  // eslint-disable-next-line no-empty-pattern -- Playwright 要求 fixture 首参为对象解构
  userDataDir: async ({}, use) => {
    const dir = await mkdtemp(path.join(tmpdir(), 'riccon-e2e-userdata-'))
    try {
      await use(dir)
    } finally {
      await retryCleanup(async () => {
        await rm(dir, { recursive: true, force: true })
      })
    }
  },

  // eslint-disable-next-line no-empty-pattern -- Playwright 要求 fixture 首参为对象解构
  stateDir: async ({}, use) => {
    const dir = await mkdtemp(path.join(tmpdir(), 'riccon-e2e-state-'))
    try {
      await use(dir)
    } finally {
      // 兜底：删除目录前再确认临时 state 注册的引擎已退出（正常路径由 app teardown 处理）
      await terminateRegisteredEngine(dir)
      await retryCleanup(async () => {
        await rm(dir, { recursive: true, force: true })
      })
    }
  },

  // eslint-disable-next-line no-empty-pattern -- Playwright 要求 fixture 首参为对象解构
  enginePort: async ({}, use) => {
    await use(await allocateFreePort())
  },

  // eslint-disable-next-line no-empty-pattern -- Playwright 要求 fixture 首参为对象解构
  launchStartedAt: async ({}, use) => {
    await use(Date.now())
  },

  // eslint-disable-next-line no-empty-pattern -- Playwright 要求 fixture 首参为对象解构
  extraEnv: async ({}, use) => {
    await use({})
  },

  app: async (
    { userDataDir, stateDir, enginePort, launchStartedAt, extraEnv },
    use
  ) => {
    const electronApp = await launchElectronApp({
      userDataDir,
      stateDir,
      enginePort,
      extraEnv: { ...extraEnv, RICCON_E2E_LAUNCH_STARTED_AT: String(launchStartedAt) }
    })
    try {
      await use(electronApp)
    } finally {
      await stopElectronApp(electronApp, stateDir)
    }
  },

  window: async ({ app }, use) => {
    const page = await app.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    await use(page)
  }
})

export const expect = test.expect
