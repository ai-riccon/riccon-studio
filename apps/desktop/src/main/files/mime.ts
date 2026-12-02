import { FILE_TEXT_PREVIEW_MAX_BYTES, type FileImageMime } from '@riccon/shared'

/**
 * 004 MIME/二进制/截断工具（research R3/R4）：
 * - 按 magic bytes 识别 png/jpeg/gif/webp（不信任扩展名）
 * - 首 8KB 含 NUL 或 UTF-8 解码失败 → 二进制
 * - 文本预览按 256KB 截断；截断不得破坏多字节序列（不产生替换字符）
 */

/** 二进制探测窗口（首 8KB，research R3）。 */
export const BINARY_PROBE_BYTES = 8 * 1024

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const
const JPEG_SIGNATURE = [0xff, 0xd8, 0xff] as const
const GIF87A_SIGNATURE = [0x47, 0x49, 0x46, 0x38, 0x37, 0x61] as const // GIF87a
const GIF89A_SIGNATURE = [0x47, 0x49, 0x46, 0x38, 0x39, 0x61] as const // GIF89a
const RIFF_SIGNATURE = [0x52, 0x49, 0x46, 0x46] as const // RIFF
const WEBP_SIGNATURE = [0x57, 0x45, 0x42, 0x50] as const // WEBP

function startsWith(bytes: Uint8Array, signature: readonly number[]): boolean {
  if (bytes.byteLength < signature.length) {
    return false
  }
  return signature.every((byte, index) => bytes[index] === byte)
}

/** magic bytes → 支持的图片 MIME；非 png/jpeg/gif/webp 返回 null。 */
export function detectImageMime(bytes: Uint8Array): FileImageMime | null {
  if (startsWith(bytes, PNG_SIGNATURE)) {
    return 'image/png'
  }
  if (startsWith(bytes, JPEG_SIGNATURE)) {
    return 'image/jpeg'
  }
  if (startsWith(bytes, GIF87A_SIGNATURE) || startsWith(bytes, GIF89A_SIGNATURE)) {
    return 'image/gif'
  }
  if (startsWith(bytes, RIFF_SIGNATURE) && startsWith(bytes.subarray(8), WEBP_SIGNATURE)) {
    return 'image/webp'
  }
  return null
}

const EXTENSION_MIME_HINTS: Readonly<Record<string, string>> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
  pdf: 'application/pdf',
  zip: 'application/zip',
  gz: 'application/gzip',
  tar: 'application/x-tar',
  '7z': 'application/x-7z-compressed',
  rar: 'application/vnd.rar',
  exe: 'application/octet-stream',
  dll: 'application/octet-stream',
  wasm: 'application/wasm',
  mp4: 'video/mp4',
  mp3: 'audio/mpeg',
  woff: 'font/woff',
  woff2: 'font/woff2'
}

/** 由文件名扩展名推断 MIME 提示（data-model §FilePreviewView mimeHint；未知返回 null）。 */
export function inferMimeHint(fileName: string): string | null {
  const dot = fileName.lastIndexOf('.')
  if (dot < 0 || dot === fileName.length - 1) {
    return null
  }
  const extension = fileName.slice(dot + 1).toLowerCase()
  return EXTENSION_MIME_HINTS[extension] ?? null
}

/** 首 8KB 含 NUL 或 UTF-8 解码失败 → 二进制。 */
export function isLikelyBinary(bytes: Uint8Array): boolean {
  const probe = bytes.subarray(0, BINARY_PROBE_BYTES)
  if (probe.includes(0)) {
    return true
  }
  // 内容在探测窗口内结束 → 完整解码（尾部半序列算非法）；
  // 窗口被截断（内容更长）→ stream 模式挂起尾部多字节序列（不是非法编码）
  const complete = bytes.byteLength <= BINARY_PROBE_BYTES
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(probe, { stream: !complete })
    return false
  } catch {
    return true
  }
}

export interface TextPreviewPayload {
  text: string
  truncated: boolean
  encoding: 'utf-8'
}

export interface TextPreviewOptions {
  /** 字节是否已读到文件末尾（本地 stat 预检后按上限读取时传 false；默认 true） */
  complete?: boolean
  /** 截断上限（默认 FILE_TEXT_PREVIEW_MAX_BYTES = 256KB） */
  limitBytes?: number
}

/**
 * 生成文本预览载荷（data-model §FilePreviewView text 分支）：
 * - 超出上限或未读完 → truncated=true，text 至多解码 limitBytes 字节
 * - 截断处的多字节序列挂起（stream 模式），不产生替换字符
 */
export function buildTextPreview(
  bytes: Uint8Array,
  options: TextPreviewOptions = {}
): TextPreviewPayload {
  const limitBytes = options.limitBytes ?? FILE_TEXT_PREVIEW_MAX_BYTES
  const truncated = options.complete === false || bytes.byteLength > limitBytes
  const slice = bytes.byteLength > limitBytes ? bytes.subarray(0, limitBytes) : bytes
  const text = new TextDecoder('utf-8').decode(slice, { stream: truncated })
  return { text, truncated, encoding: 'utf-8' }
}
