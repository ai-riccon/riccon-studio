import { mkdir, mkdtemp, rm, symlink, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  FILE_IMAGE_PREVIEW_MAX_BYTES,
  FILE_TEXT_PREVIEW_MAX_BYTES,
  type RError
} from '@riccon/shared'
import { createLocalFileBackend } from '../local-backend'

/**
 * T005 本地 fs 后端（research R1–R4；data-model §1）：
 * 过滤/排序、懒加载单层、递归文件名搜索与 truncated、截断/图片/二进制/超限映射、
 * realpath 逃逸拒绝、读取目录 FILE_UNSUPPORTED。
 */

const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])

async function caught(promise: Promise<unknown>): Promise<RError> {
  try {
    await promise
  } catch (error) {
    return error as RError
  }
  throw new Error('expected promise to reject')
}

describe('local file backend', () => {
  let base: string
  let root: string
  let outside: string
  let junction: string
  let largeText: Buffer
  const backend = createLocalFileBackend()

  beforeAll(async () => {
    base = await mkdtemp(join(tmpdir(), 'riccon-files-local-'))
    root = join(base, 'root')
    outside = join(base, 'outside')
    await mkdir(join(root, 'a', 'b'), { recursive: true })
    await mkdir(join(root, 'src'), { recursive: true })
    await mkdir(join(root, '.git'), { recursive: true })
    await mkdir(join(root, 'node_modules', 'pkg'), { recursive: true })
    await mkdir(outside, { recursive: true })

    await writeFile(join(root, 'a', 'b', 'c.txt'), 'deep', 'utf8')
    await writeFile(join(root, 'src', 'match-ONE.ts'), 'one', 'utf8')
    await writeFile(join(root, 'src', 'match-two.ts'), 'two', 'utf8')
    await writeFile(join(root, 'README.md'), '# readme', 'utf8')
    await writeFile(join(root, 'empty.txt'), '', 'utf8')
    largeText = Buffer.alloc(FILE_TEXT_PREVIEW_MAX_BYTES + 64 * 1024, 0x61)
    await writeFile(join(root, 'large.txt'), largeText)
    await writeFile(join(root, 'image.png'), PNG_BYTES)
    await writeFile(join(root, 'tool.exe'), Buffer.from([0x4d, 0x5a, 0x00, 0x01, 0x02]))
    const hugePng = Buffer.alloc(FILE_IMAGE_PREVIEW_MAX_BYTES + 1, 0x61)
    PNG_BYTES.copy(hugePng, 0)
    await writeFile(join(root, 'huge.png'), hugePng)
    await writeFile(join(root, '.git', 'config'), 'gitdir', 'utf8')
    await writeFile(join(root, 'node_modules', 'pkg', 'index.js'), 'module', 'utf8')
    await writeFile(join(outside, 'secret.txt'), 'secret', 'utf8')
    junction = join(root, 'link')
    await symlink(outside, junction, 'junction')
  })

  afterAll(async () => {
    await unlink(junction).catch(() => undefined)
    await rm(base, { recursive: true, force: true })
  })

  it('lists a single level with hidden filtering and directory-first sorting', async () => {
    const result = await backend.list({ rootDir: root, directory: '' })
    expect(result.directory).toBe('')
    expect(result.entries.map((entry) => [entry.name, entry.type])).toEqual([
      ['a', 'directory'],
      ['src', 'directory'],
      ['empty.txt', 'file'],
      ['huge.png', 'file'],
      ['image.png', 'file'],
      ['large.txt', 'file'],
      ['README.md', 'file'],
      ['tool.exe', 'file']
    ])
    expect(result.entries[0]?.path).toBe('a')
  })

  it('lists nested directories with POSIX relative paths', async () => {
    const nested = await backend.list({ rootDir: root, directory: 'a' })
    expect(nested.entries.map((entry) => entry.path)).toEqual(['a/b'])
    const deep = await backend.list({ rootDir: root, directory: 'a/b' })
    expect(deep.entries).toEqual([{ path: 'a/b/c.txt', name: 'c.txt', type: 'file' }])
  })

  it('maps list failures: missing directory and file target → FILE_NOT_FOUND', async () => {
    expect((await caught(backend.list({ rootDir: root, directory: 'nope' }))).code).toBe(
      'FILE_NOT_FOUND'
    )
    expect((await caught(backend.list({ rootDir: root, directory: 'README.md' }))).code).toBe(
      'FILE_NOT_FOUND'
    )
  })

  it('reads text previews with size/mtime and truncation metadata', async () => {
    const readme = await backend.read({ rootDir: root, path: 'README.md' })
    expect(readme.kind).toBe('text')
    if (readme.kind === 'text') {
      expect(readme.text).toBe('# readme')
      expect(readme.truncated).toBe(false)
      expect(readme.encoding).toBe('utf-8')
    }
    expect(readme.size).toBe(Buffer.byteLength('# readme'))
    expect(typeof readme.modifiedAt).toBe('number')

    const empty = await backend.read({ rootDir: root, path: 'empty.txt' })
    expect(empty.kind).toBe('text')
    if (empty.kind === 'text') {
      expect(empty.text).toBe('')
      expect(empty.truncated).toBe(false)
    }

    const large = await backend.read({ rootDir: root, path: 'large.txt' })
    expect(large.kind).toBe('text')
    if (large.kind === 'text') {
      expect(large.truncated).toBe(true)
      expect(large.text.length).toBe(FILE_TEXT_PREVIEW_MAX_BYTES)
    }
    expect(large.size).toBe(largeText.byteLength)
  })

  it('reads image previews by magic bytes and rejects oversized images', async () => {
    const image = await backend.read({ rootDir: root, path: 'image.png' })
    expect(image.kind).toBe('image')
    if (image.kind === 'image') {
      expect(image.mime).toBe('image/png')
      expect(Buffer.from(image.bytes).equals(PNG_BYTES)).toBe(true)
    }

    const huge = await backend.read({ rootDir: root, path: 'huge.png' })
    expect(huge.kind).toBe('too-large')
    if (huge.kind === 'too-large') {
      expect(huge.reason).toContain('10MB')
      expect(huge.mimeHint).toBe('image/png')
    }
    expect(huge.size).toBe(FILE_IMAGE_PREVIEW_MAX_BYTES + 1)
  })

  it('detects binary previews with an extension-based mime hint', async () => {
    const binary = await backend.read({ rootDir: root, path: 'tool.exe' })
    expect(binary.kind).toBe('binary')
    if (binary.kind === 'binary') {
      expect(binary.reason).toContain('二进制')
      expect(binary.mimeHint).toBe('application/octet-stream')
    }
  })

  it('maps read failures: directory → FILE_UNSUPPORTED, missing → FILE_NOT_FOUND', async () => {
    expect((await caught(backend.read({ rootDir: root, path: 'a' }))).code).toBe(
      'FILE_UNSUPPORTED'
    )
    expect((await caught(backend.read({ rootDir: root, path: 'missing.txt' }))).code).toBe(
      'FILE_NOT_FOUND'
    )
    expect((await caught(backend.read({ rootDir: root, path: '../outside/secret.txt' }))).code).toBe(
      'FILE_PATH_DENIED'
    )
    expect((await caught(backend.read({ rootDir: root, path: 'link/secret.txt' }))).code).toBe(
      'FILE_PATH_DENIED'
    )
  })

  it('finds by file name case-insensitively, skipping hidden trees and symlinks', async () => {
    const result = await backend.find({ rootDir: root, query: 'match', limit: 50 })
    expect(result.entries.map((entry) => entry.path)).toEqual([
      'src/match-ONE.ts',
      'src/match-two.ts'
    ])
    expect(result.truncated).toBe(false)

    const upper = await backend.find({ rootDir: root, query: 'MATCH', limit: 50 })
    expect(upper.entries).toHaveLength(2)

    expect((await backend.find({ rootDir: root, query: 'config', limit: 50 })).entries).toEqual([])
    expect((await backend.find({ rootDir: root, query: 'index', limit: 50 })).entries).toEqual([])
    expect((await backend.find({ rootDir: root, query: 'nomatch', limit: 50 })).entries).toEqual([])
  })

  it('marks truncated when matches exceed the limit', async () => {
    const limited = await backend.find({ rootDir: root, query: 'match', limit: 1 })
    expect(limited.entries).toHaveLength(1)
    expect(limited.truncated).toBe(true)
  })
})
