import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  IPC_EVENT_CHANNELS,
  IPC_INVOKE_CHANNELS,
  isRError,
  type AppSettingsPatch,
  type RError
} from '@riccon/shared'
import { IpcRegistry, type IpcTransport } from '../../src/main/ipc/registry'
import { registerChatIpc } from '../../src/main/ipc/chat'
import { registerWorkspaceIpc } from '../../src/main/ipc/workspace'
import { SettingsStore } from '../../src/main/settings/store'
import type { SecureStorage } from '../../src/main/settings/secure'
import { createRicconBridge, type IpcInvoke, type IpcSubscribe } from '../../src/preload/bridge'

/**
 * L2 集成：IPC 契约（T010）。
 * 纯 Node 环境运行（不启动 Electron）：registry 注入 recording transport，
 * preload 桥注入 fake invoke/subscribe，settings 使用真实文件系统 + fake safeStorage。
 */

let userDataDir: string

function availableStorage(): SecureStorage {
  return {
    isAvailable: () => true,
    encrypt: (plainText) => Buffer.from(`enc:${plainText}`, 'utf8').toString('base64'),
    decrypt: (cipherText) => {
      const text = Buffer.from(cipherText, 'base64').toString('utf8')
      if (!text.startsWith('enc:')) {
        throw new Error('bad ciphertext')
      }
      return text.slice('enc:'.length)
    }
  }
}

function asRError(value: unknown): RError {
  expect(isRError(value)).toBe(true)
  return value as RError
}

beforeAll(async () => {
  userDataDir = await mkdtemp(join(tmpdir(), 'riccon-ipc-contract-'))
})

afterAll(async () => {
  await rm(userDataDir, { recursive: true, force: true })
})

describe('IPC contract integration', () => {
  it('registry mounts exactly the shared invoke channel list (single source)', () => {
    const mounted: string[] = []
    const transport: IpcTransport = {
      handle: (channel) => {
        mounted.push(channel)
      }
    }
    new IpcRegistry(transport).install()
    expect(mounted).toEqual([...IPC_INVOKE_CHANNELS])
    expect(new Set(mounted).size).toBe(mounted.length)
  })

  it('rejects unknown channels and normalizes handler failures as RError', async () => {
    const registry = new IpcRegistry({ handle: () => undefined })
    const unknown = asRError(await registry.dispatch('evil:channel', { x: 1 }))
    expect(unknown.code).toBe('INTERNAL')
    expect(unknown.message).toContain('未知')

    registry.register('app:getInfo', () => {
      throw new Error('renderer crash')
    })
    const normalized = asRError(await registry.dispatch('app:getInfo', undefined))
    expect(normalized.code).toBe('INTERNAL')
    expect(normalized.detail).toBe('renderer crash')
  })

  it('bridges every method to a contract channel and never exposes extra channels', async () => {
    const invoked: string[] = []
    const invoke: IpcInvoke = async (channel) => {
      invoked.push(channel)
      return undefined
    }
    const unsubscribeSpy: string[] = []
    const subscribe: IpcSubscribe = (channel) => {
      return () => {
        unsubscribeSpy.push(channel)
      }
    }
    const bridge = createRicconBridge(invoke, subscribe)

    await bridge.settings.get()
    await bridge.settings.update({ privacy: { telemetryOptIn: true } })
    await bridge.privacy.setConsent({ crashReporting: true })
    await bridge.engine.getState()
    await bridge.engine.restart()
    await bridge.engine.setMode({ mode: 'bundled' })
    await bridge.engine.testConnection({ url: 'http://127.0.0.1:4096', authType: 'bearer', secret: 's' })
    await bridge.engine.checkCompat({})
    await bridge.update.check({ target: 'app' })
    await bridge.update.install({ target: 'app', version: '1.0.0' })
    await bridge.update.rollback()
    await bridge.update.apply()
    await bridge.app.getInfo()
    await bridge.app.openLogs()
    await bridge.workspaces.list()

    // 002：工作空间
    await bridge.workspaces.getState()
    await bridge.workspaces.openDialog()
    await bridge.workspaces.add({ path: 'D:/ws/a' })
    await bridge.workspaces.remove({ path: 'D:/ws/b' })
    await bridge.workspaces.setActive({ path: 'D:/ws/a' })
    await bridge.workspaces.setActiveSession({ workspacePath: 'D:/ws/a', sessionID: null })

    // 002：会话与消息
    await bridge.chat.listSessions({ directory: 'D:/ws/a' })
    await bridge.chat.createSession({ directory: 'D:/ws/a' })
    await bridge.chat.updateSession({ sessionID: 'ses_1', archived: true })
    await bridge.chat.deleteSession({ sessionID: 'ses_1' })
    await bridge.chat.listMessages({ sessionID: 'ses_1' })
    await bridge.chat.sendPrompt({ sessionID: 'ses_1', text: 'hello' })
    await bridge.chat.interrupt({ sessionID: 'ses_1' })
    await bridge.chat.refresh({ directory: 'D:/ws/a' })

    // 002：权限
    await bridge.chat.listPendingPermissions({ directory: 'D:/ws/a' })
    await bridge.chat.replyPermission({
      sessionID: 'ses_1',
      requestID: 'per_1',
      decision: 'reject'
    })
    await bridge.chat.listSavedPermissions({ directory: 'D:/ws/a' })
    await bridge.chat.removeSavedPermission({ id: 'sav_1' })

    // 002：附件与连接
    await bridge.chat.pickAttachments({ workspacePath: 'D:/ws/a' })
    await bridge.chat.getConnection()

    bridge.onEngineStateChanged(() => undefined)
    bridge.onUpdateProgress(() => undefined)
    bridge.onAppError(() => undefined)
    bridge.onNavigateSettings(() => undefined)
    bridge.onChatEvents(() => undefined)
    bridge.onChatConnection(() => undefined)

    expect([...invoked].sort()).toEqual([...IPC_INVOKE_CHANNELS].sort())
    const eventChannels = new Set(IPC_EVENT_CHANNELS as readonly string[])
    for (const channel of invoked) {
      expect(eventChannels.has(channel)).toBe(false)
    }
  })

  it('does not leak secretRef or plaintext secrets through store view / preload bridge', async () => {
    const store = new SettingsStore({ userDataDir, secureStorage: availableStorage() })
    const invoke: IpcInvoke = async (channel, payload) => {
      if (channel === 'settings:get') {
        return store.getView()
      }
      if (channel === 'settings:update') {
        return store.update(payload as AppSettingsPatch)
      }
      throw new Error(`unexpected channel in test: ${channel}`)
    }
    const bridge = createRicconBridge(invoke, () => () => undefined)

    await bridge.settings.update({ externalServer: { secret: 'sk-integration-secret' } })
    const view = await bridge.settings.get()

    const serialized = JSON.stringify(view)
    expect(serialized).not.toContain('secretRef')
    expect(serialized).not.toContain('sk-integration-secret')
    expect(serialized).toContain('"hasSecret":true')

    const raw = await readFile(join(userDataDir, 'settings.json'), 'utf8')
    expect(raw).not.toContain('sk-integration-secret')
    expect(raw).toContain('secretRef')
  })
})

describe('002 chat/workspace IPC registration (T012 assembly smoke)', () => {
  it('mounts every 002 channel and composes chat:refresh through the registry', async () => {
    const mounted: string[] = []
    const registry = new IpcRegistry({ handle: (channel) => mounted.push(channel) })
    const emptyState = {
      workspaces: [],
      activeWorkspacePath: null,
      activeSessionByWorkspace: {}
    }
    const workspaceService = {
      getState: async () => emptyState,
      addWorkspace: async () => emptyState,
      removeWorkspace: async () => emptyState,
      setActiveWorkspace: async () => emptyState,
      setActiveSession: async () => ({ ok: true })
    }
    const gateway = {
      listSessions: async () => ({ items: [], cursor: null }),
      createSession: async () => {
        throw new Error('not used')
      },
      getSession: async () => {
        throw { code: 'CHAT_SESSION_NOT_FOUND', message: 'not used' }
      },
      updateSession: async () => {
        throw new Error('not used')
      },
      deleteSession: async () => ({ ok: true }),
      listMessages: async () => ({ items: [], cursor: null, hasMore: false }),
      sendPrompt: async () => ({ accepted: true }),
      interrupt: async () => ({ ok: true }),
      listPendingPermissions: async () => [],
      replyPermission: async () => ({ ok: true }),
      listSavedPermissions: async () => [],
      removeSavedPermission: async () => ({ ok: true }),
      listProjects: async () => []
    }
    registerWorkspaceIpc(registry, {
      service: workspaceService,
      dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) }
    })
    registerChatIpc(registry, {
      gateway,
      attachments: { pick: async () => [], validatePaths: async () => [] },
      eventBridge: { getState: () => ({ status: 'disconnected' as const }) }
    })
    registry.install()

    const expected = IPC_INVOKE_CHANNELS.filter(
      (channel) => channel.startsWith('chat:') || (channel.startsWith('workspaces:') && channel !== 'workspaces:list')
    )
    // install 挂载全白名单；注册面仅覆盖本装配的 002 通道
    expect([...mounted].sort()).toEqual([...IPC_INVOKE_CHANNELS].sort())
    const registered = new Set(registry.registeredChannels())
    for (const channel of expected) {
      expect(registered.has(channel)).toBe(true)
    }

    await expect(registry.dispatch('chat:getConnection', undefined)).resolves.toEqual({
      status: 'disconnected'
    })
    const snapshot = (await registry.dispatch('chat:refresh', {
      directory: 'D:/ws/a'
    })) as { workspacePath: string; activeSession: unknown; connection: { status: string } }
    expect(snapshot.workspacePath).toBe('D:/ws/a')
    expect(snapshot.activeSession).toBeNull()
    expect(snapshot.connection.status).toBe('disconnected')
  })
})
