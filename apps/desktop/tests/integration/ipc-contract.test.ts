import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type {
  CredentialActivateInput,
  CredentialCreateInput,
  CredentialRemoveInput,
  IntegrationConnectKeyInput,
  ProviderGetInput
} from '@opencode/client'
import {
  IPC_EVENT_CHANNELS,
  IPC_INVOKE_CHANNELS,
  isRError,
  type AppSettingsPatch,
  type RError
} from '@riccon/shared'
import { IpcRegistry, type IpcTransport } from '../../src/main/ipc/registry'
import { registerChatIpc } from '../../src/main/ipc/chat'
import { registerFilesIpc } from '../../src/main/ipc/files'
import { registerModelsIpc } from '../../src/main/ipc/models'
import { registerWorkspaceIpc } from '../../src/main/ipc/workspace'
import type { FileService } from '../../src/main/files/service'
import { createModelsGateway, type ModelsGatewayClient } from '../../src/main/models/gateway'
import { createModelsOAuth } from '../../src/main/models/oauth'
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
    // 005：临时工作空间创建（无请求）
    await bridge.workspaces.createScratch()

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

    // 003：模型目录、凭证、OAuth 与会话切换
    await bridge.models.listProviders()
    await bridge.models.listModels()
    await bridge.models.listAgents()
    await bridge.models.createCredential({
      providerID: 'p',
      type: 'key',
      key: 'sk-test-riccon-0123456789'
    })
    await bridge.models.activateCredential({ credentialID: 'cred_1' })
    await bridge.models.removeCredential({ credentialID: 'cred_1' })
    await bridge.models.oauthConnect({ providerID: 'p', methodID: 'm_1' })
    await bridge.models.oauthStatus({ attemptID: 'att_1' })
    await bridge.models.oauthComplete({ attemptID: 'att_1', code: 'code' })
    await bridge.models.oauthCancel({ attemptID: 'att_1' })
    await bridge.chat.switchModel({ sessionID: 'ses_1', model: { providerID: 'p', id: 'm1' } })
    await bridge.chat.switchAgent({ sessionID: 'ses_1', agent: 'build' })

    // 004：工作区文件
    await bridge.files.list({ directory: 'D:/ws/a' })
    await bridge.files.read({ directory: 'D:/ws/a', path: 'src/main.ts' })
    await bridge.files.find({ directory: 'D:/ws/a', query: 'main' })
    await bridge.files.reveal({ directory: 'D:/ws/a', path: 'src/main.ts' })
    await bridge.files.open({ directory: 'D:/ws/a', path: 'src/main.ts' })

    bridge.onEngineStateChanged(() => undefined)
    bridge.onUpdateProgress(() => undefined)
    bridge.onAppError(() => undefined)
    bridge.onNavigateSettings(() => undefined)
    bridge.onChatEvents(() => undefined)
    bridge.onChatConnection(() => undefined)
    bridge.onModelsInvalidate(() => undefined)
    bridge.onNavigateFiles(() => undefined)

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
      // 005：WorkspaceStateView 含 scratch 列表（本 fake 不产生 scratch）
      scratchWorkspaces: [],
      activeWorkspacePath: null,
      activeSessionByWorkspace: {}
    }
    const workspaceService = {
      getState: async () => emptyState,
      addWorkspace: async () => emptyState,
      removeWorkspace: async () => emptyState,
      setActiveWorkspace: async () => emptyState,
      setActiveSession: async () => ({ ok: true }),
      // 005：createScratch 路由冒烟（真实 mkdir/索引由 workspace-session 集成覆盖）
      createScratchWorkspace: async () => ({
        state: emptyState,
        workspace: {
          path: 'D:/userdata/scratch/2026-12-02/3f0c1e4a-0000-4000-8000-000000000001',
          scratchId: '3f0c1e4a-0000-4000-8000-000000000001',
          createdAt: '2026-12-02T00:00:00.000Z',
          lastOpenedAt: '2026-12-02T00:00:00.000Z'
        }
      })
    }
    const gateway = {
      listSessions: async () => ({ items: [], cursor: null }),
      createSession: async () => {
        throw new Error('not used')
      },
      switchModel: async () => {
        throw new Error('not used')
      },
      switchAgent: async () => {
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
      (channel) =>
        channel.startsWith('chat:') ||
        (channel.startsWith('workspaces:') && channel !== 'workspaces:list')
    )
    // install 挂载全白名单；注册面仅覆盖本装配的 002/005 workspace 通道
    expect([...mounted].sort()).toEqual([...IPC_INVOKE_CHANNELS].sort())
    const registered = new Set(registry.registeredChannels())
    for (const channel of expected) {
      expect(registered.has(channel)).toBe(true)
    }

    // 005：createScratch 经 registry 路由到 workspace service
    const scratch = (await registry.dispatch('workspaces:createScratch', undefined)) as {
      state: { activeWorkspacePath: string | null }
      workspace: { scratchId: string }
    }
    expect(scratch.workspace.scratchId).toBe('3f0c1e4a-0000-4000-8000-000000000001')
    expect(scratch.state.activeWorkspacePath).toBeNull()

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

describe('004 files IPC registration (T007 assembly smoke)', () => {
  it('registers every files:* channel and routes through the registry', async () => {
    const mounted: string[] = []
    const registry = new IpcRegistry({ handle: (channel) => mounted.push(channel) })
    const serviceCalls: string[] = []
    const service: FileService = {
      list: async (input) => {
        serviceCalls.push('list')
        return { directory: input.path ?? '', entries: [] }
      },
      read: async (input) => {
        serviceCalls.push('read')
        return {
          path: input.path,
          name: 'note.txt',
          kind: 'text',
          size: 5,
          modifiedAt: 1,
          text: 'hello',
          truncated: false,
          encoding: 'utf-8'
        }
      },
      find: async (input) => {
        serviceCalls.push('find')
        return { query: input.query, entries: [], truncated: false }
      },
      resolveLocalTarget: async () => 'D:/ws/a/note.txt'
    }
    const shown: string[] = []
    const opened: string[] = []
    registerFilesIpc(registry, {
      service,
      shell: {
        showItemInFolder: (path) => {
          shown.push(path)
        },
        openPath: async (path) => {
          opened.push(path)
          return ''
        }
      },
      // T025：files:open 仅普通文件（fake 目标按文件放行）
      statPath: async () => ({ isFile: () => true, isDirectory: () => false })
    })
    registry.install()

    expect([...mounted].sort()).toEqual([...IPC_INVOKE_CHANNELS].sort())
    const registered = new Set(registry.registeredChannels())
    for (const channel of IPC_INVOKE_CHANNELS.filter((item) => item.startsWith('files:'))) {
      expect(registered.has(channel)).toBe(true)
    }

    await registry.dispatch('files:list', { directory: 'D:/ws/a' })
    await registry.dispatch('files:read', { directory: 'D:/ws/a', path: 'note.txt' })
    await registry.dispatch('files:find', { directory: 'D:/ws/a', query: 'note' })
    expect(
      await registry.dispatch('files:reveal', { directory: 'D:/ws/a', path: 'note.txt' })
    ).toEqual({ ok: true })
    expect(
      await registry.dispatch('files:open', { directory: 'D:/ws/a', path: 'note.txt' })
    ).toEqual({ ok: true })

    expect(serviceCalls).toEqual(['list', 'read', 'find'])
    expect(shown).toEqual(['D:/ws/a/note.txt'])
    expect(opened).toEqual(['D:/ws/a/note.txt'])
  })
})

describe('003 models IPC registration & desensitization (T010)', () => {
  it('registers every models:* channel and never leaks credential values in responses', async () => {
    const mounted: string[] = []
    const registry = new IpcRegistry({ handle: (channel) => mounted.push(channel) })

    interface FakeCredential {
      id: string
      integrationID: string
      label: string
      active: boolean
      value:
        | { type: 'key'; key: string }
        | { type: 'oauth'; methodID: string; refresh: string; access: string; expires: number }
    }
    const credentials: FakeCredential[] = [
      {
        id: 'cred_seed',
        integrationID: 'int_1',
        label: 'Seed',
        active: true,
        value: { type: 'key', key: 'sk-test-riccon-seed-secret' }
      }
    ]
    let attemptCounter = 0
    const attemptState: { status: 'pending' | 'complete' } = { status: 'pending' }

    const fake = {
      provider: {
        list: async () =>
          ({
            location: {},
            data: [
              { id: 'riccon-mock', name: 'Riccon Mock', activation: 'auto', package: 'test' },
              {
                id: 'auth',
                name: 'Auth',
                activation: 'auto',
                integrationID: 'int_1',
                package: 'test'
              }
            ]
          }) as never,
        get: async ({ providerID }: ProviderGetInput) => {
          if (providerID !== 'auth') {
            throw Object.assign(new Error(`Provider not found: ${providerID}`), { status: 404 })
          }
          return {
            location: {},
            data: {
              id: 'auth',
              name: 'Auth',
              activation: 'auto',
              integrationID: 'int_1',
              package: 'test'
            }
          } as never
        }
      },
      model: {
        list: async () =>
          ({
            location: {},
            data: [
              {
                id: 'riccon-mock/echo',
                modelID: 'echo',
                providerID: 'riccon-mock',
                name: 'Echo',
                capabilities: { tools: true, input: ['text'], output: ['text'] },
                variants: [],
                time: { released: 0 },
                cost: [{ input: 0, output: 0, cache: { read: 0, write: 0 } }],
                status: 'active',
                enabled: true,
                limit: { context: 1000, output: 100 }
              }
            ]
          }) as never
      },
      agent: {
        list: async () =>
          ({
            location: {},
            data: [{ id: 'build', name: 'Build', mode: 'primary', hidden: false }]
          }) as never
      },
      credential: {
        list: async () => credentials as never,
        create: async (input: CredentialCreateInput) => {
          const entry: FakeCredential = {
            id: `cred_${credentials.length + 1}`,
            integrationID: input.integrationID,
            label: input.label ?? 'created',
            active: false,
            value: input.value as FakeCredential['value']
          }
          credentials.push(entry)
          return entry as never
        },
        activate: async ({ credentialID }: CredentialActivateInput) => {
          const entry = credentials.find((item) => item.id === credentialID)
          if (entry === undefined) {
            throw Object.assign(new Error('not found'), { status: 404 })
          }
          entry.active = true
        },
        remove: async ({ credentialID }: CredentialRemoveInput) => {
          const index = credentials.findIndex((item) => item.id === credentialID)
          if (index < 0) {
            throw Object.assign(new Error('not found'), { status: 404 })
          }
          credentials.splice(index, 1)
        }
      },
      integration: {
        list: async () =>
          ({
            location: {},
            data: [
              {
                id: 'int_1',
                name: 'Auth',
                methods: [
                  { type: 'key', label: 'API Key' },
                  { type: 'oauth', id: 'm_oauth', label: 'OAuth' }
                ],
                connections: []
              }
            ]
          }) as never,
        connect: {
          key: async (input: IntegrationConnectKeyInput) => {
            credentials.push({
              id: `cred_${credentials.length + 1}`,
              integrationID: input.integrationID,
              label: input.label ?? 'key',
              active: false,
              value: { type: 'key', key: input.key }
            })
          },
          external: async () => {
            throw new Error('connect.external not used')
          }
        },
        oauth: {
          connect: async () => {
            attemptCounter += 1
            return {
              location: {},
              data: {
                attemptID: `att_${attemptCounter}`,
                url: 'https://auth.example.com/device',
                instructions: 'login',
                mode: 'auto',
                time: { created: 0, expires: Date.now() + 60_000 }
              }
            } as never
          },
          status: async () =>
            ({
              location: {},
              data: { status: attemptState.status, time: { created: 0, expires: 0 } }
            }) as never,
          complete: async () => {
            attemptState.status = 'complete'
            credentials.push({
              id: `cred_oauth_${attemptCounter}`,
              integrationID: 'int_1',
              label: 'OAuth',
              active: false,
              value: {
                type: 'oauth',
                methodID: 'm_oauth',
                refresh: 'refresh-secret-value',
                access: 'access-secret-value',
                expires: 1
              }
            })
          },
          cancel: async () => undefined
        }
      }
    } as unknown as ModelsGatewayClient

    const connection = { baseUrl: 'http://127.0.0.1:4096', headers: {} }
    const gateway = createModelsGateway({
      getConnection: async () => connection,
      createClient: async () => fake
    })
    const oauth = createModelsOAuth({
      getConnection: async () => connection,
      createClient: async () => fake
    })
    registerModelsIpc(registry, { gateway, oauth })
    registry.install()

    expect([...mounted].sort()).toEqual([...IPC_INVOKE_CHANNELS].sort())
    const registered = new Set(registry.registeredChannels())
    for (const channel of IPC_INVOKE_CHANNELS.filter((item) => item.startsWith('models:'))) {
      expect(registered.has(channel)).toBe(true)
    }

    const providers = await registry.dispatch('models:listProviders', undefined)
    const models = await registry.dispatch('models:listModels', undefined)
    const agents = await registry.dispatch('models:listAgents', undefined)
    const created = (await registry.dispatch('models:createCredential', {
      providerID: 'auth',
      type: 'key',
      key: 'sk-test-riccon-input-key',
      label: 'Integration Test'
    })) as { id: string }
    const activated = await registry.dispatch('models:activateCredential', {
      credentialID: created.id
    })
    const removed = await registry.dispatch('models:removeCredential', {
      credentialID: created.id
    })
    const attempt = (await registry.dispatch('models:oauthConnect', {
      providerID: 'auth',
      methodID: 'm_oauth'
    })) as { attemptID: string }
    const pending = await registry.dispatch('models:oauthStatus', {
      attemptID: attempt.attemptID
    })
    const completed = await registry.dispatch('models:oauthComplete', {
      attemptID: attempt.attemptID
    })
    const attempt2 = (await registry.dispatch('models:oauthConnect', {
      providerID: 'auth',
      methodID: 'm_oauth'
    })) as { attemptID: string }
    const cancelled = await registry.dispatch('models:oauthCancel', {
      attemptID: attempt2.attemptID
    })

    expect(pending).toEqual({ status: 'pending' })
    expect(completed).toEqual({ status: 'complete' })
    expect(cancelled).toEqual({ ok: true })

    const serialized = JSON.stringify([
      providers,
      models,
      agents,
      created,
      activated,
      removed,
      attempt,
      pending,
      completed,
      cancelled
    ])
    // 脱敏硬约束：全部 models:* 响应不含测试密钥串、凭证 value 与 token 字段
    expect(serialized).not.toContain('sk-test-')
    expect(serialized).not.toContain('refresh-secret')
    expect(serialized).not.toContain('access-secret')
    expect(serialized).not.toContain('"value"')
  })
})
