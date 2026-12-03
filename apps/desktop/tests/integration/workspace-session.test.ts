import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type {
  ChatSnapshotView,
  RError,
  SessionPageView,
  SessionView,
  WorkspaceStateView
} from '@riccon/shared'
import { createChatGateway } from '../../src/main/chat/gateway'
import { EngineLifecycle } from '../../src/main/engine/lifecycle'
import { locateEngine } from '../../src/main/engine/locate'
import { registerChatIpc } from '../../src/main/ipc/chat'
import { IpcRegistry } from '../../src/main/ipc/registry'
import { registerWorkspaceIpc } from '../../src/main/ipc/workspace'
import { createWorkspaceService } from '../../src/main/workspace/service'
import { allocateFreePort } from '../../e2e/fixtures/engine'

/**
 * T016 US1 集成（workspaces + session 命令）：
 * - workspaces:* 走真实 WorkspaceService（临时 userData；持久化/去重/校验/选中会话）
 * - session CRUD 走真实 opencode 2.4.3 引擎 + ChatGateway + IPC registry
 *   （创建/列表/搜索/重命名/归档筛选/按 id 回退刷新/删除；隔离临时 XDG/端口）
 */

const desktopRoot = path.resolve(__dirname, '../..')
const resourcesEngineDir = path.join(desktopRoot, 'resources', 'engine')
const engineBinary =
  process.platform === 'win32'
    ? path.join(resourcesEngineDir, 'win32-x64', 'opencode.exe')
    : path.join(resourcesEngineDir, `${process.platform}-x64`, 'opencode')
const hasEngineBinary = process.platform === 'win32' && existsSync(engineBinary)

function asError(value: unknown): RError {
  expect(typeof value).toBe('object')
  expect(value).not.toBeNull()
  return value as RError
}

describe('workspaces:* IPC (real WorkspaceService, no engine)', () => {
  let userDataDir: string
  let root: string

  beforeAll(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'riccon-ws-ipc-'))
    userDataDir = path.join(root, 'userdata')
    await mkdir(path.join(root, 'alpha'), { recursive: true })
    await mkdir(path.join(root, 'beta'), { recursive: true })
  })

  afterAll(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('adds/switches/persists/removes workspaces and validates directories', async () => {
    const registry = new IpcRegistry({ handle: () => undefined })
    const service = createWorkspaceService({ userDataDir })
    let selected: string[] = []
    registerWorkspaceIpc(registry, {
      service,
      dialog: {
        showOpenDialog: async (options) => {
          expect(options.properties).toContain('openDirectory')
          return { canceled: false, filePaths: selected }
        }
      }
    })

    const alpha = path.join(root, 'alpha')
    const beta = path.join(root, 'beta')

    selected = [alpha]
    const opened = (await registry.dispatch('workspaces:openDialog', undefined)) as WorkspaceStateView
    expect(opened.workspaces.map((item) => item.name)).toEqual(['alpha'])
    expect(opened.activeWorkspacePath).toBe(opened.workspaces[0]?.path)

    const added = (await registry.dispatch('workspaces:add', { path: beta })) as WorkspaceStateView
    expect(added.workspaces.map((item) => item.name)).toEqual(['beta', 'alpha'])
    expect(added.activeWorkspacePath).toBe(added.workspaces[0]?.path)

    const deduped = (await registry.dispatch('workspaces:add', { path: alpha })) as WorkspaceStateView
    expect(deduped.workspaces).toHaveLength(2)
    expect(deduped.workspaces[0]?.name).toBe('alpha')

    const alphaPath = deduped.workspaces[0]!.path
    const betaPath = deduped.workspaces[1]!.path
    await expect(
      registry.dispatch('workspaces:setActiveSession', {
        workspacePath: alphaPath,
        sessionID: 'ses_alpha'
      })
    ).resolves.toEqual({ ok: true })
    await expect(
      registry.dispatch('workspaces:setActiveSession', {
        workspacePath: betaPath,
        sessionID: null
      })
    ).resolves.toEqual({ ok: true })

    const active = (await registry.dispatch('workspaces:setActive', {
      path: betaPath
    })) as WorkspaceStateView
    expect(active.activeWorkspacePath).toBe(betaPath)
    expect(active.activeSessionByWorkspace[alphaPath]).toBe('ses_alpha')
    expect(active.activeSessionByWorkspace[betaPath]).toBeNull()

    // 持久化：新实例读取同一 userData
    const reloaded = await createWorkspaceService({ userDataDir }).getState()
    expect(reloaded.workspaces.map((item) => item.path)).toEqual([alphaPath, betaPath])
    expect(reloaded.activeSessionByWorkspace[alphaPath]).toBe('ses_alpha')

    const removed = (await registry.dispatch('workspaces:remove', {
      path: betaPath
    })) as WorkspaceStateView
    expect(removed.workspaces.map((item) => item.path)).toEqual([alphaPath])
    expect(removed.activeWorkspacePath).toBeNull()

    const missing = asError(
      await registry.dispatch('workspaces:add', { path: path.join(root, 'missing') })
    )
    expect(missing.code).toBe('WORKSPACE_INVALID')

    const unknown = asError(
      await registry.dispatch('workspaces:setActive', { path: path.join(root, 'nope') })
    )
    expect(unknown.code).toBe('WORKSPACE_NOT_FOUND')

    const workspacesFile = JSON.parse(
      await readFile(path.join(userDataDir, 'workspaces.json'), 'utf8')
    ) as Array<{ path: string }>
    expect(Array.isArray(workspacesFile)).toBe(true)
    expect(workspacesFile.map((item) => item.path)).toEqual([alphaPath])
  })
})

describe.skipIf(!hasEngineBinary)('chat session commands (real opencode)', () => {
  let stateDir: string
  let userDataDir: string
  let workspaceA: string
  let workspaceB: string
  let lifecycle: EngineLifecycle
  let registry: IpcRegistry
  const previousXdgStateHome = process.env['XDG_STATE_HOME']
  const previousEnginePort = process.env['RICCON_ENGINE_PORT']

  beforeAll(async () => {
    stateDir = await mkdtemp(path.join(tmpdir(), 'riccon-it-wsstate-'))
    userDataDir = await mkdtemp(path.join(tmpdir(), 'riccon-it-wsuser-'))
    workspaceA = await mkdtemp(path.join(tmpdir(), 'riccon-it-ws-a-'))
    workspaceB = await mkdtemp(path.join(tmpdir(), 'riccon-it-ws-b-'))
    const enginePort = await allocateFreePort()
    process.env['XDG_STATE_HOME'] = stateDir
    process.env['RICCON_ENGINE_PORT'] = String(enginePort)

    lifecycle = new EngineLifecycle({
      locate: () => locateEngine({ resourcesEngineDir }),
      monitorIntervalMs: 5000,
      monitorProbeTimeoutMs: 1000,
      startupTimeoutMs: 20000
    })
    const started = await lifecycle.start()
    if (started.status !== 'ready') {
      throw new Error(`引擎未就绪：${JSON.stringify(started.error ?? started.status)}`)
    }

    const gateway = createChatGateway({
      getConnection: async () => {
        const endpoint = lifecycle.getEndpoint()
        if (endpoint === null) {
          throw { code: 'CHAT_ENGINE_UNAVAILABLE', message: 'endpoint missing' }
        }
        const headers: Record<string, string> =
          endpoint.auth === undefined
            ? {}
            : {
                authorization: `Basic ${Buffer.from(
                  `${endpoint.auth.username}:${endpoint.auth.password}`
                ).toString('base64')}`
              }
        return { baseUrl: endpoint.url, headers }
      }
    })

    registry = new IpcRegistry({ handle: () => undefined })
    registerChatIpc(registry, {
      gateway,
      attachments: { pick: async () => [], validatePaths: async () => [] },
      eventBridge: { getState: () => ({ status: 'connected' }) }
    })
  })

  afterAll(async () => {
    await lifecycle?.stop()
    if (previousXdgStateHome === undefined) {
      delete process.env['XDG_STATE_HOME']
    } else {
      process.env['XDG_STATE_HOME'] = previousXdgStateHome
    }
    if (previousEnginePort === undefined) {
      delete process.env['RICCON_ENGINE_PORT']
    } else {
      process.env['RICCON_ENGINE_PORT'] = previousEnginePort
    }
    for (const dir of [stateDir, userDataDir, workspaceA, workspaceB]) {
      if (dir !== undefined) {
        await rm(dir, { recursive: true, force: true })
      }
    }
  })

  it(
    'creates, lists, searches, renames, archives, refreshes and deletes sessions',
    async () => {
      const created = (await registry.dispatch('chat:createSession', {
        directory: workspaceA,
        title: 'Alpha 会话'
      })) as SessionView
      expect(created.id).toBeTruthy()
      expect(created.title).toBe('Alpha 会话')
      expect(created.archived).toBe(false)
      expect(created.status).toBe('idle')
      expect(created.directory).toBeTruthy()

      const other = (await registry.dispatch('chat:createSession', {
        directory: workspaceB,
        title: 'Beta 会话'
      })) as SessionView
      expect(other.id).not.toBe(created.id)

      const pageA = (await registry.dispatch('chat:listSessions', {
        directory: workspaceA
      })) as SessionPageView
      expect(pageA.items.map((item) => item.id)).toContain(created.id)
      expect(pageA.items.map((item) => item.id)).not.toContain(other.id)

      const searched = (await registry.dispatch('chat:listSessions', {
        directory: workspaceA,
        search: 'Alpha'
      })) as SessionPageView
      expect(searched.items.map((item) => item.id)).toEqual([created.id])

      const renamed = (await registry.dispatch('chat:updateSession', {
        sessionID: created.id,
        title: 'Alpha 重命名'
      })) as SessionView
      expect(renamed.title).toBe('Alpha 重命名')

      const refreshed = (await registry.dispatch('chat:refresh', {
        directory: workspaceA,
        sessionID: created.id
      })) as ChatSnapshotView
      expect(refreshed.activeSession?.session.id).toBe(created.id)
      expect(refreshed.activeSession?.messages.items).toEqual([])

      const archived = (await registry.dispatch('chat:updateSession', {
        sessionID: created.id,
        archived: true
      })) as SessionView
      expect(archived.archived).toBe(true)

      const defaultList = (await registry.dispatch('chat:listSessions', {
        directory: workspaceA
      })) as SessionPageView
      expect(defaultList.items.map((item) => item.id)).not.toContain(created.id)

      const archivedList = (await registry.dispatch('chat:listSessions', {
        directory: workspaceA,
        archived: true
      })) as SessionPageView
      expect(archivedList.items.map((item) => item.id)).toContain(created.id)

      // 归档会话不在首屏默认列表：chat:refresh 按 id 回退获取（T016）
      const archivedRefresh = (await registry.dispatch('chat:refresh', {
        directory: workspaceA,
        sessionID: created.id
      })) as ChatSnapshotView
      expect(archivedRefresh.activeSession?.session.id).toBe(created.id)
      expect(archivedRefresh.activeSession?.session.archived).toBe(true)

      await expect(
        registry.dispatch('chat:deleteSession', { sessionID: created.id })
      ).resolves.toEqual({ ok: true })

      const afterDelete = (await registry.dispatch('chat:listSessions', {
        directory: workspaceA,
        archived: true
      })) as SessionPageView
      expect(afterDelete.items.map((item) => item.id)).not.toContain(created.id)

      const refreshDeleted = (await registry.dispatch('chat:refresh', {
        directory: workspaceA,
        sessionID: created.id
      })) as ChatSnapshotView
      expect(refreshDeleted.activeSession).toBeNull()
    },
    45_000
  )
})

/**
 * 005 T030 scratch 边界（真实 WorkspaceService + registry；无引擎）：
 * - 缺失 scratch-workspaces.json / 旧 ui-state 回退（active 未知 → null）
 * - createScratch 建目录+索引+激活；getState 含 scratch
 * - remove 仅删索引，不删除目录/文件；getState 丢弃越界条目
 */
describe('workspaces:createScratch boundary (real WorkspaceService, no engine)', () => {
  let root: string
  let userDataDir: string
  let registry: IpcRegistry
  let workspaceService: ReturnType<typeof createWorkspaceService>

  beforeAll(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'riccon-scratch-ipc-'))
    userDataDir = path.join(root, 'userdata')
    registry = new IpcRegistry({ handle: () => undefined })
    workspaceService = createWorkspaceService({ userDataDir })
    registerWorkspaceIpc(registry, {
      service: workspaceService,
      dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) }
    })
  })

  afterAll(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('falls back to an empty scratch list and null active on legacy/missing state files', async () => {
    const initial = (await registry.dispatch('workspaces:getState', undefined)) as WorkspaceStateView
    expect(initial.scratchWorkspaces).toEqual([])
    expect(initial.activeWorkspacePath).toBeNull()

    // 旧 ui-state（active 指向未知 scratch 路径）+ 缺 scratch 索引 → 回退 null，不抛错
    await mkdir(userDataDir, { recursive: true })
    await writeFile(
      path.join(userDataDir, 'ui-state.json'),
      JSON.stringify({
        schemaVersion: 1,
        activeWorkspacePath: path.join(userDataDir, 'scratch', '2026-12-02', 'gone'),
        activeSessionByWorkspace: {}
      })
    )
    const legacy = (await registry.dispatch('workspaces:getState', undefined)) as WorkspaceStateView
    expect(legacy.scratchWorkspaces).toEqual([])
    expect(legacy.activeWorkspacePath).toBeNull()
  })

  it('creates a scratch workspace via IPC (directory + index + active + getState)', async () => {
    const created = (await registry.dispatch('workspaces:createScratch', undefined)) as {
      state: WorkspaceStateView
      workspace: { path: string; scratchId: string }
    }
    expect(created.workspace.scratchId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    )
    expect(created.workspace.path.startsWith(path.join(userDataDir, 'scratch'))).toBe(true)
    expect(existsSync(created.workspace.path)).toBe(true)
    expect(created.state.activeWorkspacePath).toBe(created.workspace.path)

    const index = JSON.parse(
      await readFile(path.join(userDataDir, 'scratch-workspaces.json'), 'utf8')
    ) as { schemaVersion: number; entries: Array<{ path: string }> }
    expect(index.schemaVersion).toBe(1)
    expect(index.entries.map((entry) => entry.path)).toContain(created.workspace.path)

    const state = (await registry.dispatch('workspaces:getState', undefined)) as WorkspaceStateView
    expect(state.scratchWorkspaces.map((entry) => entry.path)).toContain(created.workspace.path)
  })

  it('removes only the scratch index (directory and files are retained)', async () => {
    const created = (await registry.dispatch('workspaces:createScratch', undefined)) as {
      workspace: { path: string }
    }
    const marker = path.join(created.workspace.path, 'keep.txt')
    await writeFile(marker, 'keep', 'utf8')

    const removed = (await registry.dispatch('workspaces:remove', {
      path: created.workspace.path
    })) as WorkspaceStateView
    expect(removed.scratchWorkspaces.map((entry) => entry.path)).not.toContain(
      created.workspace.path
    )
    expect(removed.activeWorkspacePath).toBeNull()
    // 不删除目录/文件
    expect(existsSync(created.workspace.path)).toBe(true)
    expect(await readFile(marker, 'utf8')).toBe('keep')
  })

  it('drops out-of-root/invalid scratch entries on getState', async () => {
    await writeFile(
      path.join(userDataDir, 'scratch-workspaces.json'),
      JSON.stringify({
        schemaVersion: 1,
        entries: [
          {
            path: path.join(root, 'outside', '3f0c1e4a-0000-4000-8000-000000000009'),
            scratchId: '3f0c1e4a-0000-4000-8000-000000000009',
            createdAt: '2026-12-02T00:00:00.000Z',
            lastOpenedAt: '2026-12-02T00:00:00.000Z'
          },
          'not-an-object'
        ]
      })
    )
    const state = (await registry.dispatch('workspaces:getState', undefined)) as WorkspaceStateView
    expect(state.scratchWorkspaces).toEqual([])
  })
})
