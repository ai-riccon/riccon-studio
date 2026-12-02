import {
  FILE_IMAGE_PREVIEW_MAX_BYTES,
  type FileEntryView,
  type FileFindResult,
  type FileListResult,
  type FilePreviewView,
  type RError
} from '@riccon/shared'
import type { ChatConnectionInfo } from '../chat/connection'
import { buildTextPreview, detectImageMime, inferMimeHint, isLikelyBinary } from './mime'
import type { FileBackend } from './service'

/**
 * 004 引擎 fs 后端（external server 模式；research R1–R4/R6）：
 * - 注入 getConnection + createClient（默认 @opencode/client ESM 动态 import）
 * - client.file.list/find/read；location.directory 固定为活动工作空间（服务端解析相对路径）
 * - find 限定 type='file'（T030，与本地后端语义对齐）并防御性过滤目录条目
 * - limit+1 请求以判定 truncated（返回前截到 limit；T030 以过滤后条目计算）；过滤 .git/node_modules
 * - 外部无 size/modifiedAt（null）；read 全量字节后按上限截断/二进制/图片判定
 * - 读取目录 → FILE_UNSUPPORTED；不存在 → FILE_NOT_FOUND；连接/客户端失败 → FILE_ENGINE_UNAVAILABLE
 */

export interface EngineFileEntry {
  path: string
  type: 'file' | 'directory'
}

/** 最小结构化 client（fake 单测注入；字段与 @opencode/client 2.4.3 对齐）。 */
export interface EngineFileClient {
  file: {
    list(input: {
      location: { directory: string }
      path?: string
    }): Promise<{ data: EngineFileEntry[] }>
    find(input: {
      location: { directory: string }
      query: string
      limit?: number
      type?: 'file' | 'directory'
    }): Promise<{ data: EngineFileEntry[] }>
    read(input: { location: { directory: string }; path: string }): Promise<Uint8Array>
  }
}

export interface EngineFileBackendOptions {
  getConnection: () => Promise<ChatConnectionInfo>
  createClient?: (connection: ChatConnectionInfo) => Promise<EngineFileClient>
}

const HIDDEN_SEGMENTS: ReadonlySet<string> = new Set(['.git', 'node_modules'])

function notFound(detail?: string): RError {
  return { code: 'FILE_NOT_FOUND', message: '文件或目录不存在', ...(detail !== undefined ? { detail } : {}) }
}

function unsupported(message: string, detail?: string): RError {
  return { code: 'FILE_UNSUPPORTED', message, ...(detail !== undefined ? { detail } : {}) }
}

function unavailable(message: string, detail?: string): RError {
  return {
    code: 'FILE_ENGINE_UNAVAILABLE',
    message,
    action: 'retry',
    ...(detail !== undefined ? { detail } : {})
  }
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function readHttpStatus(error: unknown): number | null {
  if (typeof error !== 'object' || error === null) {
    return null
  }
  const direct = (error as { status?: unknown }).status
  if (typeof direct === 'number') {
    return direct
  }
  const cause = (error as { cause?: unknown }).cause
  if (typeof cause === 'object' && cause !== null) {
    const causeStatus = (cause as { status?: unknown }).status
    if (typeof causeStatus === 'number') {
      return causeStatus
    }
  }
  return null
}

/** 引擎读取错误 → FILE_*（P3 探针覆盖目录/不存在/连接失败形态）。 */
export function mapEngineFileError(error: unknown): RError {
  if (typeof error === 'object' && error !== null && typeof (error as RError).code === 'string') {
    const code = (error as RError).code
    if (code.startsWith('FILE_')) {
      return error as RError
    }
  }
  const status = readHttpStatus(error)
  const message = describe(error)
  if (status === 404 || /not found|ENOENT/i.test(message)) {
    return notFound(message)
  }
  if (/EISDIR|illegal operation on a directory|is a directory/i.test(message)) {
    return unsupported('读取目录不受支持', message)
  }
  if (status === 401 || status === 403) {
    return unavailable('引擎拒绝了凭证，请检查外部 server 连接配置', message)
  }
  return unavailable('无法从引擎读取文件，请稍后重试', message)
}

function isUint8Array(value: unknown): value is Uint8Array {
  return value instanceof Uint8Array
}

/** 兼容 promise client 直接返回字节或 {data: 字节} 两种包装。 */
function toBytes(result: unknown): Uint8Array {
  if (isUint8Array(result)) {
    return result
  }
  if (typeof result === 'object' && result !== null) {
    const data = (result as { data?: unknown }).data
    if (isUint8Array(data)) {
      return data
    }
  }
  throw new Error('引擎返回了无法识别的文件内容格式')
}

function normalizeEntryPath(rawPath: string): string {
  const unified = rawPath.replace(/\\/g, '/')
  return unified.replace(/^\.\//, '').replace(/^\/+/, '').replace(/\/+$/, '')
}

function hiddenByPath(path: string): boolean {
  return path.split('/').some((segment) => HIDDEN_SEGMENTS.has(segment))
}

function toEntryViews(entries: readonly EngineFileEntry[]): FileEntryView[] {
  return entries
    .map((entry) => {
      const path = normalizeEntryPath(entry.path)
      const name = path.split('/').pop() ?? path
      return { path, name, type: entry.type } satisfies FileEntryView
    })
    .filter((entry) => entry.path.length > 0 && !hiddenByPath(entry.path))
}

function compareEntries(a: FileEntryView, b: FileEntryView): number {
  if (a.type !== b.type) {
    return a.type === 'directory' ? -1 : 1
  }
  return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
}

function fileBaseName(path: string): string {
  const segments = path.split('/')
  return segments[segments.length - 1] ?? path
}

async function defaultCreateClient(connection: ChatConnectionInfo): Promise<EngineFileClient> {
  const { OpenCode } = await import('@opencode/client')
  return OpenCode.make({
    baseUrl: connection.baseUrl,
    headers: connection.headers
  }) as unknown as EngineFileClient
}

/**
 * 目录判定（P3 探针 2.4.3 实测）：read 对目录与不存在文件均抛 FileNotFoundError；
 * list(同路径) 对目录成功、对文件/不存在抛 Directory not found → 可区分（仅错误路径多一次请求）。
 */
async function pathIsDirectory(
  client: EngineFileClient,
  rootDir: string,
  path: string
): Promise<boolean> {
  try {
    await client.file.list({ location: { directory: rootDir }, path })
    return true
  } catch {
    return false
  }
}

export function createEngineFileBackend(options: EngineFileBackendOptions): FileBackend {
  const createClient = options.createClient ?? defaultCreateClient

  async function getClient(): Promise<EngineFileClient> {
    let connection: ChatConnectionInfo
    try {
      connection = await options.getConnection()
    } catch (error) {
      throw unavailable('引擎连接不可用，请稍后重试', describe(error))
    }
    try {
      return await createClient(connection)
    } catch (error) {
      throw unavailable('引擎文件客户端初始化失败', describe(error))
    }
  }

  return {
    async list({ rootDir, directory }): Promise<FileListResult> {
      const client = await getClient()
      let response: { data: EngineFileEntry[] }
      try {
        response = await client.file.list({
          location: { directory: rootDir },
          ...(directory === '' ? {} : { path: directory })
        })
      } catch (error) {
        throw mapEngineFileError(error)
      }
      const entries = toEntryViews(response.data ?? []).sort(compareEntries)
      return { directory, entries }
    },

    async find({ rootDir, query, limit }): Promise<FileFindResult> {
      const client = await getClient()
      let response: { data: EngineFileEntry[] }
      try {
        // 多取 1 条判定 truncated（引擎按 limit 截断；P2 探针验证上限语义）
        // T030：限定 type='file'，与本地后端（仅返回文件）语义对齐；US3 结果均可打开预览
        response = await client.file.find({
          location: { directory: rootDir },
          query,
          type: 'file',
          limit: limit + 1
        })
      } catch (error) {
        throw mapEngineFileError(error)
      }
      // T030 防御：即便引擎忽略 type/返回目录条目，也仅保留文件；truncated 以过滤后条目计算
      const all = toEntryViews(response.data ?? []).filter((entry) => entry.type === 'file')
      const truncated = all.length > limit
      return { query, entries: all.slice(0, limit), truncated }
    },

    async read({ rootDir, path }): Promise<FilePreviewView> {
      const client = await getClient()
      let raw: Uint8Array
      try {
        raw = toBytes(await client.file.read({ location: { directory: rootDir }, path }))
      } catch (error) {
        const mapped = mapEngineFileError(error)
        // P3 探针：引擎 read 对目录返回 FileNotFoundError；用 list 探测区分目录与不存在
        if (mapped.code === 'FILE_NOT_FOUND' && (await pathIsDirectory(client, rootDir, path))) {
          throw unsupported('读取目录不受支持', mapped.detail)
        }
        throw mapped
      }

      const name = fileBaseName(path)
      const size = null
      const modifiedAt = null
      const mime = detectImageMime(raw.subarray(0, 12))

      if (mime !== null) {
        if (raw.byteLength > FILE_IMAGE_PREVIEW_MAX_BYTES) {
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
        return { path, name, kind: 'image', size, modifiedAt, mime, bytes: raw }
      }

      if (isLikelyBinary(raw)) {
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

      const preview = buildTextPreview(raw)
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
    }
  }
}
