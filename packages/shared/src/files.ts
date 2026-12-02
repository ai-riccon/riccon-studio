/**
 * 004 工作区文件面板共享契约（唯一来源：specs/004-workspace-file-panel/data-model.md §1/§2）。
 * 纯类型与常量，零运行时依赖；main / preload / renderer 三方共享。
 * 约定：路径一律为工作空间内相对路径（POSIX 分隔符），main 负责规范化与边界校验。
 */

import type { RErrorCode } from './engine'

export type FileEntryType = 'file' | 'directory'

/** 单层目录条目（data-model §FileEntryView）。 */
export interface FileEntryView {
  /** 工作空间内相对路径（非空；不得为绝对路径） */
  path: string
  /** 展示名（路径末段） */
  name: string
  type: FileEntryType
}

/** 单层目录列表（data-model §FileListResult）。 */
export interface FileListResult {
  /** 请求的目录相对路径（根为 ''） */
  directory: string
  /** 单层条目；已排序/过滤 */
  entries: FileEntryView[]
}

/** 文件名搜索结果（data-model §FileFindResult）。 */
export interface FileFindResult {
  /** 原始查询（≥1 字符） */
  query: string
  /** 文件名匹配；≤FILE_FIND_MAX_RESULTS；已过滤 .git/node_modules */
  entries: FileEntryView[]
  /** 是否超过上限被截断（true 时 UI 显示提示） */
  truncated: boolean
}

/** 文件操作目标（data-model §FileTarget）。 */
export interface FileTarget {
  /** 活动工作空间绝对路径（main 复核等于 active canonical） */
  directory: string
  /** 工作空间内相对路径 */
  path: string
}

/** 本地文件操作输入（data-model §FileActionInput；仅本地模式）。 */
export interface FileActionInput extends FileTarget {
  action: 'reveal' | 'open'
}

export type FileImageMime = 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp'

interface FilePreviewBase {
  /** 文件相对路径 */
  path: string
  /** 文件名 */
  name: string
  /** 字节数；外部模式为 null */
  size: number | null
  /** epoch ms；外部模式为 null */
  modifiedAt: number | null
}

/** 文本预览（kind='text'）。 */
export interface FileTextPreview extends FilePreviewBase {
  kind: 'text'
  /** 已解码文本（至多 FILE_TEXT_PREVIEW_MAX_BYTES） */
  text: string
  /** 是否截断 */
  truncated: boolean
  encoding: 'utf-8'
}

/** 图片预览（kind='image'）。 */
export interface FileImagePreview extends FilePreviewBase {
  kind: 'image'
  /** magic bytes 识别 */
  mime: FileImageMime
  /** 原始字节（≤FILE_IMAGE_PREVIEW_MAX_BYTES） */
  bytes: Uint8Array
}

/** 不可预览（kind='binary' | 'too-large'）。 */
export interface FileUnavailablePreview extends FilePreviewBase {
  kind: 'binary' | 'too-large'
  /** 用户可读说明（如「二进制文件」「图片超过 10MB」） */
  reason: string
  /** 由扩展名推断的提示（可选） */
  mimeHint: string | null
}

/** 预览判别联合（data-model §FilePreviewView）。 */
export type FilePreviewView = FileTextPreview | FileImagePreview | FileUnavailablePreview

/**
 * 文件错误码（data-model §2；RError.code 取值）。
 * 超限预览为成功载荷 kind='too-large'，不是错误。
 */
export const FILE_ERROR_CODES = [
  'FILE_INVALID_INPUT',
  'FILE_PATH_DENIED',
  'FILE_NOT_FOUND',
  'FILE_UNSUPPORTED',
  'FILE_ENGINE_UNAVAILABLE'
] as const

export type FileErrorCode = (typeof FILE_ERROR_CODES)[number]

/** 文本预览上限（256KB，data-model §FilePreviewView 校验）。 */
export const FILE_TEXT_PREVIEW_MAX_BYTES = 256 * 1024
/** 图片预览上限（10MB，data-model §FilePreviewView 校验）。 */
export const FILE_IMAGE_PREVIEW_MAX_BYTES = 10 * 1024 * 1024
/** 文件名搜索结果上限（data-model §FileFindResult）。 */
export const FILE_FIND_MAX_RESULTS = 50

type AssertNever<T extends never> = T

/** 编译期断言：文件错误码全部属于 RErrorCode（engine.ts）。 */
export type AssertFileErrorCodesAreRErrorCodes = AssertNever<
  Exclude<FileErrorCode, RErrorCode>
>
