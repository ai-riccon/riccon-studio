import * as fsPromises from 'node:fs/promises'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createLocalFileBackend } from '../local-backend'
import { createFileService } from '../service'

/**
 * T025 只读边界（FR-016(h)；research R11；SC-008 安全）：
 * - 文件网关/本地后端公开面只有 list/read/find（+ resolveLocalTarget 目标复核），无写通道
 * - 真实执行 list/read/find 期间不调用任何写 API（fs.write/append/mkdir/rm/unlink/rename…）
 * - 读取使用只读句柄（open(path, 'r')）
 * 通过 vi.mock spy 保留原实现并记录调用；断言行为而非实现细节。
 */

vi.mock('node:fs/promises', { spy: true })

const WRITE_APIS = [
  'writeFile',
  'appendFile',
  'mkdir',
  'rm',
  'rmdir',
  'unlink',
  'rename',
  'copyFile',
  'cp',
  'truncate',
  'chmod',
  'chown',
  'lchmod',
  'lchown',
  'utimes',
  'lutimes',
  'link',
  'symlink'
] as const

interface MockCallable {
  mock: { calls: unknown[][] }
}

function callsOf(name: string): unknown[][] {
  const candidate = (fsPromises as unknown as Record<string, unknown>)[name]
  if (typeof candidate !== 'function' || !('mock' in candidate)) {
    throw new Error(`fs/promises.${name} 不是 spy（vi.mock spy 未生效）`)
  }
  return (candidate as unknown as MockCallable).mock.calls
}

describe('file gateway — read-only boundary (T025)', () => {
  let base: string
  let root: string

  beforeAll(async () => {
    base = await mkdtemp(join(tmpdir(), 'riccon-files-readonly-'))
    root = join(base, 'root')
    await fsPromises.mkdir(join(root, 'src'), { recursive: true })
    await writeFile(join(root, 'README.md'), '# readonly', 'utf8')
    await writeFile(join(root, 'src', 'hello.ts'), 'export const hello = 1\n', 'utf8')
    await writeFile(join(root, 'src', 'nested.txt'), 'nested', 'utf8')
  })

  afterAll(async () => {
    await rm(base, { recursive: true, force: true })
  })

  it('exposes no write surface on the backend or service', () => {
    const backend = createLocalFileBackend() as unknown as Record<string, unknown>
    expect(Object.keys(backend).sort()).toEqual(['find', 'list', 'read'])

    const service = createFileService({
      resolveActiveWorkspace: async () => root,
      getBackend: () => createLocalFileBackend(),
      isLocalMode: () => true
    }) as unknown as Record<string, unknown>
    const serviceKeys = Object.keys(service).sort()
    expect(serviceKeys).toEqual(['find', 'list', 'read', 'resolveLocalTarget'])
    for (const key of [...Object.keys(backend), ...serviceKeys]) {
      expect(key).not.toMatch(/write|create|delete|remove|rename|mkdir|copy/i)
    }
  })

  it('never calls fs write APIs while listing, reading or searching', async () => {
    const backend = createLocalFileBackend()
    const service = createFileService({
      resolveActiveWorkspace: async () => root,
      getBackend: () => backend,
      isLocalMode: () => true
    })

    // 清空夹具准备阶段的调用记录，仅观察网关执行期间的系统调用
    vi.clearAllMocks()

    const listing = await service.list({ directory: root })
    expect(listing.entries.map((entry) => entry.name)).toContain('README.md')

    const text = await service.read({ directory: root, path: 'README.md' })
    expect(text.kind).toBe('text')

    const nested = await service.list({ directory: root, path: 'src' })
    expect(nested.entries.map((entry) => entry.name)).toContain('hello.ts')

    const found = await service.find({ directory: root, query: 'nested' })
    expect(found.entries.map((entry) => entry.path)).toEqual(['src/nested.txt'])

    const resolved = await service.resolveLocalTarget({ directory: root, path: 'README.md' })
    expect(resolved.toLowerCase().endsWith('readme.md')).toBe(true)

    for (const api of WRITE_APIS) {
      expect(callsOf(api), `写 API 不应被调用: ${api}`).toEqual([])
    }

    // 读取使用只读句柄（open 的 flags 必须为 'r'）
    const openCalls = callsOf('open')
    expect(openCalls.length).toBeGreaterThan(0)
    for (const call of openCalls) {
      expect(call[1]).toBe('r')
    }
  })
})
