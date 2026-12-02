/**
 * 004 文件面板渲染工具（T010）：
 * - formatBytes：字节数 → 人类可读（B/KB/MB/GB；null → '—'，外部模式无大小）
 * - splitPathSegments：POSIX/反斜杠路径 → 面包屑段
 * - joinAbsolutePath：复制路径 = 工作空间绝对路径 + 相对路径（renderer 无 Node path，按分隔符风格组合）
 * 纯函数，无 React 依赖。
 */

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
