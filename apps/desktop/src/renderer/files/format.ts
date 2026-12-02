/**
 * 004/005 文件面板渲染工具：
 * - formatBytes：字节数 → 人类可读（B/KB/MB/GB；null → '—'，外部模式无大小）
 * - splitPathSegments：POSIX/反斜杠路径 → 面包屑段
 * - joinAbsolutePath：复制路径 = 工作空间绝对路径 + 相对路径（renderer 无 Node path，按分隔符风格组合）
 * - 005 T021：detectLanguage/detectEol/previewStatusMeta（data-model §4.4 预览状态栏派生字段）
 * 纯函数，无 React 依赖。
 */

import type { FilePreviewView } from '@riccon/shared'

/** 字节数 → 人类可读；null/非法 → '—'。 */
export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) {
    return '—'
  }
  if (bytes < 1024) {
    return `${Math.round(bytes)} B`
  }
  const units = ['KB', 'MB', 'GB', 'TB'] as const
  let value = bytes / 1024
  let unitIndex = 0
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024
    unitIndex += 1
  }
  const formatted =
    value >= 10 ? String(Math.round(value)) : value.toFixed(1).replace(/\.0$/, '')
  return `${formatted} ${units[unitIndex]}`
}

/** 路径 → 段（兼容 POSIX '/' 与反斜杠；忽略空段与首尾分隔符）。 */
export function splitPathSegments(path: string): string[] {
  return path
    .replace(/\\/g, '/')
    .split('/')
    .filter((segment) => segment.length > 0 && segment !== '.')
}

/** 文件名（路径末段）；空路径返回 ''。 */
export function fileNameOf(path: string): string {
  const segments = splitPathSegments(path)
  return segments[segments.length - 1] ?? ''
}

/**
 * 复制路径组合：工作空间绝对路径 + 相对路径。
 * 目录风格含反斜杠（Windows）→ 使用 '\\'；否则 '/'。相对路径先规范化为 POSIX 段。
 */
export function joinAbsolutePath(directory: string, relativePath: string): string {
  const relative = splitPathSegments(relativePath).join('/')
  const trimmedDirectory = directory.replace(/[\\/]+$/, '')
  if (trimmedDirectory.length === 0) {
    return relative
  }
  const useBackslash = trimmedDirectory.includes('\\') && !trimmedDirectory.includes('/')
  if (relative.length === 0) {
    return trimmedDirectory
  }
  const displayRelative = useBackslash ? relative.replace(/\//g, '\\') : relative
  return `${trimmedDirectory}${useBackslash ? '\\' : '/'}${displayRelative}`
}

/* ------------------------------------------------------------------ */
/* 005 T021：预览状态栏派生（data-model §4.4 PreviewStatusMeta）        */
/* ------------------------------------------------------------------ */

export interface PreviewStatusMeta {
  /** 文本：语言显示名（按扩展名；未知=纯文本）；非文本：MIME/类型。 */
  language: string
  /** 文本固定 UTF-8；图片/二进制/超限不显示编码 → null。 */
  encoding: 'UTF-8' | null
  /** 文本首个换行判定（无换行=LF）；非文本不显示 → null。 */
  eol: 'LF' | 'CRLF' | null
  /** 只读预览固定 true。 */
  readOnly: true
}

const LANGUAGE_BY_EXTENSION: Record<string, string> = {
  ts: 'TypeScript',
  tsx: 'TypeScript',
  mts: 'TypeScript',
  cts: 'TypeScript',
  js: 'JavaScript',
  jsx: 'JavaScript',
  mjs: 'JavaScript',
  cjs: 'JavaScript',
  json: 'JSON',
  jsonc: 'JSON',
  md: 'Markdown',
  mdx: 'Markdown',
  css: 'CSS',
  scss: 'SCSS',
  less: 'Less',
  html: 'HTML',
  htm: 'HTML',
  vue: 'Vue',
  py: 'Python',
  sh: 'Shell',
  bash: 'Shell',
  ps1: 'PowerShell',
  yml: 'YAML',
  yaml: 'YAML',
  xml: 'XML',
  sql: 'SQL',
  java: 'Java',
  kt: 'Kotlin',
  go: 'Go',
  rs: 'Rust',
  c: 'C',
  h: 'C',
  cpp: 'C++',
  hpp: 'C++',
  cs: 'C#',
  rb: 'Ruby',
  php: 'PHP',
  toml: 'TOML',
  ini: 'INI',
  txt: '纯文本'
}

/** 扩展名 → 语言显示名；未知/无扩展名 → 纯文本（data-model §4.4）。 */
export function detectLanguage(path: string): string {
  const name = fileNameOf(path).toLowerCase()
  const dot = name.lastIndexOf('.')
  const extension = dot >= 0 ? name.slice(dot + 1) : ''
  return LANGUAGE_BY_EXTENSION[extension] ?? '纯文本'
}

/** 首个换行判定（CRLF/LF）；无换行=LF。 */
export function detectEol(text: string): 'LF' | 'CRLF' {
  const index = text.indexOf('\n')
  if (index > 0 && text.charAt(index - 1) === '\r') {
    return 'CRLF'
  }
  return 'LF'
}

/** 预览状态栏字段：文本（语言/UTF-8/EOL/只读）；图片/二进制/超限（类型/只读）。 */
export function previewStatusMeta(preview: FilePreviewView): PreviewStatusMeta {
  if (preview.kind === 'text') {
    return {
      language: detectLanguage(preview.path),
      encoding: 'UTF-8',
      eol: detectEol(preview.text),
      readOnly: true
    }
  }
  if (preview.kind === 'image') {
    return { language: preview.mime, encoding: null, eol: null, readOnly: true }
  }
  return {
    language: preview.mimeHint ?? '二进制',
    encoding: null,
    eol: null,
    readOnly: true
  }
}
