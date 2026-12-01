import { access, realpath, stat } from 'node:fs/promises'
import { constants as fsConstants } from 'node:fs'
import { basename, isAbsolute, relative, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { MAX_ATTACHMENTS, MAX_ATTACHMENT_BYTES, type AttachmentRef, type RError } from '@riccon/shared'

/**
 * 002 附件校验（data-model.md §AttachmentRef，research R7）：
 * - 原生多选由注入的 dialog 提供（Electron dialog 在 IPC 层注入；T026 提供 E2E 路径注入）
 * - 工作空间边界：realpath 前缀校验，拒绝符号链接/.. 越界
 * - 普通文件、单文件 ≤ MAX_ATTACHMENT_BYTES、单条 ≤ MAX_ATTACHMENTS
 * - 发送时 path → file:// URI（pathToFileURL）；path 仅内存传输，不写日志
 */

export interface AttachmentDialogOptions {
  title?: string
  properties: readonly string[]
}

export interface AttachmentDialogResult {
  canceled: boolean
  filePaths: string[]
}

export interface AttachmentDialog {
  showOpenDialog(options: AttachmentDialogOptions): Promise<AttachmentDialogResult>
}

export interface AttachmentServiceOptions {
  dialog: AttachmentDialog
  maxAttachments?: number
  maxBytes?: number
}

export interface AttachmentService {
  /** 原生多选 → 校验 → AttachmentRef[]（取消返回空数组）。 */
  pick(workspacePath: string): Promise<AttachmentRef[]>
  /** 校验给定路径（E2E 路径注入走此入口，仅未打包 + env 开启，T026 接线）。 */
  validatePaths(workspacePath: string, filePaths: readonly string[]): Promise<AttachmentRef[]>
}

export const ATTACHMENT_DIALOG_TITLE = '选择附件'

function invalid(message: string, detail?: string): RError {
  return {
    code: 'ATTACHMENT_INVALID',
    message,
    ...(detail !== undefined ? { detail } : {})
  }
}

/** 绝对路径 → file:// URI（发送给引擎的 prompt files 格式）。 */
export function toFileUri(filePath: string): string {
  return pathToFileURL(filePath).href
}

function isInside(root: string, target: string): boolean {
  const relativePath = relative(root, target)
  if (relativePath.length === 0) {
    return false
  }
  if (relativePath === '..' || relativePath.startsWith(`..${sep}`) || isAbsolute(relativePath)) {
    return false
  }
  return true
}

export function createAttachmentService(
  options: AttachmentServiceOptions
): AttachmentService {
  const maxAttachments = options.maxAttachments ?? MAX_ATTACHMENTS
  const maxBytes = options.maxBytes ?? MAX_ATTACHMENT_BYTES

  async function validatePaths(
    workspacePath: string,
    filePaths: readonly string[]
  ): Promise<AttachmentRef[]> {
    if (!Array.isArray(filePaths) || filePaths.length === 0) {
      return []
    }
    if (filePaths.length > maxAttachments) {
      throw invalid(`单条消息最多 ${maxAttachments} 个附件`)
    }
    if (typeof workspacePath !== 'string' || workspacePath.length === 0) {
      throw invalid('工作空间路径无效')
    }

    let workspaceReal: string
    try {
      workspaceReal = await realpath(workspacePath)
      const workspaceStats = await stat(workspaceReal)
      if (!workspaceStats.isDirectory()) {
        throw invalid('工作空间不是目录')
      }
      await access(workspaceReal, fsConstants.R_OK)
    } catch (error) {
      if (isAttachmentError(error)) {
        throw error
      }
      throw invalid('工作空间不可用', describe(error))
    }

    const refs: AttachmentRef[] = []
    for (const filePath of filePaths) {
      if (typeof filePath !== 'string' || !isAbsolute(filePath)) {
        throw invalid('附件必须为绝对路径')
      }
      let resolved: string
      try {
        resolved = await realpath(filePath)
      } catch (error) {
        throw invalid('附件不存在或不可读', describe(error))
      }
      if (!isInside(workspaceReal, resolved)) {
        throw invalid('附件必须位于当前工作空间内', basename(resolved))
      }
      const stats = await stat(resolved).catch((error: unknown) => {
        throw invalid('附件不存在或不可读', describe(error))
      })
      if (!stats.isFile()) {
        throw invalid('附件必须为普通文件', basename(resolved))
      }
      if (stats.size > maxBytes) {
        throw invalid(`单个附件不得超过 ${Math.round(maxBytes / 1_000_000)}MB`, basename(resolved))
      }
      refs.push({ path: resolved, name: basename(resolved), size: stats.size })
    }
    return refs
  }

  return {
    async pick(workspacePath) {
      const result = await options.dialog.showOpenDialog({
        title: ATTACHMENT_DIALOG_TITLE,
        properties: ['openFile', 'multiSelections']
      })
      if (result.canceled || result.filePaths.length === 0) {
        return []
      }
      // 提前按选择数量拦截，避免对超量选择逐个 IO
      if (result.filePaths.length > maxAttachments) {
        throw invalid(`单条消息最多 ${maxAttachments} 个附件`)
      }
      return await validatePaths(workspacePath, result.filePaths)
    },
    validatePaths
  }
}

function isAttachmentError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === 'ATTACHMENT_INVALID'
  )
}

function describe(error: unknown): string {
  if (error instanceof Error) {
    return error.message
  }
  return String(error)
}
