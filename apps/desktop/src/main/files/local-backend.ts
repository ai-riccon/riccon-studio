import { open, readdir, readFile, stat } from 'node:fs/promises'
import { basename } from 'node:path'
import {
  FILE_IMAGE_PREVIEW_MAX_BYTES,
  FILE_TEXT_PREVIEW_MAX_BYTES,
  type FileEntryView,
  type FileFindResult,
  type FileListResult,
  type FilePreviewView,
  type RError
} from '@riccon/shared'
import { buildTextPreview, detectImageMime, inferMimeHint, isLikelyBinary } from './mime'
import { assertRealPathWithinRoot, resolveWorkspacePath } from './path'
import type { FileBackend } from './service'

/**
 * 004 本地 fs 后端（research R1–R4/R6）：
 * - readdir(withFileTypes) 懒加载单层；过滤 .git/node_modules；目录优先 + 名称 localeCompare
 * - 递归文件名搜索（不读内容）；命中 > limit → truncated；跳过符号链接（防环/越界）
 * - stat 预检 + 按上限部分读取（文本 ≤256KB）；magic bytes 图片（≤10MB）；realpath 复核
 * - 只读：不写盘、不订阅文件变化
 */

const HIDDEN_SEGMENTS: ReadonlySet<string> = new Set(['.git', 'node_modules'])

function isHiddenName(name: string): boolean {
  return HIDDEN_SEGMENTS.has(name)
}

function notFound(message: string, detail?: string): RError {
  return { code: 'FILE_NOT_FOUND', message, ...(detail !== undefined ? { detail } : {}) }
}

function denied(message: string, detail?: string): RError {
  return { code: 'FILE_PATH_DENIED', message, ...(detail !== undefined ? { detail } : {}) }
}

function unsupported(message: string, detail?: string): RError {
  return { code: 'FILE_UNSUPPORTED', message, ...(detail !== undefined ? { detail } : {}) }
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** fs 错误 → FILE_*（ENOENT/ENOTDIR → NOT_FOUND；EACCES/EPERM → PATH_DENIED）。 */
function mapFsError(error: unknown, message: string): RError {
  if (typeof error === 'object' && error !== null && typeof (error as RError).code === 'string') {
    const code = (error as RError).code
    if (code.startsWith('FILE_')) {
      return error as RError
    }
  }
  const sysCode = (error as NodeJS.ErrnoException | null)?.code
  if (sysCode === 'EACCES' || sysCode === 'EPERM') {
    return denied('拒绝访问该路径', describe(error))
  }
  return notFound(message, describe(error))
}

function compareEntries(a: FileEntryView, b: FileEntryView): number {
  if (a.type !== b.type) {
    return a.type === 'directory' ? -1 : 1
  }
  return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
}

/** 读取 [start, start+length) 字节（按需读取，避免大文件全量入内存）。 */
async function readRange(filePath: string, start: number, length: number): Promise<Uint8Array> {
  if (length <= 0) {
    return new Uint8Array(0)
  }
  const handle = await open(filePath, 'r')
  try {
    const buffer = Buffer.alloc(length)
    const { bytesRead } = await handle.read(buffer, 0, length, start)
    return buffer.subarray(0, bytesRead)
  } finally {
    await handle.close()
  }
}

function entryTypeOf(dirent: { isDirectory(): boolean }): FileEntryView['type'] {
  return dirent.isDirectory() ? 'directory' : 'file'
}

export function createLocalFileBackend(): FileBackend {
  return {
    async list({ rootDir, directory }): Promise<FileListResult> {
      const absolute = resolveWorkspacePath(rootDir, directory)
      const realDirectory = await assertRealPathWithinRoot(rootDir, absolute)
      let dirents
      try {
        dirents = await readdir(realDirectory, { withFileTypes: true })
      } catch (error) {
        throw mapFsError(error, '目录不存在或不可读')
      }
      const entries: FileEntryView[] = dirents
        .filter((dirent) => !isHiddenName(dirent.name) && !dirent.isSymbolicLink())
        .map((dirent) => ({
          path: directory === '' ? dirent.name : `${directory}/${dirent.name}`,
          name: dirent.name,
          type: entryTypeOf(dirent)
        }))
        .sort(compareEntries)
      return { directory, entries }
    },

    async read({ rootDir, path }): Promise<FilePreviewView> {
      const absolute = resolveWorkspacePath(rootDir, path)
      const realFile = await assertRealPathWithinRoot(rootDir, absolute)
      let stats
      try {
        stats = await stat(realFile)
      } catch (error) {
        throw mapFsError(error, '文件不存在或不可读')
      }
      if (stats.isDirectory()) {
        throw unsupported('读取目录不受支持')
      }
      if (!stats.isFile()) {
        throw unsupported('不支持的文件类型')
      }

      const size = stats.size
      const modifiedAt = stats.mtimeMs
      const name = basename(path)

      let probe: Uint8Array
      try {
        probe = await readRange(realFile, 0, Math.min(size, FILE_TEXT_PREVIEW_MAX_BYTES))
      } catch (error) {
        throw mapFsError(error, '文件不存在或不可读')
      }

      const mime = detectImageMime(probe)
      if (mime !== null) {
        if (size > FILE_IMAGE_PREVIEW_MAX_BYTES) {
          return {
            path,
            name,
            kind: 'too-large',
            size,
            modifiedAt,
            reason: '图片超过 10MB，暂不支持预览',
            mimeHint: mime
          }
        }
        let bytes: Uint8Array
        try {
          bytes = await readFile(realFile)
        } catch (error) {
          throw mapFsError(error, '文件不存在或不可读')
        }
        if (bytes.byteLength > FILE_IMAGE_PREVIEW_MAX_BYTES) {
          return {
            path,
            name,
            kind: 'too-large',
            size,
            modifiedAt,
            reason: '图片超过 10MB，暂不支持预览',
            mimeHint: mime
          }
        }
        return { path, name, kind: 'image', size, modifiedAt, mime, bytes }
      }

      if (isLikelyBinary(probe)) {
        return {
          path,
          name,
          kind: 'binary',
          size,
          modifiedAt,
          reason: '二进制文件，暂不支持预览',
          mimeHint: inferMimeHint(name)
        }
      }

      const preview = buildTextPreview(probe, {
        complete: size <= FILE_TEXT_PREVIEW_MAX_BYTES
      })
      return {
        path,
        name,
        kind: 'text',
        size,
        modifiedAt,
        text: preview.text,
        truncated: preview.truncated,
        encoding: 'utf-8'
      }
    },

    async find({ rootDir, query, limit }): Promise<FileFindResult> {
      const rootReal = await assertRealPathWithinRoot(rootDir, rootDir)
      const needle = query.toLowerCase()
      const matches: FileEntryView[] = []
      let truncated = false
      const queue: string[] = ['']

      while (queue.length > 0 && !truncated) {
        const relDir = queue.shift() as string
        const absoluteDir = relDir === '' ? rootReal : resolveWorkspacePath(rootReal, relDir)
        let dirents
        try {
          dirents = await readdir(absoluteDir, { withFileTypes: true })
        } catch {
          // 不可读目录不阻塞搜索（权限/竞态）
          continue
        }
        for (const dirent of dirents) {
          // 跳过符号链接（目录环/根外逃逸在读路径时另有 realpath 复核）
          if (dirent.isSymbolicLink() || isHiddenName(dirent.name)) {
            continue
          }
          const relPath = relDir === '' ? dirent.name : `${relDir}/${dirent.name}`
          if (dirent.isDirectory()) {
            queue.push(relPath)
            continue
          }
          if (!dirent.isFile()) {
            continue
          }
          if (dirent.name.toLowerCase().includes(needle)) {
            matches.push({ path: relPath, name: dirent.name, type: 'file' })
            if (matches.length > limit) {
              truncated = true
              break
            }
          }
        }
      }

      const entries = matches
        .slice(0, limit)
        .sort((a, b) => a.path.localeCompare(b.path, undefined, { sensitivity: 'base' }))
      return { query, entries, truncated }
    }
  }
}
