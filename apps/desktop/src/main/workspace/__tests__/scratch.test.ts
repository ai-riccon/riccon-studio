import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MAX_SCRATCH_WORKSPACES } from '@riccon/shared'
import { createWorkspaceService, type WorkspaceService } from '../service'

/**
 * 005 T006 临时工作空间服务（data-model §2.1/§2.2/§2.3/§5；contracts/ipc-contract.md §2/§3/§4）：
 * scratch-workspaces.json 原子写/归一化（UUID/路径越界/重复/损坏丢弃）、≤20 淘汰、
 * createScratchWorkspace（mkdir+索引+激活）、remove/setActive/setActiveSession 双识别、
 * remove 不删目录、错误 WORKSPACE_SCRATCH_FAILED。
 */

let root: string
let userDataDir: string
let tick = 0

const UUID_A = '3f0c1e4a-0000-4000-8000-000000000001'
const UUID_B = '3f0c1e4a-0000-4000-8000-000000000002'
const UUID_C = '3f0c1e4a-0000-4000-8000-000000000003'
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function clock(): Date {
  tick += 1
  return new Date(Date.UTC(2026, 11, 2, 0, 0, tick))
}

function clockDate(value: number): string {
  return new Date(Date.UTC(2026, 11, 2, 0, 0, value)).toISOString()
}

function scratchDir(id: string, date = '2026-12-02'): string {
  return path.join(userDataDir, 'scratch', date, id)
}

function scratchRef(
  id: string,
  overrides: Partial<{ path: string; scratchId: string; createdAt: string; lastOpenedAt: string }> = {}
) {
  return {
    path: scratchDir(id),
    scratchId: id,
    createdAt: clockDate(1),
    lastOpenedAt: clockDate(1),
    ...overrides
  }
}

async function writeScratchFile(value: unknown): Promise<void> {
  await mkdir(userDataDir, { recursive: true })
  await writeFile(
    path.join(userDataDir, 'scratch-workspaces.json'),
    typeof value === 'string' ? value : JSON.stringify(value)
  )
}

async function readScratchFile(): Promise<{
  schemaVersion: number
  entries: Array<{ path: string; scratchId: string; createdAt: string; lastOpenedAt: string }>
}> {
  return JSON.parse(
    await readFile(path.join(userDataDir, 'scratch-workspaces.json'), 'utf8')
  ) as {
    schemaVersion: number
    entries: Array<{ path: string; scratchId: string; createdAt: string; lastOpenedAt: string }>
  }
}

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'riccon-scratch-test-'))
  userDataDir = path.join(root, 'userdata')
  tick = 0
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

function makeService(): WorkspaceService {
  return createWorkspaceService({ userDataDir, now: clock })
}

describe('scratch workspace — create', () => {
  it('creates <userData>/scratch/<date>/<uuid>, indexes it and activates it', async () => {
    const service = makeService()
    const result = await service.createScratchWorkspace()

    const { workspace, state } = result
    expect(workspace.scratchId).toMatch(UUID_PATTERN)
    expect(workspace.path).toBe(scratchDir(workspace.scratchId))
    expect(workspace.createdAt).toBe(clockDate(1))
    expect(workspace.lastOpenedAt).toBe(clockDate(1))
    expect((await stat(workspace.path)).isDirectory()).toBe(true)

    // 索引文件 schema（data-model §2.2）
    const file = await readScratchFile()
    expect(file.schemaVersion).toBe(1)
    expect(file.entries).toEqual([workspace])

    // 激活与 state（data-model §2.3/§5.1）
    expect(state.activeWorkspacePath).toBe(workspace.path)
    expect(state.workspaces).toEqual([])
    expect(state.scratchWorkspaces).toEqual([workspace])

    const reloaded = await makeService().getState()
    expect(reloaded.activeWorkspacePath).toBe(workspace.path)
    expect(reloaded.scratchWorkspaces[0]).toEqual(workspace)
  })

  it('keeps at most MAX_SCRATCH_WORKSPACES entries, evicting the oldest index only', async () => {
    const service = makeService()
    const created = []
    for (let index = 0; index < MAX_SCRATCH_WORKSPACES + 1; index += 1) {
      created.push((await service.createScratchWorkspace()).workspace)
    }

    const state = await service.getState()
    expect(state.scratchWorkspaces).toHaveLength(MAX_SCRATCH_WORKSPACES)
    const keptPaths = state.scratchWorkspaces.map((entry) => entry.path)
    // 最旧索引被淘汰，最新仍在
    expect(keptPaths).not.toContain(created[0]?.path)
    expect(keptPaths).toContain(created.at(-1)?.path)
    // 仅索引淘汰，不删除目录内容
    expect((await stat(created[0]?.path ?? '')).isDirectory()).toBe(true)

    const file = await readScratchFile()
    expect(file.entries).toHaveLength(MAX_SCRATCH_WORKSPACES)
  })

  it('maps mkdir failures to WORKSPACE_SCRATCH_FAILED without writing the index', async () => {
    await mkdir(userDataDir, { recursive: true })
    // scratch 根被同名文件占用 → mkdir 失败
    await writeFile(path.join(userDataDir, 'scratch'), 'not-a-directory')

    await expect(makeService().createScratchWorkspace()).rejects.toMatchObject({
      code: 'WORKSPACE_SCRATCH_FAILED'
    })
    await expect(stat(path.join(userDataDir, 'scratch-workspaces.json'))).rejects.toThrow()
  })
})

describe('scratch workspace — normalization', () => {
  it('discards out-of-root, non-UUID, mismatched and duplicate entries', async () => {
    const valid = scratchRef(UUID_A)
    await writeScratchFile({
      schemaVersion: 1,
      entries: [
        valid,
        // 路径越界
        scratchRef(UUID_B, { path: path.join(root, 'outside', UUID_B) }),
        // 目录末段与 scratchId 不一致
        scratchRef(UUID_C, { path: scratchDir(UUID_A) }),
        // 非 UUID
        scratchRef('not-a-uuid', { path: scratchDir('not-a-uuid') }),
        // 非法时间
        scratchRef(UUID_C, { createdAt: 'not-a-date' }),
        // 重复路径（相同 pathKey）
        { ...valid, lastOpenedAt: clockDate(2) },
        'not-an-object',
        null
      ]
    })

    const state = await makeService().getState()
    expect(state.scratchWorkspaces).toEqual([valid])
  })

  it('falls back to an empty list for corrupted scratch files', async () => {
    await writeScratchFile('not-json')
    const state = await makeService().getState()
    expect(state.scratchWorkspaces).toEqual([])
    expect(state.activeWorkspacePath).toBeNull()
  })

  it('sorts entries by lastOpenedAt desc', async () => {
    await writeScratchFile({
      schemaVersion: 1,
      entries: [
        scratchRef(UUID_A, { lastOpenedAt: clockDate(1) }),
        scratchRef(UUID_B, { lastOpenedAt: clockDate(3) }),
        scratchRef(UUID_C, { lastOpenedAt: clockDate(2) })
      ]
    })

    const state = await makeService().getState()
    expect(state.scratchWorkspaces.map((entry) => entry.scratchId)).toEqual([
      UUID_B,
      UUID_C,
      UUID_A
    ])
  })
})

describe('scratch workspace — remove / setActive / setActiveSession', () => {
  it('removes the index and active session but keeps the directory', async () => {
    const service = makeService()
    const { workspace } = await service.createScratchWorkspace()
    await expect(service.setActiveSession(workspace.path, 'ses_1')).resolves.toEqual({
      ok: true
    })

    const state = await service.removeWorkspace(workspace.path)
    expect(state.scratchWorkspaces).toEqual([])
    expect(state.activeWorkspacePath).toBeNull()
    expect(state.activeSessionByWorkspace[workspace.path]).toBeUndefined()
    // FR-040(d)：不删除目录内容
    expect((await stat(workspace.path)).isDirectory()).toBe(true)
    expect((await readScratchFile()).entries).toEqual([])
  })

  it('rejects removing or activating an unknown scratch path', async () => {
    const service = makeService()
    await expect(service.removeWorkspace(scratchDir(UUID_A))).rejects.toMatchObject({
      code: 'WORKSPACE_NOT_FOUND'
    })
    await expect(service.setActiveWorkspace(scratchDir(UUID_A))).rejects.toMatchObject({
      code: 'WORKSPACE_NOT_FOUND'
    })
    await expect(service.setActiveSession(scratchDir(UUID_A), 'ses_1')).rejects.toMatchObject({
      code: 'WORKSPACE_NOT_FOUND'
    })
  })

  it('updates lastOpenedAt and moves the activated scratch to the top', async () => {
    const service = makeService()
    const first = (await service.createScratchWorkspace()).workspace
    const second = (await service.createScratchWorkspace()).workspace
    expect((await service.getState()).scratchWorkspaces[0]?.path).toBe(second.path)

    const state = await service.setActiveWorkspace(first.path)
    expect(state.activeWorkspacePath).toBe(first.path)
    expect(state.scratchWorkspaces[0]?.path).toBe(first.path)
    expect(state.scratchWorkspaces[0]?.lastOpenedAt).toBe(clockDate(tick))
    // 持久化同序
    const file = await readScratchFile()
    expect(file.entries.map((entry) => entry.path)).toEqual([first.path, second.path])
  })

  it('keeps real workspaces and scratch entries independent', async () => {
    const service = makeService()
    const realDir = path.join(root, 'real')
    await mkdir(realDir, { recursive: true })
    const realState = await service.addWorkspace(realDir)
    const realPath = realState.activeWorkspacePath as string
    const scratch = (await service.createScratchWorkspace()).workspace

    const state = await service.setActiveWorkspace(realPath)
    expect(state.activeWorkspacePath).toBe(realPath)
    expect(state.workspaces).toHaveLength(1)
    expect(state.scratchWorkspaces).toHaveLength(1)
    expect(state.scratchWorkspaces[0]?.path).toBe(scratch.path)

    // scratch 会话选择独立持久化
    await expect(service.setActiveSession(scratch.path, 'ses_scratch')).resolves.toEqual({
      ok: true
    })
    const reloaded = await makeService().getState()
    expect(reloaded.activeSessionByWorkspace[scratch.path]).toBe('ses_scratch')
  })

  it('falls back to activeWorkspacePath=null when the persisted active path is unknown', async () => {
    const service = makeService()
    const { workspace } = await service.createScratchWorkspace()
    const uiStateFile = path.join(userDataDir, 'ui-state.json')
    const uiState = JSON.parse(await readFile(uiStateFile, 'utf8')) as {
      schemaVersion: number
      activeWorkspacePath: string
      activeSessionByWorkspace: Record<string, string | null>
    }
    uiState.activeWorkspacePath = path.join(root, 'gone')
    await writeFile(uiStateFile, JSON.stringify(uiState))

    const state = await service.getState()
    expect(state.activeWorkspacePath).toBeNull()
    expect(state.scratchWorkspaces[0]?.path).toBe(workspace.path)
  })

  it('writes the scratch index atomically (no tmp leftovers)', async () => {
    const service = makeService()
    await service.createScratchWorkspace()
    const entries = await readdir(userDataDir)
    expect(entries.filter((name) => name.endsWith('.tmp'))).toEqual([])
  })
})
