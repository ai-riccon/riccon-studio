import type { CreateScratchWorkspaceResult, WorkspaceStateView } from '@riccon/shared'
import type { WorkspaceService } from '../workspace/service'
import type { IpcRegistry } from './registry'

/**
 * 002 workspaces:* IPC（contracts/ipc-contract.md §工作空间）：
 * - 最近列表/活动空间/各空间选中会话（WorkspaceStateView）
 * - openDialog 原生目录选择（main/index 注入 electron dialog；取消返回 null）
 * - 目录校验/去重/上限/未知项错误均在 WorkspaceService 内
 * 005 增量：workspaces:createScratch（临时工作空间创建 + 索引 + 激活）。
 */

export interface WorkspaceDialogResult {
  canceled: boolean
  filePaths: string[]
}

export interface WorkspaceDialog {
  showOpenDialog(options: {
    title?: string
    properties: readonly string[]
  }): Promise<WorkspaceDialogResult>
}

export interface WorkspaceIpcDeps {
  service: WorkspaceService
  dialog: WorkspaceDialog
}

export function registerWorkspaceIpc(registry: IpcRegistry, deps: WorkspaceIpcDeps): void {
  registry.register('workspaces:getState', (): Promise<WorkspaceStateView> => deps.service.getState())

  registry.register('workspaces:openDialog', async (): Promise<WorkspaceStateView | null> => {
    const result = await deps.dialog.showOpenDialog({
      title: '打开工作空间',
      properties: ['openDirectory']
    })
    const selected = result.filePaths[0]
    if (result.canceled || selected === undefined) {
      return null
    }
    return await deps.service.addWorkspace(selected)
  })

  registry.register('workspaces:add', async (input) => await deps.service.addWorkspace(input.path))
  registry.register('workspaces:remove', async (input) => await deps.service.removeWorkspace(input.path))
  registry.register('workspaces:setActive', async (input) => await deps.service.setActiveWorkspace(input.path))
  registry.register(
    'workspaces:setActiveSession',
    async (input) => await deps.service.setActiveSession(input.workspacePath, input.sessionID)
  )
  // 005：临时工作空间创建（mkdir + 索引 + 激活；错误由 service 抛 RError 并统一规范化）
  registry.register(
    'workspaces:createScratch',
    async (): Promise<CreateScratchWorkspaceResult> => await deps.service.createScratchWorkspace()
  )
}
