import { resolve as resolvePath } from 'node:path'
import {
  FILE_FIND_MAX_RESULTS,
  type FileFindResult,
  type FileListResult,
  type FilePreviewView,
  type FileTarget,
  type RError
} from '@riccon/shared'
import {
  assertRealPathWithinRoot,
  normalizeWorkspacePath,
  resolveWorkspacePath
} from './path'

/**
 * 004 FileService（research R5/R6；data-model §1）：
 * - 统一入口：活动工作空间复核（directory 必须等于 active canonical）→ 路径守卫 → 后端读取 → 视图
 * - 后端路由由装配层注入（bundled → 本地 fs；external → 引擎 fs API），service 不感知模式
 * - 只读；不提供写方法；错误统一 RError（FILE_*）
 */

/** 后端统一接口：rootDir = 活动工作空间 canonical 绝对路径；路径参数为规范化相对路径（POSIX，根为 ''）。 */
export interface FileBackend {
  list(input: { rootDir: string; directory: string }): Promise<FileListResult>
  read(input: { rootDir: string; path: string }): Promise<FilePreviewView>
  find(input: { rootDir: string; query: string; limit: number }): Promise<FileFindResult>
}

export interface FileServiceOptions {
  /** 活动工作空间 canonical 绝对路径；无活动空间返回 null。 */
  resolveActiveWorkspace: () => Promise<string | null>
  /** 按当前模式返回后端（bundled → local，external → engine）。 */
  getBackend: () => FileBackend | Promise<FileBackend>
  /** 当前是否本地模式（reveal/open 仅本地可用）。 */
  isLocalMode: () => boolean | Promise<boolean>
}

export interface FileService {
  list(input: { directory: string; path?: string }): Promise<FileListResult>
  read(input: { directory: string; path: string }): Promise<FilePreviewView>
  find(input: { directory: string; query: string; limit?: number }): Promise<FileFindResult>
  /** 本地动作目标复核（外部模式 FILE_UNSUPPORTED）；返回 realpath 绝对路径。 */
  resolveLocalTarget(input: FileTarget): Promise<string>
}

function invalid(message: string, detail?: string): RError {
  return { code: 'FILE_INVALID_INPUT', message, ...(detail !== undefined ? { detail } : {}) }
}

function denied(message: string, detail?: string): RError {
  return { code: 'FILE_PATH_DENIED', message, ...(detail !== undefined ? { detail } : {}) }
}

function unsupported(message: string, detail?: string): RError {
  return { code: 'FILE_UNSUPPORTED', message, ...(detail !== undefined ? { detail } : {}) }
}

/** 路径比较键：绝对化；Windows 大小写不敏感。 */
function samePath(left: string, right: string): boolean {
  const a = resolvePath(left)
  const b = resolvePath(right)
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b
}

function readTarget(input: unknown): FileTarget {
  if (typeof input !== 'object' || input === null) {
    throw invalid('参数无效')
  }
  const record = input as Record<string, unknown>
  const directory = record['directory']
  const path = record['path']
  if (typeof directory !== 'string' || directory.length === 0) {
    throw invalid('工作空间路径无效')
  }
  if (typeof path !== 'string' || path.length === 0) {
    throw invalid('文件路径无效')
  }
  return { directory, path }
}

function readQuery(input: unknown): string {
  if (typeof input !== 'object' || input === null) {
    throw invalid('参数无效')
  }
  const query = (input as Record<string, unknown>)['query']
  if (typeof query !== 'string' || query.trim().length === 0) {
    throw invalid('搜索词不能为空')
  }
  return query
}

/** limit：缺省 50；非正数/非法 → FILE_INVALID_INPUT；上限 50（contracts §输入校验）。 */
function readLimit(raw: unknown): number {
  if (raw === undefined) {
    return FILE_FIND_MAX_RESULTS
  }
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) {
    throw invalid('limit 无效')
  }
  return Math.min(Math.floor(raw), FILE_FIND_MAX_RESULTS)
}

export function createFileService(options: FileServiceOptions): FileService {
  async function requireActiveRoot(directory: unknown): Promise<string> {
    if (typeof directory !== 'string' || directory.length === 0) {
      throw invalid('工作空间路径无效')
    }
    const active = await options.resolveActiveWorkspace()
    if (active === null) {
      throw denied('尚未打开工作空间')
    }
    if (!samePath(directory, active)) {
      throw denied('directory 必须为当前活动工作空间')
    }
    return active
  }

  async function getBackend(): Promise<FileBackend> {
    return await options.getBackend()
  }

  return {
    async list(input) {
      const root = await requireActiveRoot(input?.directory)
      const directory = normalizeWorkspacePath(input?.path ?? '')
      return await (await getBackend()).list({ rootDir: root, directory })
    },

    async read(input) {
      const root = await requireActiveRoot(input?.directory)
      const path = normalizeWorkspacePath(input?.path, { allowRoot: false })
      return await (await getBackend()).read({ rootDir: root, path })
    },

    async find(input) {
      const root = await requireActiveRoot(input?.directory)
      const query = readQuery(input)
      const limit = readLimit(input?.limit)
      return await (await getBackend()).find({ rootDir: root, query, limit })
    },

    async resolveLocalTarget(input) {
      const target = readTarget(input)
      if (!(await options.isLocalMode())) {
        throw unsupported('本地文件操作仅在本地引擎模式可用')
      }
      const root = await requireActiveRoot(target.directory)
      const path = normalizeWorkspacePath(target.path, { allowRoot: false })
      const absolute = resolveWorkspacePath(root, path)
      return await assertRealPathWithinRoot(root, absolute)
    }
  }
}
