import { describe, expect, it, vi } from 'vitest'
import {
  IPC_INVOKE_CHANNELS,
  type RError,
  type ScratchWorkspaceRef,
  type WorkspaceStateView
} from '@riccon/shared'
import type { WorkspaceService } from '../../workspace/service'
import { IpcRegistry } from '../registry'
import { registerWorkspaceIpc, type WorkspaceDialog } from '../workspace'

/**
 * T012 workspaces:* IPC 注册（contracts/ipc-contract.md §工作空间）：
 * 通道全集、对话框取消/选择、服务委托与错误透传。
 * 005 T007：workspaces:createScratch 注册与错误规范化。
 */

const EMPTY_STATE: WorkspaceStateView = {
  workspaces: [],
  scratchWorkspaces: [],
  activeWorkspacePath: null,
  activeSessionByWorkspace: {}
}

const ADDED_STATE: WorkspaceStateView = {
  workspaces: [{ path: 'D:/ws/a', name: 'a', lastOpenedAt: '2026-12-02T00:00:00.000Z' }],
  scratchWorkspaces: [],
  activeWorkspacePath: 'D:/ws/a',
  activeSessionByWorkspace: {}
}

const SCRATCH_WORKSPACE: ScratchWorkspaceRef = {
  path: 'D:/userdata/scratch/2026-12-02/3f0c1e4a-0000-4000-8000-000000000001',
  scratchId: '3f0c1e4a-0000-4000-8000-000000000001',
  createdAt: '2026-12-02T00:00:00.000Z',
  lastOpenedAt: '2026-12-02T00:00:00.000Z'
}

const SCRATCH_STATE: WorkspaceStateView = {
  workspaces: [],
  scratchWorkspaces: [SCRATCH_WORKSPACE],
  activeWorkspacePath: SCRATCH_WORKSPACE.path,
  activeSessionByWorkspace: {}
}

function makeService(): WorkspaceService {
  return {
    getState: vi.fn(async () => EMPTY_STATE),
    addWorkspace: vi.fn(async () => ADDED_STATE),
    removeWorkspace: vi.fn(async () => EMPTY_STATE),
    setActiveWorkspace: vi.fn(async () => ADDED_STATE),
    setActiveSession: vi.fn(async () => ({ ok: true })),
    createScratchWorkspace: vi.fn(async () => ({
      state: SCRATCH_STATE,
      workspace: SCRATCH_WORKSPACE
    }))
  }
}

function makeDialog(result: { canceled: boolean; filePaths: string[] }): WorkspaceDialog {
  return { showOpenDialog: vi.fn(async () => result) }
}

function makeRegistry(dialog: WorkspaceDialog = makeDialog({ canceled: true, filePaths: [] })) {
  const registry = new IpcRegistry({ handle: () => undefined })
  const service = makeService()
  registerWorkspaceIpc(registry, { service, dialog })
  return { registry, service, dialog }
}

describe('registerWorkspaceIpc', () => {
  it('registers every workspaces:* contract channel (001 list excluded)', () => {
    const { registry } = makeRegistry()
    const registered = new Set(registry.registeredChannels())
    const workspaceChannels = IPC_INVOKE_CHANNELS.filter(
      (channel) => channel.startsWith('workspaces:') && channel !== 'workspaces:list'
    )
    for (const channel of workspaceChannels) {
      expect(registered.has(channel)).toBe(true)
    }
    expect(registered.size).toBe(workspaceChannels.length)
  })

  it('returns null when the directory dialog is canceled', async () => {
    const { registry, service } = makeRegistry(makeDialog({ canceled: true, filePaths: [] }))
    await expect(registry.dispatch('workspaces:openDialog', undefined)).resolves.toBeNull()
    expect(service.addWorkspace).not.toHaveBeenCalled()
  })

  it('adds the selected directory and returns the new state', async () => {
    const dialog = makeDialog({ canceled: false, filePaths: ['D:/ws/a'] })
    const { registry, service } = makeRegistry(dialog)
    await expect(registry.dispatch('workspaces:openDialog', undefined)).resolves.toEqual(ADDED_STATE)
    expect(dialog.showOpenDialog).toHaveBeenCalledWith({
      title: '打开工作空间',
      properties: ['openDirectory']
    })
    expect(service.addWorkspace).toHaveBeenCalledWith('D:/ws/a')
  })

  it('delegates state/mutation channels to the workspace service', async () => {
    const { registry, service } = makeRegistry()
    await expect(registry.dispatch('workspaces:getState', undefined)).resolves.toEqual(EMPTY_STATE)
    await expect(registry.dispatch('workspaces:add', { path: 'D:/ws/a' })).resolves.toEqual(
      ADDED_STATE
    )
    expect(service.addWorkspace).toHaveBeenCalledWith('D:/ws/a')

    await expect(registry.dispatch('workspaces:remove', { path: 'D:/ws/b' })).resolves.toEqual(
      EMPTY_STATE
    )
    expect(service.removeWorkspace).toHaveBeenCalledWith('D:/ws/b')

    await expect(registry.dispatch('workspaces:setActive', { path: 'D:/ws/a' })).resolves.toEqual(
      ADDED_STATE
    )
    expect(service.setActiveWorkspace).toHaveBeenCalledWith('D:/ws/a')

    await expect(
      registry.dispatch('workspaces:setActiveSession', {
        workspacePath: 'D:/ws/a',
        sessionID: 'ses_1'
      })
    ).resolves.toEqual({ ok: true })
    expect(service.setActiveSession).toHaveBeenCalledWith('D:/ws/a', 'ses_1')
  })

  it('creates a scratch workspace through the service (T007)', async () => {
    const { registry, service } = makeRegistry()
    await expect(registry.dispatch('workspaces:createScratch', undefined)).resolves.toEqual({
      state: SCRATCH_STATE,
      workspace: SCRATCH_WORKSPACE
    })
    expect(service.createScratchWorkspace).toHaveBeenCalledTimes(1)
  })

  it('passes scratch workspaces through getState and delegates scratch paths (T030)', async () => {
    const { registry, service } = makeRegistry()
    vi.mocked(service.getState).mockResolvedValueOnce(SCRATCH_STATE)
    await expect(registry.dispatch('workspaces:getState', undefined)).resolves.toEqual(
      SCRATCH_STATE
    )

    await registry.dispatch('workspaces:remove', { path: SCRATCH_WORKSPACE.path })
    expect(service.removeWorkspace).toHaveBeenCalledWith(SCRATCH_WORKSPACE.path)

    await registry.dispatch('workspaces:setActive', { path: SCRATCH_WORKSPACE.path })
    expect(service.setActiveWorkspace).toHaveBeenCalledWith(SCRATCH_WORKSPACE.path)

    await registry.dispatch('workspaces:setActiveSession', {
      workspacePath: SCRATCH_WORKSPACE.path,
      sessionID: 'ses_scratch'
    })
    expect(service.setActiveSession).toHaveBeenCalledWith(
      SCRATCH_WORKSPACE.path,
      'ses_scratch'
    )
  })

  it('normalizes scratch creation failures to RError', async () => {
    const { registry, service } = makeRegistry()
    const failed: RError = {
      code: 'WORKSPACE_SCRATCH_FAILED',
      message: '无法创建临时工作空间',
      detail: 'mkdir failed'
    }
    vi.mocked(service.createScratchWorkspace).mockRejectedValueOnce(failed)
    await expect(
      registry.dispatch('workspaces:createScratch', undefined)
    ).resolves.toEqual(failed)

    vi.mocked(service.createScratchWorkspace).mockRejectedValueOnce(new Error('disk full'))
    const internal = (await registry.dispatch('workspaces:createScratch', undefined)) as RError
    expect(internal.code).toBe('INTERNAL')
    expect(internal.detail).toBe('disk full')
  })

  it('returns service RErrors unchanged', async () => {
    const { registry, service } = makeRegistry()
    const notFound: RError = { code: 'WORKSPACE_NOT_FOUND', message: '工作空间不在最近列表中' }
    vi.mocked(service.removeWorkspace).mockRejectedValueOnce(notFound)
    const result = await registry.dispatch('workspaces:remove', { path: 'D:/ws/gone' })
    expect(result).toEqual(notFound)
  })
})
