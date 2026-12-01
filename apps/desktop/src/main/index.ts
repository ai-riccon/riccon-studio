import { join } from 'node:path'
import { app, BrowserWindow, ipcMain, session, shell } from 'electron'
import type { AppInfo, IpcEventChannel } from '@riccon/shared'
import { EngineLifecycle } from './engine/lifecycle'
import { locateEngine, resolveResourcesEngineDir } from './engine/locate'
import { registerEngineIpc } from './ipc/engine'
import { IpcRegistry, type IpcTransport } from './ipc/registry'

/**
 * 主进程入口（T011）：
 * - 用户级单实例锁（research R5）；second-instance 聚焦已有窗口
 * - 窗口创建 + 安全基线（contextIsolation/sandbox/nodeIntegration 关闭；生产 CSP）
 * - 引擎编排：定位内置二进制 → 生命周期（ensure/探活/重启）→ IPC 注册与事件广播
 * - app:getInfo 基础（版本/平台/引擎就绪信息）
 */

const isDev = !app.isPackaged

let mainWindow: BrowserWindow | null = null
let lifecycle: EngineLifecycle | null = null
let disposeEngineIpc: (() => void) | null = null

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
    autoHideMenuBar: true,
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

function broadcast(channel: IpcEventChannel, payload: unknown): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) {
      window.webContents.send(channel, payload)
    }
  }
}

function createIpcRegistry(): IpcRegistry {
  const transport: IpcTransport = {
    handle: (channel, listener) => {
      ipcMain.handle(channel, (event, payload) => listener(event, payload))
    }
  }
  const registry = new IpcRegistry(transport)
  registry.register('app:getInfo', (): AppInfo => {
    const state = requireLifecycle().getState()
    const info: AppInfo = {
      appVersion: app.getVersion(),
      platform: process.platform,
      arch: process.arch
    }
    if (state.status === 'ready' && state.version !== undefined && state.url !== undefined) {
      info.engine = { version: state.version, url: state.url }
    }
    return info
  })
  return registry
}

async function bootstrap(): Promise<void> {
  if (!isDev) {
    applyProductionCsp()
  }

  const resourcesEngineDir = resolveResourcesEngineDir({
    isPackaged: app.isPackaged,
    resourcesPath: process.resourcesPath,
    appPath: app.getAppPath()
  })

  lifecycle = new EngineLifecycle({
    locate: () => locateEngine({ resourcesEngineDir })
  })

  const registry = createIpcRegistry()
  disposeEngineIpc = registerEngineIpc(registry, requireLifecycle(), broadcast)
  registry.install()

  createMainWindow()

  // 引擎就绪与 UI 并行（SC-001：不阻塞首屏）；状态经事件推送
  void lifecycle.start()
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
    void lifecycle.stop().finally(() => {
      app.quit()
    })
  })
}
