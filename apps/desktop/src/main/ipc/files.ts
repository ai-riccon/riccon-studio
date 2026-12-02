import type { FileFindResult, FileListResult, FilePreviewView } from '@riccon/shared'
import type { FileService } from '../files/service'
import type { IpcRegistry } from './registry'

/**
 * 004 files:* IPC（contracts/ipc-contract.md §文件浏览与预览）：
 * - 白名单注册由 IpcRegistry 保证；输入校验/活动工作空间/路径守卫在 FileService（FILE_* 规范化）
 * - reveal/open 仅本地模式（外部模式 FILE_UNSUPPORTED，由 service.resolveLocalTarget 判定）
 * - shell 动作经 main 注入（Electron shell 不进入 service，便于纯 Node 测试）
 */

export interface FilesShellActions {
  showItemInFolder(path: string): void
  openPath(path: string): Promise<string>
}

export interface FilesIpcDeps {
  service: FileService
  shell: FilesShellActions
}

export function registerFilesIpc(registry: IpcRegistry, deps: FilesIpcDeps): void {
  registry.register(
    'files:list',
    async (input): Promise<FileListResult> => await deps.service.list(input)
  )
  registry.register(
    'files:read',
    async (input): Promise<FilePreviewView> => await deps.service.read(input)
  )
  registry.register(
    'files:find',
    async (input): Promise<FileFindResult> => await deps.service.find(input)
  )
  registry.register('files:reveal', async (input) => {
    const target = await deps.service.resolveLocalTarget(input)
    deps.shell.showItemInFolder(target)
    return { ok: true }
  })
  registry.register('files:open', async (input) => {
    const target = await deps.service.resolveLocalTarget(input)
    const failure = await deps.shell.openPath(target)
    return { ok: failure.length === 0 }
  })
}
