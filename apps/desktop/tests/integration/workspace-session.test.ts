import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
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
