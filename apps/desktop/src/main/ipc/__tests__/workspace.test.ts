import { describe, expect, it, vi } from 'vitest'
import {
  IPC_INVOKE_CHANNELS,
  type RError,
  type WorkspaceStateView
} from '@riccon/shared'
import type { WorkspaceService } from '../../workspace/service'
import { IpcRegistry } from '../registry'
import { registerWorkspaceIpc, type WorkspaceDialog } from '../workspace'

/**
 * T012 workspaces:* IPC 注册（contracts/ipc-contract.md §工作空间）：
 * 通道全集、对话框取消/选择、服务委托与错误透传。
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

function makeService(): WorkspaceService {
  return {
    getState: vi.fn(async () => EMPTY_STATE),
    addWorkspace: vi.fn(async () => ADDED_STATE),
    removeWorkspace: vi.fn(async () => EMPTY_STATE),
    setActiveWorkspace: vi.fn(async () => ADDED_STATE),
    setActiveSession: vi.fn(async () => ({ ok: true }))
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
  it('registers every 002 workspaces:* contract channel (001 list excluded)', () => {
    const { registry } = makeRegistry()
    const registered = new Set(registry.registeredChannels())
    const workspaceChannels = IPC_INVOKE_CHANNELS.filter(
      (channel) =>
        channel.startsWith('workspaces:') &&
        channel !== 'workspaces:list' &&
        // 005：workspaces:createScratch 已入契约白名单，handler 注册属 T007；届时移除本排除
        channel !== 'workspaces:createScratch'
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

  it('returns service RErrors unchanged', async () => {
    const { registry, service } = makeRegistry()
    const notFound: RError = { code: 'WORKSPACE_NOT_FOUND', message: '工作空间不在最近列表中' }
    vi.mocked(service.removeWorkspace).mockRejectedValueOnce(notFound)
    const result = await registry.dispatch('workspaces:remove', { path: 'D:/ws/gone' })
    expect(result).toEqual(notFound)
  })
})
