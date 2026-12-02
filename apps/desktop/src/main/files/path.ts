import { realpath } from 'node:fs/promises'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import type { RError } from '@riccon/shared'

/**
 * 004 路径守卫（data-model §FileTarget；contracts/ipc-contract.md §输入校验；research R5）：
 * - 工作空间相对路径（POSIX 分隔符）；拒绝绝对路径/盘符/UNC/'..' 段（FILE_PATH_DENIED）
 * - resolve(root, rel) 必须位于根内；本地后端 realpath 复核（符号链接逃逸拒绝）
 * - 纯校验，不读取/不写入文件内容；错误以 RError 形态抛出，由 IPC 层原样透传
 */

const DRIVE_PREFIX = /^[a-zA-Z]:/
const NUL_CHAR = '\u0000'

function denied(message: string, detail?: string): RError {
  return { code: 'FILE_PATH_DENIED', message, ...(detail !== undefined ? { detail } : {}) }
}

function invalid(message: string, detail?: string): RError {
  return { code: 'FILE_INVALID_INPUT', message, ...(detail !== undefined ? { detail } : {}) }
}

function notFound(message: string, detail?: string): RError {
  return { code: 'FILE_NOT_FOUND', message, ...(detail !== undefined ? { detail } : {}) }
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function isEnoent(error: unknown): boolean {
  return (error as NodeJS.ErrnoException | null)?.code === 'ENOENT'
}

/**
 * 规范化工作空间相对路径（POSIX）：
 * - 反斜杠统一为 '/'；空段与 '.' 段剔除；空字符串/'.' 表示根（`''`）
 * - 拒绝非字符串/NUL（FILE_INVALID_INPUT）与绝对路径/盘符/UNC/'..'（FILE_PATH_DENIED）
 * - `allowRoot: false` 时（文件目标）拒绝空路径
 */
export function normalizeWorkspacePath(
  raw: unknown,
  options: { allowRoot?: boolean } = {}
): string {
  if (typeof raw !== 'string') {
    throw invalid('路径无效')
  }
  if (raw.includes(NUL_CHAR)) {
    throw invalid('路径包含非法字符')
  }
  const unified = raw.replace(/\\/g, '/')
  if (isAbsolute(unified) || DRIVE_PREFIX.test(unified) || unified.startsWith('//')) {
    throw denied('拒绝访问绝对路径', raw)
  }
  const segments: string[] = []
  for (const segment of unified.split('/')) {
    if (segment === '' || segment === '.') {
      continue
    }
    if (segment === '..') {
      throw denied('拒绝访问工作空间之外的路径', raw)
    }
    segments.push(segment)
  }
  const normalized = segments.join('/')
  if (normalized === '' && options.allowRoot === false) {
    throw invalid('路径不能为空')
  }
  return normalized
}

/** root 与 target 的包含关系（允许相等；跨盘/越界为 false）。 */
export function isPathInsideOrEqual(rootDir: string, targetPath: string): boolean {
  const relativePath = relative(resolve(rootDir), resolve(targetPath))
  if (relativePath === '') {
    return true
  }
  if (relativePath === '..' || relativePath.startsWith(`..${sep}`)) {
    return false
  }
  return !isAbsolute(relativePath)
}

/**
 * 相对路径 → 根内绝对路径（resolve 后复核包含关系，防极端输入绕过规范化）。
 * @throws RError FILE_INVALID_INPUT/FILE_PATH_DENIED
 */
export function resolveWorkspacePath(rootDir: string, relativePath: string): string {
  if (typeof rootDir !== 'string' || rootDir.length === 0) {
    throw invalid('工作空间路径无效')
  }
  const normalized = normalizeWorkspacePath(relativePath)
  const rootAbs = resolve(rootDir)
  const absolute = normalized === '' ? rootAbs : resolve(rootAbs, ...normalized.split('/'))
  if (!isPathInsideOrEqual(rootAbs, absolute)) {
    throw denied('拒绝访问工作空间之外的路径', relativePath)
  }
  return absolute
}

/**
 * realpath 复核：解析根与目标的真实路径后再次校验包含关系（符号链接/junction 逃逸拒绝）。
 * @returns 目标的真实路径
 * @throws RError FILE_NOT_FOUND（根/目标不存在）或 FILE_PATH_DENIED（逃逸/无法验证）
 */
export async function assertRealPathWithinRoot(
  rootDir: string,
  absolutePath: string
): Promise<string> {
  let rootReal: string
  try {
    rootReal = await realpath(rootDir)
  } catch (error) {
    if (isEnoent(error)) {
      throw notFound('工作空间不存在', describe(error))
    }
    throw denied('工作空间不可用', describe(error))
  }

  let targetReal: string
  try {
    targetReal = await realpath(absolutePath)
  } catch (error) {
    if (isEnoent(error)) {
      throw notFound('文件或目录不存在', describe(error))
    }
    throw denied('无法验证目标路径', describe(error))
  }

  if (!isPathInsideOrEqual(rootReal, targetReal)) {
    throw denied('拒绝访问工作空间之外的路径', targetReal)
  }
  return targetReal
}
