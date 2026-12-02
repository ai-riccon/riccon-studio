import { mkdir, mkdtemp, rm, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { RError } from '@riccon/shared'
import { createLocalFileBackend } from '../local-backend'

/**
 * T025 边界加固（本地 fs 后端）：
 * - 大目录单层列表（条目数动态、排序/过滤保持）
 * - 深层目录（24 层）列表/读取/搜索
 * - 文件在列表与读取之间消失 → FILE_NOT_FOUND（不泄露内容、不崩溃）
 */

async function caught(promise: Promise<unknown>): Promise<RError> {
  try {
    await promise
  } catch (error) {
    return error as RError
  }
  throw new Error('expected promise to reject')
}

const LARGE_FILE_COUNT = 300
const LARGE_DIR_COUNT = 8
const DEEP_DEPTH = 24

describe('local file backend — boundary hardening (T025)', () => {
  let base: string
  let root: string
  let deepLeafPath: string
  const backend = createLocalFileBackend()

  beforeAll(async () => {
    base = await mkdtemp(join(tmpdir(), 'riccon-files-boundary-'))
    root = join(base, 'root')
    await mkdir(join(root, 'large'), { recursive: true })
    await mkdir(join(root, 'deep'), { recursive: true })
    await writeFile(join(root, 'vanish.txt'), 'temporary', 'utf8')

    // 大目录：目录优先排序 + 300 文件；创建后条目数即事实来源（动态断言，不硬编码易腐事实）
    for (let index = 0; index < LARGE_DIR_COUNT; index += 1) {
      await mkdir(join(root, 'large', `dir-${String(index).padStart(2, '0')}`), {
        recursive: true
      })
    }
    for (let index = 0; index < LARGE_FILE_COUNT; index += 1) {
      await writeFile(
        join(root, 'large', `file-${String(index).padStart(3, '0')}.txt`),
        `entry ${index}`,
        'utf8'
      )
    }

    // 深层目录：deep/d0/d1/…/d23/leaf.txt
    let current = join(root, 'deep')
    for (let depth = 0; depth < DEEP_DEPTH; depth += 1) {
      current = join(current, `d${depth}`)
      await mkdir(current, { recursive: true })
    }
    deepLeafPath = join(current, 'leaf.txt')
    await writeFile(deepLeafPath, 'deep leaf', 'utf8')
  })

  afterAll(async () => {
    await rm(base, { recursive: true, force: true })
  })

  it('lists a large directory without truncation, preserving directory-first ordering', async () => {
    const result = await backend.list({ rootDir: root, directory: 'large' })
    expect(result.directory).toBe('large')
    expect(result.entries).toHaveLength(LARGE_DIR_COUNT + LARGE_FILE_COUNT)

    const directories = result.entries.filter((entry) => entry.type === 'directory')
    const files = result.entries.filter((entry) => entry.type === 'file')
    expect(directories).toHaveLength(LARGE_DIR_COUNT)
    expect(files).toHaveLength(LARGE_FILE_COUNT)
    // 排序：目录全部在前，文件全部在后；同类按名称升序
    expect(result.entries.slice(0, LARGE_DIR_COUNT).every((entry) => entry.type === 'directory')).toBe(
      true
    )
    expect(result.entries.slice(LARGE_DIR_COUNT).every((entry) => entry.type === 'file')).toBe(true)
    const names = result.entries.map((entry) => entry.name)
    expect([...names].sort((left, right) => left.localeCompare(right))).toEqual(names)
    expect(result.entries[0]?.path).toBe('large/dir-00')
    expect(result.entries.at(-1)?.path).toBe('large/file-299.txt')
  })

  it('lists, reads and finds files in a deep directory chain', async () => {
    const deepestDirectory = ['deep']
    for (let depth = 0; depth < DEEP_DEPTH; depth += 1) {
      deepestDirectory.push(`d${depth}`)
    }
    const parent = deepestDirectory.slice(0, -1).join('/')
    const leafDirectory = deepestDirectory.join('/')

    const parentListing = await backend.list({ rootDir: root, directory: parent })
    expect(parentListing.entries).toEqual([
      {
        path: `${parent}/d${DEEP_DEPTH - 1}`,
        name: `d${DEEP_DEPTH - 1}`,
        type: 'directory'
      }
    ])

    const leafListing = await backend.list({ rootDir: root, directory: leafDirectory })
    expect(leafListing.entries.map((entry) => entry.path)).toEqual([`${leafDirectory}/leaf.txt`])

    const preview = await backend.read({ rootDir: root, path: `${leafDirectory}/leaf.txt` })
    expect(preview.kind).toBe('text')
    if (preview.kind === 'text') {
      expect(preview.text).toBe('deep leaf')
    }

    const found = await backend.find({ rootDir: root, query: 'leaf.txt', limit: 50 })
    expect(found.entries.map((entry) => entry.path)).toEqual([`${leafDirectory}/leaf.txt`])
  })

  it('reports FILE_NOT_FOUND when a file disappears between listing and reading', async () => {
    const before = await backend.list({ rootDir: root, directory: '' })
    expect(before.entries.some((entry) => entry.path === 'vanish.txt')).toBe(true)

    await unlink(join(root, 'vanish.txt'))
    const error = await caught(backend.read({ rootDir: root, path: 'vanish.txt' }))
    expect(error.code).toBe('FILE_NOT_FOUND')

    const after = await backend.list({ rootDir: root, directory: '' })
    expect(after.entries.some((entry) => entry.path === 'vanish.txt')).toBe(false)
  })
})
