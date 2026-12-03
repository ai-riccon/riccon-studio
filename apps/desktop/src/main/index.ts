import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  safeStorage,
  session,
  shell,
  type OpenDialogOptions
} from 'electron'
import type { AppInfo, AppSettingsPatch, IpcEventChannel } from '@riccon/shared'
import { createAttachmentService } from './chat/attachments'
import { resolveChatConnection } from './chat/connection'
import { ChatEventLog, createChatEventBridge } from './chat/event-bridge'
import { createChatGateway } from './chat/gateway'
import { EngineLifecycle } from './engine/lifecycle'
import {
  locateEngine,
  readBundledNotice,
  resolveEnginePlatform,
  resolveResourcesEngineDir
} from './engine/locate'
import { createEngineFileBackend } from './files/engine-backend'
import { createLocalFileBackend } from './files/local-backend'
import { createFileService } from './files/service'
import { buildAppMenuTemplate } from './menu/app-menu'
import { createModelsGateway } from './models/gateway'
import { createModelsOAuth } from './models/oauth'
import { registerAppIpc } from './ipc/app'
import { registerChatIpc } from './ipc/chat'
import {
  EngineModeController,
  registerEngineIpc,
  registerEngineModeIpc
} from './ipc/engine'
import { registerFilesIpc } from './ipc/files'
import { registerModelsIpc } from './ipc/models'
import { registerWorkspaceIpc, type WorkspaceDialog } from './ipc/workspace'
import { IpcRegistry, type IpcTransport } from './ipc/registry'
import { registerUpdateIpc, sharedEngineUpdateLock } from './ipc/update'
import { writeCrashLog } from './settings/privacy'
import { createSecureStorage } from './settings/secure'
import { SettingsStore } from './settings/store'
import { AppUpdateManager } from './updater/app-update'
import { cleanupIncompleteDownloads, resolveRuntimeEngineBinary } from './updater/engine-update'
import { createWorkspaceService } from './workspace/service'

/**
 * 主进程入口（T011/T023）：
 * - 用户级单实例锁（research R5）；second-instance 聚焦已有窗口
 * - 窗口创建 + 安全基线（contextIsolation/sandbox/nodeIntegration 关闭；生产 CSP）
 * - 引擎编排：runtime 安装版优先 → 内置 fallback；模式控制器（bundled ⇄ external）
 * - 启动清理未完成更新下载；引擎更新持久化 AppSettings.engine.activeVersion/previousVersion
 * - IPC：settings/privacy/workspaces/app + engine（基础/模式）+ update（检查/安装/回滚）
 */

const isDev = !app.isPackaged

let mainWindow: BrowserWindow | null = null
let lifecycle: EngineLifecycle | null = null
let modeController: EngineModeController | null = null
let disposeEngineIpc: (() => void) | null = null
let disposeChatIpc: (() => void) | null = null

function requireLifecycle(): EngineLifecycle {
  if (lifecycle === null) {
    throw new Error('引擎生命周期尚未初始化')
  }
  return lifecycle
}

function focusMainWindow(): void {
  if (mainWindow === null || mainWindow.isDestroyed()) {
    return
  }
  if (mainWindow.isMinimized()) {
    mainWindow.restore()
  }
  mainWindow.show()
  mainWindow.focus()
}

function applyProductionCsp(): void {
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [
          "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'"
        ]
      }
    })
  })
}

function createMainWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 640,
    show: false,
    autoHideMenuBar: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false
    }
  })

  window.once('ready-to-show', () => {
    window.show()
  })
  window.on('closed', () => {
    if (mainWindow === window) {
      mainWindow = null
    }
  })

  window.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url)
    return { action: 'deny' }
  })

  const rendererUrl = process.env['ELECTRON_RENDERER_URL']
  if (isDev && rendererUrl) {
    void window.loadURL(rendererUrl)
  } else {
    void window.loadFile(join(__dirname, '../renderer/index.html'))
  }

  mainWindow = window
  return window
}

let crashHandlersInstalled = false

/** 崩溃/未处理异常 → 本地日志（userData/logs；100MB/7 天滚动；默认不上传，NFR-009/T028）。 */
function installCrashLogHandlers(userDataDir: string): void {
  if (crashHandlersInstalled) {
    return
  }
  crashHandlersInstalled = true
  process.on('uncaughtException', (error) => {
    void writeCrashLog(
      userDataDir,
      `${new Date().toISOString()} uncaughtException
${error.stack ?? error.message}
`,
      { name: 'main-uncaught' }
    ).catch(() => undefined)
  })
  process.on('unhandledRejection', (reason) => {
    const detail = reason instanceof Error ? (reason.stack ?? reason.message) : String(reason)
    void writeCrashLog(
      userDataDir,
      `${new Date().toISOString()} unhandledRejection
${detail}
`,
      { name: 'main-unhandled' }
    ).catch(() => undefined)
  })
}

function broadcast(channel: IpcEventChannel, payload: unknown): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) {
      window.webContents.send(channel, payload)
    }
  }
}

/** renderer 入口剥离 engine.activeVersion/previousVersion（仅供 main 内部更新持久化）。 */
function sanitizeSettingsPatch(patch: AppSettingsPatch): AppSettingsPatch {
  const sanitized: AppSettingsPatch = {}
  if (patch.update !== undefined) {
    sanitized.update = patch.update
  }
  if (patch.privacy !== undefined) {
    sanitized.privacy = patch.privacy
  }
  if (patch.engine?.mode !== undefined) {
    sanitized.engine = { mode: patch.engine.mode }
  }
  if (patch.externalServer !== undefined) {
    sanitized.externalServer = patch.externalServer
  }
  // 003：默认模型（结构归一/非法回退 null 由 SettingsStore 负责）
  if (patch.models !== undefined) {
    sanitized.models = patch.models
  }
  return sanitized
}

async function bootstrap(): Promise<void> {
  if (!isDev) {
    applyProductionCsp()
  }

  const userDataDir = app.getPath('userData')
  const resourcesEngineDir = resolveResourcesEngineDir({
    isPackaged: app.isPackaged,
    resourcesPath: process.resourcesPath,
    appPath: app.getAppPath()
  })
  const platform = resolveEnginePlatform()
  const settingsStore = new SettingsStore({
    userDataDir,
    secureStorage: createSecureStorage(safeStorage)
  })
  installCrashLogHandlers(userDataDir)
  const appUpdate = new AppUpdateManager({
    readSettings: () => settingsStore.getView(),
    getAppVersion: () => app.getVersion(),
    isPackaged: app.isPackaged,
    broadcast
  })

  const getBundledVersion = async (): Promise<string> => {
    const notice = await readBundledNotice(resourcesEngineDir)
    return notice.version ?? 'unknown'
  }
  const getRuntimeBinary = async (): Promise<{ version: string; binaryPath: string } | null> => {
    if (platform === null) {
      return null
    }
    return await resolveRuntimeEngineBinary(userDataDir, platform)
  }
  const getCurrentEngineVersion = async (): Promise<string | null> => {
    const runtime = await getRuntimeBinary()
    if (runtime !== null) {
      return runtime.version
    }
    const notice = await readBundledNotice(resourcesEngineDir)
    return notice.version
  }

  // 启动清理未完成更新下载（T021/T023）
  await cleanupIncompleteDownloads(userDataDir).catch(() => [])

  lifecycle = new EngineLifecycle({
    locate: async () => {
      const runtime = await getRuntimeBinary()
      return await locateEngine({
        resourcesEngineDir,
        ...(runtime !== null ? { runtimeBinaryPath: runtime.binaryPath } : {})
      })
    }
  })

  const controller = new EngineModeController({
    lifecycle,
    readSettings: () => settingsStore.getView(),
    saveSettings: (patch) => settingsStore.update(patch),
    getSecret: () => settingsStore.getSecret(),
    isEngineUpdateInProgress: () => sharedEngineUpdateLock.isBusy()
  })
  modeController = controller
  await controller.initialize()

  const transport: IpcTransport = {
    handle: (channel, listener) => {
      ipcMain.handle(channel, (event, payload) => listener(event, payload))
    }
  }
  const registry = new IpcRegistry(transport)

  registerAppIpc(registry, {
    getAppInfo: (): AppInfo => {
      const state = controller.getState()
      const info: AppInfo = {
        appVersion: app.getVersion(),
        platform: process.platform,
        arch: process.arch
      }
      const engineVersion = state.version ?? undefined
      if (state.status === 'ready' && engineVersion !== undefined && state.url !== undefined) {
        info.engine = { version: engineVersion, url: state.url }
      }
      return info
    },
    openLogs: async () => {
      const logsDir = join(userDataDir, 'logs')
      await mkdir(logsDir, { recursive: true })
      const failure = await shell.openPath(logsDir)
      if (failure.length > 0) {
        throw new Error(`无法打开日志目录: ${failure}`)
      }
    }
  })
  registry.register('settings:get', () => settingsStore.getView())
  registry.register('settings:update', async (patch) => settingsStore.update(sanitizeSettingsPatch(patch)))
  registry.register('privacy:setConsent', async (consent) =>
    settingsStore.update({
      privacy: {
        ...(consent.telemetry !== undefined ? { telemetryOptIn: consent.telemetry } : {}),
        ...(consent.crashReporting !== undefined
          ? { crashReportingOptIn: consent.crashReporting }
          : {})
      }
    })
  )
  registry.register('workspaces:list', async () => settingsStore.listWorkspaces())

  // 002：聊天传输装配（gateway/事件桥/附件/工作空间 IPC；连接与凭证仅在 main）
  const showOpenDialog: WorkspaceDialog['showOpenDialog'] = async (options) => {
    const dialogOptions: OpenDialogOptions = {
      ...(options.title !== undefined ? { title: options.title } : {}),
      properties: [...options.properties] as OpenDialogOptions['properties']
    }
    const result =
      mainWindow !== null && !mainWindow.isDestroyed()
        ? await dialog.showOpenDialog(mainWindow, dialogOptions)
        : await dialog.showOpenDialog(dialogOptions)
    return { canceled: result.canceled, filePaths: result.filePaths }
  }
  const resolveConnection = async (): Promise<{ baseUrl: string; headers: Record<string, string> }> =>
    await resolveChatConnection({
      getRuntimeState: () => controller.getState(),
      getEndpoint: () => requireLifecycle().getEndpoint(),
      readSettings: () => settingsStore.getView(),
      getSecret: () => settingsStore.getSecret()
    })
  const workspaceService = createWorkspaceService({ userDataDir })
  const chatGateway = createChatGateway({ getConnection: resolveConnection })
  const modelsGateway = createModelsGateway({ getConnection: resolveConnection })
  const modelsOAuth = createModelsOAuth({ getConnection: resolveConnection })
  const eventBridge = createChatEventBridge({
    getConnection: resolveConnection,
    getEngineState: () => controller.getState(),
    onBatch: (batch) => {
      broadcast('chat:events', batch)
    },
    onConnection: (state) => {
      broadcast('chat:connection', state)
    },
    onModelsInvalidate: () => {
      broadcast('models:invalidate', {})
    },
    logger: new ChatEventLog({ logDir: join(userDataDir, 'logs') })
  })
  const attachmentService = createAttachmentService({ dialog: { showOpenDialog } })
  registerWorkspaceIpc(registry, { service: workspaceService, dialog: { showOpenDialog } })
  registerModelsIpc(registry, { gateway: modelsGateway, oauth: modelsOAuth })
  registerChatIpc(registry, {
    gateway: chatGateway,
    attachments: attachmentService,
    eventBridge,
    // 003：默认模型注入与切换目标可用性校验（settings 默认模型失效 → fallback 标记）
    models: {
      resolveDefaultModel: async () => {
        const view = await settingsStore.getView()
        const target = view.models?.defaultModel ?? null
        if (target === null) {
          return { model: null, fallback: false }
        }
        const models = await modelsGateway.listModels()
        const available = models.some(
          (model) =>
            model.enabled &&
            model.providerID === target.providerID &&
            model.id === target.id
        )
        return available
          ? { model: target, fallback: false }
          : { model: null, fallback: true }
      },
      isModelAvailable: async (model) => {
        const models = await modelsGateway.listModels()
        return models.some(
          (item) =>
            item.enabled && item.providerID === model.providerID && item.id === model.id
        )
      },
      isAgentAvailable: async (agentID) => {
        const agents = await modelsGateway.listAgents()
        return agents.some(
          (agent) => agent.id === agentID && agent.mode !== 'subagent' && !agent.hidden
        )
      }
    }
  })

  disposeEngineIpc = registerEngineIpc(registry, controller, broadcast)
  registerEngineModeIpc(registry, {
    controller,
    getCurrentEngineVersion
  })

  // 004：只读文件网关（bundled → 本地 fs；external → 引擎 fs API；IPC 层不感知模式）
  const localFileBackend = createLocalFileBackend()
  const engineFileBackend = createEngineFileBackend({ getConnection: resolveConnection })
  const readEngineMode = async (): Promise<'bundled' | 'external'> =>
    (await settingsStore.getView()).engine.mode
  const fileService = createFileService({
    resolveActiveWorkspace: async () => (await workspaceService.getState()).activeWorkspacePath,
    getBackend: async () =>
      (await readEngineMode()) === 'bundled' ? localFileBackend : engineFileBackend,
    isLocalMode: async () => (await readEngineMode()) === 'bundled'
  })
  registerFilesIpc(registry, {
    service: fileService,
    shell: {
      showItemInFolder: (target) => {
        shell.showItemInFolder(target)
      },
      openPath: async (target) => await shell.openPath(target)
    }
  })

  registerUpdateIpc(registry, {
    userDataDir: () => app.getPath('userData'),
    readSettings: () => settingsStore.getView(),
    getAppVersion: () => app.getVersion(),
    getPlatform: () => platform,
    getCurrentEngineVersion,
    getBundledVersion,
    persistEngineVersions: async (state) => {
      await settingsStore.update({
        engine: {
          activeVersion: state.activeVersion,
          previousVersion: state.previousVersion
        }
      })
    },
    getEngineState: () => controller.getState(),
    restartEngine: () => controller.restart(),
    updateLock: sharedEngineUpdateLock,
    broadcast,
    checkAppUpdate: () => appUpdate.checkForUpdates(),
    installAppUpdate: () => appUpdate.installUpdate(),
    applyAppUpdate: () => appUpdate.applyDownloadedUpdate()
  })
  registry.install()

  // 引擎状态驱动事件桥：ready 订阅 / 非 ready 停订阅 / failed 可操作错误
  const unsubscribeChatEngine = controller.subscribe((state) => {
    eventBridge.handleEngineState(state)
  })
  eventBridge.handleEngineState(controller.getState())
  disposeChatIpc = () => {
    unsubscribeChatEngine()
    void eventBridge.stop()
  }

  Menu.setApplicationMenu(
    Menu.buildFromTemplate(
      buildAppMenuTemplate({
        onAbout: () => {
          if (mainWindow !== null && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('app:navigateSettings', { tab: 'about' })
            focusMainWindow()
          }
        },
        // 005 T043：独立「设置」菜单（无快捷键）→ 打开统一设置模态（默认引擎页）
        onSettings: () => {
          if (mainWindow !== null && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('app:navigateSettings', { tab: 'engine' })
            focusMainWindow()
          }
        },
        onOpenFiles: () => {
          broadcast('app:navigateFiles', {})
          focusMainWindow()
        }
      })
    )
  )

  createMainWindow()

  // 引擎就绪与 UI 并行（SC-001）；external 模式不拉起内置引擎
  const settings = await settingsStore.getView()
  if (settings.engine.mode === 'bundled') {
    void requireLifecycle().start()
  }
  // 启动静默检查（autoCheck 且非 disabled；dev/未打包降级为静默无操作）
  void appUpdate.maybeAutoCheck()
}

const gotSingleInstanceLock = app.requestSingleInstanceLock()

if (!gotSingleInstanceLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    focusMainWindow()
  })

  void app.whenReady().then(bootstrap)

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow()
    } else {
      focusMainWindow()
    }
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit()
    }
  })

  let quitting = false
  app.on('before-quit', (event) => {
    if (quitting || lifecycle === null) {
      return
    }
    event.preventDefault()
    quitting = true
    disposeEngineIpc?.()
    disposeChatIpc?.()
    modeController?.dispose()
    void lifecycle.stop().finally(() => {
      app.quit()
    })
  })
}
