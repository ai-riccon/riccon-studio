import { describe, expect, it, vi, type Mock } from 'vitest'
import type {
  CreateScratchWorkspaceResult,
  CreateSessionResult,
  RError,
  ScratchWorkspaceRef,
  WorkspaceStateView
} from '@riccon/shared'
import { sendHomePrompt, type HomeSendDeps } from '../home-send'

/**
 * 005 T012 主页发送编排（FR-039(d)/FR-040(a)）：
 * 真实活动目录直用；已索引 scratch 复用；否则 createScratch → createSession → sendPrompt；
 * 失败抛 RError（调用方保留草稿）；空文本拒绝。聊天契约不变（仅复用既有通道）。
 */

const SCRATCH: ScratchWorkspaceRef = {
  path: 'D:/userdata/scratch/2026-12-02/3f0c1e4a-0000-4000-8000-000000000001',
  scratchId: '3f0c1e4a-0000-4000-8000-000000000001',
  createdAt: '2026-12-02T00:00:00.000Z',
  lastOpenedAt: '2026-12-02T00:00:00.000Z'
}

const SCRATCH_STATE: WorkspaceStateView = {
  workspaces: [],
  scratchWorkspaces: [SCRATCH],
  activeWorkspacePath: SCRATCH.path,
  activeSessionByWorkspace: {}
}

function session(directory: string, id = 'ses_new'): CreateSessionResult {
  return {
    id,
    projectID: 'prj',
    directory,
    title: '',
    archived: false,
    createdAt: 1,
    updatedAt: 1,
    status: 'idle'
  }
}

interface TestDeps extends HomeSendDeps {
  createScratch: Mock
  createSession: Mock
  sendPrompt: Mock
}

function makeDeps(overrides: Partial<HomeSendDeps> = {}): TestDeps {
  const deps = {
    createScratch: vi.fn(async (): Promise<CreateScratchWorkspaceResult | RError> => ({
      state: SCRATCH_STATE,
      workspace: SCRATCH
    })),
    createSession: vi.fn(async (input: { directory: string; title: string }) =>
      session(input.directory)
    ),
    sendPrompt: vi.fn(async () => ({ accepted: true })),
    ...overrides
  }
  return deps as unknown as TestDeps
}

describe('sendHomePrompt', () => {
  it('uses the active real workspace without creating a scratch space', async () => {
    const deps = makeDeps()
    const outcome = await sendHomePrompt(deps, {
      text: '  你好  ',
      activeWorkspacePath: 'D:/ws/a',
      realWorkspacePaths: ['D:/ws/a'],
      scratchWorkspacePaths: []
    })

    expect(deps.createScratch).not.toHaveBeenCalled()
    expect(deps.createSession).toHaveBeenCalledWith({ directory: 'D:/ws/a', title: '' })
    expect(deps.sendPrompt).toHaveBeenCalledWith({ sessionID: 'ses_new', text: '你好' })
    expect(outcome.directory).toBe('D:/ws/a')
    expect(outcome.workspaceState).toBeNull()
  })

  it('reuses an active indexed scratch workspace', async () => {
    const deps = makeDeps()
    const outcome = await sendHomePrompt(deps, {
      text: '继续',
      activeWorkspacePath: SCRATCH.path,
      realWorkspacePaths: [],
      scratchWorkspacePaths: [SCRATCH.path]
    })

    expect(deps.createScratch).not.toHaveBeenCalled()
    expect(deps.createSession).toHaveBeenCalledWith({ directory: SCRATCH.path, title: '' })
    expect(outcome.workspaceState).toBeNull()
  })

  it('creates a scratch workspace when no workspace is active', async () => {
    const deps = makeDeps()
    const outcome = await sendHomePrompt(deps, {
      text: '第一条消息',
      activeWorkspacePath: null,
      realWorkspacePaths: [],
      scratchWorkspacePaths: []
    })

    expect(deps.createScratch).toHaveBeenCalledTimes(1)
    expect(deps.createSession).toHaveBeenCalledWith({ directory: SCRATCH.path, title: '' })
    expect(deps.sendPrompt).toHaveBeenCalledWith({
      sessionID: 'ses_new',
      text: '第一条消息'
    })
    expect(outcome.workspaceState).toEqual(SCRATCH_STATE)
    expect(outcome.directory).toBe(SCRATCH.path)
  })

  it('recreates a scratch workspace when the active path is stale/removed', async () => {
    const deps = makeDeps()
    const outcome = await sendHomePrompt(deps, {
      text: '重建',
      activeWorkspacePath: 'D:/userdata/scratch/gone',
      realWorkspacePaths: [],
      scratchWorkspacePaths: [SCRATCH.path]
    })
    expect(deps.createScratch).toHaveBeenCalledTimes(1)
    expect(outcome.workspaceState).toEqual(SCRATCH_STATE)
  })

  it('propagates scratch creation failures and stops before creating a session', async () => {
    const failure: RError = {
      code: 'WORKSPACE_SCRATCH_FAILED',
      message: '无法创建临时工作空间'
    }
    const deps = makeDeps({
      createScratch: vi.fn(async () => failure)
    })
    await expect(
      sendHomePrompt(deps, {
        text: 'x',
        activeWorkspacePath: null,
        realWorkspacePaths: [],
        scratchWorkspacePaths: []
      })
    ).rejects.toEqual(failure)
    expect(deps.createSession).not.toHaveBeenCalled()
    expect(deps.sendPrompt).not.toHaveBeenCalled()
  })

  it('propagates createSession/sendPrompt failures (draft retained by caller)', async () => {
    const createError: RError = { code: 'CHAT_ENGINE_UNAVAILABLE', message: '引擎不可用' }
    const failingCreate = makeDeps({
      createSession: vi.fn(async () => {
        throw createError
      })
    })
    await expect(
      sendHomePrompt(failingCreate, {
        text: 'x',
        activeWorkspacePath: 'D:/ws/a',
        realWorkspacePaths: ['D:/ws/a'],
        scratchWorkspacePaths: []
      })
    ).rejects.toEqual(createError)

    const sendError: RError = { code: 'CHAT_INVALID_INPUT', message: '消息无效' }
    const failingSend = makeDeps({
      sendPrompt: vi.fn(async () => {
        throw sendError
      })
    })
    await expect(
      sendHomePrompt(failingSend, {
        text: 'x',
        activeWorkspacePath: 'D:/ws/a',
        realWorkspacePaths: ['D:/ws/a'],
        scratchWorkspacePaths: []
      })
    ).rejects.toEqual(sendError)
  })

  it('rejects empty text and non-accepted prompts', async () => {
    const deps = makeDeps()
    await expect(
      sendHomePrompt(deps, {
        text: '   ',
        activeWorkspacePath: 'D:/ws/a',
        realWorkspacePaths: ['D:/ws/a'],
        scratchWorkspacePaths: []
      })
    ).rejects.toMatchObject({ code: 'CHAT_INVALID_INPUT' })
    expect(deps.createSession).not.toHaveBeenCalled()

    const rejected = makeDeps({
      sendPrompt: vi.fn(async () => ({ accepted: false }))
    })
    await expect(
      sendHomePrompt(rejected, {
        text: 'x',
        activeWorkspacePath: 'D:/ws/a',
        realWorkspacePaths: ['D:/ws/a'],
        scratchWorkspacePaths: []
      })
    ).rejects.toMatchObject({ code: 'CHAT_INVALID_INPUT' })
  })
})
