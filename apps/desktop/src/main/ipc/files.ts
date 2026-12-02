import { stat } from 'node:fs/promises'
import type { FileFindResult, FileListResult, FilePreviewView, RError } from '@riccon/shared'
import type { FileService } from '../files/service'
import type { IpcRegistry } from './registry'

/**
 * 004 files:* IPC（contracts/ipc-contract.md §文件浏览与预览）：
 * - 白名单注册由 IpcRegistry 保证；输入校验/活动工作空间/路径守卫在 FileService（FILE_* 规范化）
 * - reveal/open 仅本地模式（外部模式 FILE_UNSUPPORTED，由 service.resolveLocalTarget 判定）
 * - shell 动作经 main 注入（Electron shell 不进入 service，便于纯 Node 测试）
 * - T025：files:open 仅允许普通文件（design-decisions Q11b「用系统应用打开（仅文件、本地）」）；
 *   目录 → FILE_UNSUPPORTED，缺失 → FILE_NOT_FOUND；reveal 不受限（目录可定位）
 */

export interface FilesShellActions {
  showItemInFolder(path: string): void
  openPath(path: string): Promise<string>
}

/** 类型探测最小面（默认 fs.stat；测试注入 fake）。 */
export interface FilesStatInfo {
  isFile(): boolean
  isDirectory(): boolean
}

export type FilesStatPath = (path: string) => Promise<FilesStatInfo>

export interface FilesIpcDeps {
  service: FileService
  shell: FilesShellActions
  /** files:open 的文件类型探测（缺省 node:fs/promises.stat）。 */
  statPath?: FilesStatPath
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** stat 失败 → RError（ENOENT/ENOTDIR → NOT_FOUND；EACCES/EPERM → PATH_DENIED）。 */
function mapStatError(error: unknown): RError {
  const code = (error as NodeJS.ErrnoException | null)?.code
  if (code === 'ENOENT' || code === 'ENOTDIR') {
    return { code: 'FILE_NOT_FOUND', message: '文件不存在或已被移动', detail: describe(error) }
  }
  if (code === 'EACCES' || code === 'EPERM') {
    return { code: 'FILE_PATH_DENIED', message: '拒绝访问该路径', detail: describe(error) }
  }
  throw error
}

const defaultStatPath: FilesStatPath = async (target) => await stat(target)

export function registerFilesIpc(registry: IpcRegistry, deps: FilesIpcDeps): void {
  const statPath = deps.statPath ?? defaultStatPath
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
    let info: FilesStatInfo
    try {
      info = await statPath(target)
    } catch (error) {
      throw mapStatError(error)
    }
    if (!info.isFile()) {
      throw {
        code: 'FILE_UNSUPPORTED',
        message: '用系统应用打开仅支持文件'
      } satisfies RError
    }
    const failure = await deps.shell.openPath(target)
    return { ok: failure.length === 0 }
  })
}
