import { mkdir, mkdtemp, realpath, rm, symlink, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { RError } from '@riccon/shared'
import {
  assertRealPathWithinRoot,
  isPathInsideOrEqual,
  normalizeWorkspacePath,
  resolveWorkspacePath
} from '../path'

/**
 * T003 路径守卫（research R5 / contracts §输入校验）：
 * 绝对路径/盘符/UNC/'..' 拒绝；根内校验；realpath 逃逸（junction）拒绝。
 */

function caught(fn: () => unknown): RError {
  try {
    fn()
  } catch (error) {
    return error as RError
  }
  throw new Error('expected function to throw')
}

async function caughtAsync(fn: () => Promise<unknown>): Promise<RError> {
  try {
    await fn()
  } catch (error) {
    return error as RError
  }
  throw new Error('expected promise to reject')
}

describe('normalizeWorkspacePath', () => {
  it('normalizes POSIX/backslash relative paths and collapses dot segments', () => {
    expect(normalizeWorkspacePath('src/main.ts')).toBe('src/main.ts')
    expect(normalizeWorkspacePath('src\\main.ts')).toBe('src/main.ts')
    expect(normalizeWorkspacePath('./src//nested/./file.ts')).toBe('src/nested/file.ts')
    expect(normalizeWorkspacePath('dir/')).toBe('dir')
    expect(normalizeWorkspacePath('..hidden/file')).toBe('..hidden/file')
  })

  it('treats empty string and dot as workspace root', () => {
    expect(normalizeWorkspacePath('')).toBe('')
    expect(normalizeWorkspacePath('.')).toBe('')
  })

  it('rejects absolute paths, drive letters and UNC with FILE_PATH_DENIED', () => {
    const absolutePaths = [
      '/etc/passwd',
      'C:/Windows/win.ini',
      'C:\\Windows\\win.ini',
      'c:relative',
      '\\\\server\\share\\secret.txt',
      '//server/share/secret.txt'
    ]
    for (const candidate of absolutePaths) {
      expect(caught(() => normalizeWorkspacePath(candidate)).code).toBe('FILE_PATH_DENIED')
    }
  })

  it('rejects parent traversal segments with FILE_PATH_DENIED', () => {
    for (const candidate of ['..', '../etc/passwd', 'a/../b', 'a/b/..', 'a/..\\b']) {
      expect(caught(() => normalizeWorkspacePath(candidate)).code).toBe('FILE_PATH_DENIED')
    }
  })

  it('rejects non-string input and NUL characters with FILE_INVALID_INPUT', () => {
    for (const candidate of [null, undefined, 42, {}, ['a']]) {
      expect(caught(() => normalizeWorkspacePath(candidate)).code).toBe('FILE_INVALID_INPUT')
    }
    expect(caught(() => normalizeWorkspacePath('a\u0000b')).code).toBe('FILE_INVALID_INPUT')
  })

  it('rejects empty target paths when root is not allowed', () => {
    expect(caught(() => normalizeWorkspacePath('', { allowRoot: false })).code).toBe(
      'FILE_INVALID_INPUT'
    )
    expect(caught(() => normalizeWorkspacePath('.', { allowRoot: false })).code).toBe(
      'FILE_INVALID_INPUT'
    )
  })
})

describe('resolveWorkspacePath', () => {
  it('resolves relative paths inside the workspace root', () => {
    const root = resolve('/tmp/ws-root')
    expect(resolveWorkspacePath(root, 'src/main.ts')).toBe(resolve(root, 'src', 'main.ts'))
    expect(resolveWorkspacePath(root, 'src\\main.ts')).toBe(resolve(root, 'src', 'main.ts'))
    expect(resolveWorkspacePath(root, '')).toBe(resolve(root))
  })

  it('rejects traversal before touching the filesystem', () => {
    const root = resolve('/tmp/ws-root')
    expect(caught(() => resolveWorkspacePath(root, '../outside.txt')).code).toBe(
      'FILE_PATH_DENIED'
    )
    expect(caught(() => resolveWorkspacePath(root, '/etc/passwd')).code).toBe(
      'FILE_PATH_DENIED'
    )
  })

  it('rejects an empty workspace root', () => {
    expect(caught(() => resolveWorkspacePath('', 'src/main.ts')).code).toBe('FILE_INVALID_INPUT')
  })
})

describe('isPathInsideOrEqual', () => {
  it('accepts root itself and descendants, rejects siblings', () => {
    const root = resolve('/tmp/ws-root')
    expect(isPathInsideOrEqual(root, root)).toBe(true)
    expect(isPathInsideOrEqual(root, resolve(root, 'src', 'main.ts'))).toBe(true)
    expect(isPathInsideOrEqual(root, resolve(root, '..', 'other'))).toBe(false)
    expect(isPathInsideOrEqual(root, resolve(root, '..', 'ws-root-evil'))).toBe(false)
  })
})

describe('assertRealPathWithinRoot (realpath escape guard)', () => {
  let base: string
  let root: string
  let outside: string
  let junction: string

  beforeAll(async () => {
    base = await mkdtemp(join(tmpdir(), 'riccon-files-path-'))
    root = join(base, 'root')
    outside = join(base, 'outside')
    await mkdir(root, { recursive: true })
    await mkdir(outside, { recursive: true })
    await writeFile(join(root, 'inside.txt'), 'inside', 'utf8')
    await writeFile(join(outside, 'secret.txt'), 'secret', 'utf8')
    junction = join(root, 'link')
    // Windows 目录 junction 无需管理员权限；指向根外目录以模拟符号链接逃逸
    await symlink(outside, junction, 'junction')
  })

  afterAll(async () => {
    await unlink(junction).catch(() => undefined)
    await rm(base, { recursive: true, force: true })
  })

  it('returns the real path for targets inside the root', async () => {
    const target = join(root, 'inside.txt')
    await expect(assertRealPathWithinRoot(root, target)).resolves.toBe(await realpath(target))
  })

  it('rejects non-existent targets with FILE_NOT_FOUND', async () => {
    const error = await caughtAsync(() =>
      assertRealPathWithinRoot(root, join(root, 'missing.txt'))
    )
    expect(error.code).toBe('FILE_NOT_FOUND')
  })

  it('rejects junction escapes to outside the root with FILE_PATH_DENIED', async () => {
    const error = await caughtAsync(() =>
      assertRealPathWithinRoot(root, join(junction, 'secret.txt'))
    )
    expect(error.code).toBe('FILE_PATH_DENIED')
  })

  it('rejects a missing workspace root with FILE_NOT_FOUND', async () => {
    const error = await caughtAsync(() =>
      assertRealPathWithinRoot(join(base, 'nope'), join(base, 'nope', 'x.txt'))
    )
    expect(error.code).toBe('FILE_NOT_FOUND')
  })
})
