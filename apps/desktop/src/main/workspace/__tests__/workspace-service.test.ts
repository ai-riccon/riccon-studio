import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { realpath } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MAX_WORKSPACES } from '@riccon/shared'
import { createWorkspaceService, type WorkspaceService } from '../service'

/**
 * T009 工作空间服务（data-model.md §WorkspaceRef / §UIState / §常量.MAX_WORKSPACES）：
 * workspaces.json（001 数组格式，去重/置顶/≤10）+ ui-state.json（原子写/损坏回退）
 * + 目录校验（存在/可读/目录）；不阻塞启动。
 */

let root: string
let userDataDir: string
let tick = 0

function clock(): Date {
  tick += 1
  return new Date(Date.UTC(2026, 11, 2, 0, 0, tick))
}

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'riccon-ws-test-'))
  userDataDir = path.join(root, 'userdata')
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

async function makeDir(name: string): Promise<string> {
  const dir = path.join(root, name)
  await mkdir(dir, { recursive: true })
  return dir
}

function makeService(overrides: { maxWorkspaces?: number } = {}): WorkspaceService {
  return createWorkspaceService({
    userDataDir,
    now: clock,
    ...overrides
  })
}

describe('workspace service — add/validation', () => {
  it('adds an existing directory, realpaths it and makes it active', async () => {
    const service = makeService()
    const dir = await makeDir('alpha')
    const expected = await realpath(dir)

    const state = await service.addWorkspace(dir)

    expect(state.workspaces).toHaveLength(1)
    expect(state.workspaces[0]).toEqual({
      path: expected,
      name: 'alpha',
      lastOpenedAt: clockDate(tick)
    })
    expect(state.activeWorkspacePath).toBe(expected)
  })

  it('rejects missing directories and regular files with WORKSPACE_INVALID', async () => {
    const service = makeService()
    await expect(service.addWorkspace(path.join(root, 'missing'))).rejects.toMatchObject({
      code: 'WORKSPACE_INVALID'
    })

    const file = path.join(root, 'plain.txt')
    await writeFile(file, 'x')
    await expect(service.addWorkspace(file)).rejects.toMatchObject({
      code: 'WORKSPACE_INVALID'
    })
  })

  it('dedupes by path and moves re-opened workspaces to the top', async () => {
    const service = makeService()
    const alpha = await makeDir('alpha')
    const beta = await makeDir('beta')

    await service.addWorkspace(alpha)
    await service.addWorkspace(beta)
    const state = await service.addWorkspace(alpha)

    expect(state.workspaces).toHaveLength(2)
    expect(state.workspaces[0]?.path).toBe(await realpath(alpha))
    expect(state.workspaces[0]?.lastOpenedAt).toBe(clockDate(tick))
    expect(state.workspaces[0]!.lastOpenedAt > state.workspaces[1]!.lastOpenedAt).toBe(true)
  })

  it('evicts the least recently opened workspace beyond the limit', async () => {
    const service = makeService({ maxWorkspaces: 2 })
    const dirs = [await makeDir('a'), await makeDir('b'), await makeDir('c')]

    await service.addWorkspace(dirs[0]!)
    await service.addWorkspace(dirs[1]!)
    const state = await service.addWorkspace(dirs[2]!)

    expect(state.workspaces).toHaveLength(2)
    const paths = state.workspaces.map((item) => item.path)
    expect(paths).toContain(await realpath(dirs[2]!))
    expect(paths).toContain(await realpath(dirs[1]!))
    expect(paths).not.toContain(await realpath(dirs[0]!))
  })

  it('defaults the limit to MAX_WORKSPACES', async () => {
    expect(MAX_WORKSPACES).toBe(10)
    const service = makeService()
    const dir = await makeDir('alpha')
    await service.addWorkspace(dir)
    const raw = JSON.parse(await readFile(path.join(userDataDir, 'workspaces.json'), 'utf8'))
    expect(Array.isArray(raw)).toBe(true)
  })
})

describe('workspace service — remove/active', () => {
  it('removes a workspace and clears active state when it was active', async () => {
    const service = makeService()
    const alpha = await makeDir('alpha')
    const beta = await makeDir('beta')
    await service.addWorkspace(alpha)
    await service.addWorkspace(beta)

    const state = await service.removeWorkspace(await realpath(beta))
    expect(state.workspaces.map((item) => item.path)).toEqual([await realpath(alpha)])
    expect(state.activeWorkspacePath).toBeNull()
    expect(state.activeSessionByWorkspace).not.toHaveProperty(await realpath(beta))
  })

  it('rejects removing or activating an unknown workspace', async () => {
    const service = makeService()
    await expect(service.removeWorkspace('D:/nowhere')).rejects.toMatchObject({
      code: 'WORKSPACE_NOT_FOUND'
    })
    await expect(service.setActiveWorkspace('D:/nowhere')).rejects.toMatchObject({
      code: 'WORKSPACE_NOT_FOUND'
    })
    await expect(service.setActiveSession('D:/nowhere', 'ses_1')).rejects.toMatchObject({
      code: 'WORKSPACE_NOT_FOUND'
    })
  })

  it('switches the active workspace and persists per-workspace session selection', async () => {
    const service = makeService()
    const alpha = await makeDir('alpha')
    const beta = await makeDir('beta')
    await service.addWorkspace(alpha)
    await service.addWorkspace(beta)

    const alphaPath = await realpath(alpha)
    const betaPath = await realpath(beta)
    await expect(service.setActiveSession(alphaPath, 'ses_a')).resolves.toEqual({ ok: true })
    await expect(service.setActiveSession(betaPath, 'ses_b')).resolves.toEqual({ ok: true })
    await expect(service.setActiveSession(betaPath, null)).resolves.toEqual({ ok: true })

    const state = await service.setActiveWorkspace(alphaPath)
    expect(state.activeWorkspacePath).toBe(alphaPath)
    expect(state.activeSessionByWorkspace[alphaPath]).toBe('ses_a')
    expect(state.activeSessionByWorkspace[betaPath]).toBeNull()

    const reloaded = await makeService().getState()
    expect(reloaded.activeWorkspacePath).toBe(alphaPath)
    expect(reloaded.activeSessionByWorkspace[alphaPath]).toBe('ses_a')
    expect(reloaded.workspaces).toHaveLength(2)
  })
})

describe('workspace service — persistence resilience', () => {
  it('falls back to defaults on corrupted state files without throwing', async () => {
    await mkdir(userDataDir, { recursive: true })
    await writeFile(path.join(userDataDir, 'workspaces.json'), 'not-json')
    await writeFile(
      path.join(userDataDir, 'ui-state.json'),
      JSON.stringify({ schemaVersion: 1, activeWorkspacePath: 42, activeSessionByWorkspace: [] })
    )

    const state = await makeService().getState()
    expect(state).toEqual({
      workspaces: [],
      // 005：scratch 索引属 T006 范围；本批 state 恒为空列表（行为不变）
      scratchWorkspaces: [],
      activeWorkspacePath: null,
      activeSessionByWorkspace: {}
    })
  })

  it('writes compact state files atomically (no tmp leftovers)', async () => {
    const service = makeService()
    const alpha = await makeDir('alpha')
    await service.addWorkspace(alpha)
    await service.setActiveSession(await realpath(alpha), 'ses_1')

    const entries = await readdir(userDataDir)
    expect(entries.filter((name) => name.endsWith('.tmp'))).toEqual([])

    const uiState = JSON.parse(await readFile(path.join(userDataDir, 'ui-state.json'), 'utf8')) as {
      schemaVersion: number
      activeWorkspacePath: string
      activeSessionByWorkspace: Record<string, string | null>
    }
    expect(uiState.schemaVersion).toBe(1)
    expect(uiState.activeSessionByWorkspace[await realpath(alpha)]).toBe('ses_1')
  })
})

function clockDate(value: number): string {
  return new Date(Date.UTC(2026, 11, 2, 0, 0, value)).toISOString()
}
