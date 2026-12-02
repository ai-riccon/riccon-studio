import { describe, expect, it } from 'vitest'
import {
  FILE_IMAGE_PREVIEW_MAX_BYTES,
  FILE_TEXT_PREVIEW_MAX_BYTES,
  type RError
} from '@riccon/shared'
import type { ChatConnectionInfo } from '../../chat/connection'
import {
  createEngineFileBackend,
  type EngineFileClient,
  type EngineFileEntry
} from '../engine-backend'

/**
 * T006 引擎 fs 后端（fake client；research R1–R4；data-model §1）：
 * location.directory 固定、limit+1 truncated、隐藏过滤/排序、外部 size/modifiedAt=null、
 * 读后截断/二进制/超限、错误映射（目录/不存在/连接不可用）。
 */

const CONNECTION: ChatConnectionInfo = {
  baseUrl: 'http://127.0.0.1:4096',
  headers: { authorization: 'Basic test' }
}

function entry(path: string, type: 'file' | 'directory'): EngineFileEntry {
  return { path, type }
}

interface FakeClientOptions {
  list?: (input: { location: { directory: string }; path?: string }) => Promise<{
    data: EngineFileEntry[]
  }>
  find?: (input: {
    location: { directory: string }
    query: string
    limit?: number
    type?: 'file' | 'directory'
  }) => Promise<{ data: EngineFileEntry[] }>
  read?: (input: { location: { directory: string }; path: string }) => Promise<unknown>
}

function makeClient(options: FakeClientOptions = {}): {
  client: EngineFileClient
  listCalls: unknown[]
  findCalls: unknown[]
  readCalls: unknown[]
} {
  const listCalls: unknown[] = []
  const findCalls: unknown[] = []
  const readCalls: unknown[] = []
  const client: EngineFileClient = {
    file: {
      list: async (input) => {
        listCalls.push(input)
        return options.list !== undefined ? await options.list(input) : { data: [] }
      },
      find: async (input) => {
        findCalls.push(input)
        return options.find !== undefined ? await options.find(input) : { data: [] }
      },
      read: async (input) => {
        readCalls.push(input)
        if (options.read === undefined) {
          throw new Error('not configured')
        }
        return (await options.read(input)) as Uint8Array
      }
    }
  }
  return { client, listCalls, findCalls, readCalls }
}

function makeBackend(client: EngineFileClient) {
  return createEngineFileBackend({
    getConnection: async () => CONNECTION,
    createClient: async () => client
  })
}

async function caught(promise: Promise<unknown>): Promise<RError> {
  try {
    await promise
  } catch (error) {
    return error as RError
  }
  throw new Error('expected promise to reject')
}

const encoder = new TextEncoder()

describe('engine file backend — list/find', () => {
  it('maps, filters and sorts entries with location.directory pinned to the root', async () => {
    const { client, listCalls } = makeClient({
      list: async () => ({
        data: [
          entry('zeta.txt', 'file'),
          entry('src', 'directory'),
          entry('Alpha.txt', 'file'),
          entry('.git/config', 'file'),
          entry('node_modules/x.js', 'file')
        ]
      })
    })
    const backend = makeBackend(client)
    const result = await backend.list({ rootDir: 'D:/ws/a', directory: '' })

    expect(listCalls[0]).toEqual({ location: { directory: 'D:/ws/a' } })
    expect(result).toEqual({
      directory: '',
      entries: [
        { path: 'src', name: 'src', type: 'directory' },
        { path: 'Alpha.txt', name: 'Alpha.txt', type: 'file' },
        { path: 'zeta.txt', name: 'zeta.txt', type: 'file' }
      ]
    })

    await backend.list({ rootDir: 'D:/ws/a', directory: 'src' })
    expect(listCalls[1]).toEqual({ location: { directory: 'D:/ws/a' }, path: 'src' })
  })

  it('detects truncation by requesting limit+1 and slices to the limit', async () => {
    const { client, findCalls } = makeClient({
      find: async ({ limit }) => ({
        data: Array.from({ length: limit ?? 0 }, (_, index) =>
          entry(`docs/file-${String(index).padStart(2, '0')}.md`, 'file')
        )
      })
    })
    const backend = makeBackend(client)

    const limited = await backend.find({ rootDir: 'D:/ws/a', query: 'file', limit: 2 })
    expect(findCalls[0]).toEqual({
      location: { directory: 'D:/ws/a' },
      query: 'file',
      type: 'file',
      limit: 3
    })
    expect(limited.entries).toHaveLength(2)
    expect(limited.truncated).toBe(true)
    expect(limited.query).toBe('file')

    const exact = await backend.find({ rootDir: 'D:/ws/a', query: 'file', limit: 5 })
    // fake 返回 limit+1 条（6）→ 仍截断
    expect(exact.entries).toHaveLength(5)
    expect(exact.truncated).toBe(true)
  })

  it('requests files only and defensively drops directory entries from the results', async () => {
    // T030：即便引擎忽略 type 返回目录，结果仅保留文件；truncated 以过滤后条目计算
    const { client, findCalls } = makeClient({
      find: async () => ({
        data: [
          entry('match-dir', 'directory'),
          entry('match-a.txt', 'file'),
          entry('match-b-dir', 'directory')
        ]
      })
    })
    const backend = makeBackend(client)

    const result = await backend.find({ rootDir: 'D:/ws/a', query: 'match', limit: 2 })
    expect(findCalls[0]).toEqual({
      location: { directory: 'D:/ws/a' },
      query: 'match',
      type: 'file',
      limit: 3
    })
    // 原始返回 3 条（>2），过滤后仅 1 个文件 → 不得误报 truncated
    expect(result.entries).toEqual([{ path: 'match-a.txt', name: 'match-a.txt', type: 'file' }])
    expect(result.truncated).toBe(false)

    // 过滤后超过 limit 才标记截断：limit=1，引擎多返回目录 + 2 个文件
    const mixed = makeBackend(
      makeClient({
        find: async () => ({
          data: [entry('dir-only', 'directory'), entry('a.txt', 'file'), entry('b.txt', 'file')]
        })
      }).client
    )
    const truncated = await mixed.find({ rootDir: 'D:/ws/a', query: 'txt', limit: 1 })
    expect(truncated.entries).toEqual([{ path: 'a.txt', name: 'a.txt', type: 'file' }])
    expect(truncated.truncated).toBe(true)
  })

  it('reports no truncation when the engine returns at most limit entries', async () => {
    const { client } = makeClient({
      find: async () => ({ data: [entry('a.ts', 'file'), entry('b.ts', 'file')] })
    })
    const backend = makeBackend(client)
    const result = await backend.find({ rootDir: 'D:/ws/a', query: 'ts', limit: 2 })
    expect(result.entries).toHaveLength(2)
    expect(result.truncated).toBe(false)

    const hiddenClient = makeClient({
      find: async () => ({
        data: [entry('.git/config', 'file'), entry('node_modules/pkg/index.js', 'file')]
      })
    }).client
    const hidden = await makeBackend(hiddenClient).find({
      rootDir: 'D:/ws/a',
      query: 'config',
      limit: 50
    })
    expect(hidden.entries).toEqual([])
  })
})

describe('engine file backend — read', () => {
  it('returns text previews with null size/modifiedAt and truncation metadata', async () => {
    const small = makeBackend(
      makeClient({ read: async () => encoder.encode('你好，工作区') }).client
    )
    const preview = await small.read({ rootDir: 'D:/ws/a', path: 'docs/readme.md' })
    expect(preview).toMatchObject({
      path: 'docs/readme.md',
      name: 'readme.md',
      kind: 'text',
      size: null,
      modifiedAt: null,
      text: '你好，工作区',
      truncated: false,
      encoding: 'utf-8'
    })

    const bigBytes = new Uint8Array(FILE_TEXT_PREVIEW_MAX_BYTES + 10).fill(0x62)
    const big = makeBackend(makeClient({ read: async () => bigBytes }).client)
    const bigPreview = await big.read({ rootDir: 'D:/ws/a', path: 'big.txt' })
    expect(bigPreview.kind).toBe('text')
    if (bigPreview.kind === 'text') {
      expect(bigPreview.truncated).toBe(true)
      expect(bigPreview.text.length).toBe(FILE_TEXT_PREVIEW_MAX_BYTES)
    }
  })

  it('accepts {data: bytes} wrappers and detects image magic', async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01])
    const { client, readCalls } = makeClient({ read: async () => ({ data: png }) })
    const backend = makeBackend(client)
    const preview = await backend.read({ rootDir: 'D:/ws/a', path: 'assets/logo.png' })
    expect(readCalls[0]).toEqual({ location: { directory: 'D:/ws/a' }, path: 'assets/logo.png' })
    expect(preview.kind).toBe('image')
    if (preview.kind === 'image') {
      expect(preview.mime).toBe('image/png')
      expect(preview.bytes.byteLength).toBe(png.byteLength)
    }
    expect(preview.size).toBeNull()
    expect(preview.modifiedAt).toBeNull()
  })

  it('marks images above 10MB as too-large', async () => {
    const huge = new Uint8Array(FILE_IMAGE_PREVIEW_MAX_BYTES + 1).fill(0x61)
    huge.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0)
    const backend = makeBackend(makeClient({ read: async () => huge }).client)
    const preview = await backend.read({ rootDir: 'D:/ws/a', path: 'assets/huge.png' })
    expect(preview.kind).toBe('too-large')
    if (preview.kind === 'too-large') {
      expect(preview.reason).toContain('10MB')
      expect(preview.mimeHint).toBe('image/png')
    }
  })

  it('maps binary content with an extension-based mime hint', async () => {
    const backend = makeBackend(
      makeClient({ read: async () => new Uint8Array([0x4d, 0x5a, 0x00, 0x01]) }).client
    )
    const preview = await backend.read({ rootDir: 'D:/ws/a', path: 'bin/tool.exe' })
    expect(preview.kind).toBe('binary')
    if (preview.kind === 'binary') {
      expect(preview.reason).toContain('二进制')
      expect(preview.mimeHint).toBe('application/octet-stream')
    }
  })

  it('maps engine errors: directory, not found, unavailable', async () => {
    const isdir = makeBackend(
      makeClient({
        read: async () => {
          throw new Error('EISDIR: illegal operation on a directory')
        }
      }).client
    )
    expect((await caught(isdir.read({ rootDir: 'D:/ws/a', path: 'src' }))).code).toBe(
      'FILE_UNSUPPORTED'
    )

    // P3 探针实测：引擎 read 对目录抛 FileNotFoundError；list 同路径成功 → 判目录
    const directoryViaList = makeBackend(
      makeClient({
        read: async () => {
          throw new Error('File not found: src')
        },
        list: async () => ({ data: [] })
      }).client
    )
    expect(
      (await caught(directoryViaList.read({ rootDir: 'D:/ws/a', path: 'src' }))).code
    ).toBe('FILE_UNSUPPORTED')

    const notFound = makeBackend(
      makeClient({
        read: async () => {
          throw Object.assign(new Error('File not found: missing.ts'), { status: 404 })
        },
        list: async () => {
          throw new Error('Directory not found: missing.ts')
        }
      }).client
    )
    expect((await caught(notFound.read({ rootDir: 'D:/ws/a', path: 'missing.ts' }))).code).toBe(
      'FILE_NOT_FOUND'
    )

    const unavailable = createEngineFileBackend({
      getConnection: async () => {
        throw new Error('ECONNREFUSED')
      },
      createClient: async () => {
        throw new Error('unreachable')
      }
    })
    expect((await caught(unavailable.list({ rootDir: 'D:/ws/a', directory: '' }))).code).toBe(
      'FILE_ENGINE_UNAVAILABLE'
    )

    const clientFailure = createEngineFileBackend({
      getConnection: async () => CONNECTION,
      createClient: async () => {
        throw new Error('client init failed')
      }
    })
    expect((await caught(clientFailure.find({ rootDir: 'D:/ws/a', query: 'x', limit: 50 }))).code).toBe(
      'FILE_ENGINE_UNAVAILABLE'
    )
  })

  it('normalizes backslash entry paths (list returns Windows paths with trailing separator)', async () => {
    const { client } = makeClient({
      list: async () => ({
        data: [
          entry('src\\nested\\', 'directory'),
          entry('src\\hello.txt', 'file')
        ]
      })
    })
    const backend = makeBackend(client)
    const result = await backend.list({ rootDir: 'D:/ws/a', directory: '' })
    expect(result.entries).toEqual([
      { path: 'src/nested', name: 'nested', type: 'directory' },
      { path: 'src/hello.txt', name: 'hello.txt', type: 'file' }
    ])
  })
})

describe('engine file backend — external-mode boundary hardening (T025)', () => {
  it('serves browse/preview/search with null metadata in one external-mode flow', async () => {
    const { client, listCalls, findCalls, readCalls } = makeClient({
      list: async () => ({
        data: [entry('src/nested', 'directory'), entry('src/hello.ts', 'file')]
      }),
      find: async () => ({ data: [entry('src/hello.ts', 'file')] }),
      read: async () => encoder.encode('export const hello = 1\n')
    })
    const backend = makeBackend(client)

    const listing = await backend.list({ rootDir: 'D:/ws/a', directory: 'src' })
    expect(listing.entries).toEqual([
      { path: 'src/nested', name: 'nested', type: 'directory' },
      { path: 'src/hello.ts', name: 'hello.ts', type: 'file' }
    ])

    const preview = await backend.read({ rootDir: 'D:/ws/a', path: 'src/hello.ts' })
    expect(preview.kind).toBe('text')
    expect(preview.size).toBeNull()
    expect(preview.modifiedAt).toBeNull()
    if (preview.kind === 'text') {
      expect(preview.text).toContain('export const hello')
    }

    const found = await backend.find({ rootDir: 'D:/ws/a', query: 'hello', limit: 50 })
    expect(found.entries).toEqual([{ path: 'src/hello.ts', name: 'hello.ts', type: 'file' }])
    expect(found.truncated).toBe(false)

    // location.directory 始终固定为活动工作空间
    for (const call of [...listCalls, ...findCalls, ...readCalls] as Array<{
      location: { directory: string }
    }>) {
      expect(call.location.directory).toBe('D:/ws/a')
    }
  })

  it('surfaces FILE_ENGINE_UNAVAILABLE with retry and recovers once the engine is back', async () => {
    const { client } = makeClient({
      list: async () => ({ data: [entry('README.md', 'file')] }),
      read: async () => encoder.encode('back online')
    })
    let available = false
    const backend = createEngineFileBackend({
      getConnection: async () => {
        if (!available) {
          throw new Error('ECONNREFUSED')
        }
        return CONNECTION
      },
      createClient: async () => client
    })

    const down = await caught(backend.list({ rootDir: 'D:/ws/a', directory: '' }))
    expect(down.code).toBe('FILE_ENGINE_UNAVAILABLE')
    expect(down.action).toBe('retry')
    expect(down.message).toContain('重试')

    // 引擎恢复后同一实例可直接重试（无缓存失败态）
    available = true
    const listing = await backend.list({ rootDir: 'D:/ws/a', directory: '' })
    expect(listing.entries).toEqual([{ path: 'README.md', name: 'README.md', type: 'file' }])
    const preview = await backend.read({ rootDir: 'D:/ws/a', path: 'README.md' })
    expect(preview.kind).toBe('text')
    expect(preview.size).toBeNull()
  })

  it('maps a file that vanished between list and read to FILE_NOT_FOUND', async () => {
    const { client } = makeClient({
      list: async (input) => {
        if (input.path !== undefined) {
          // P3 探针口径：引擎 list 对文件/不存在路径抛 Directory not found
          throw new Error(`Directory not found: ${input.path}`)
        }
        return { data: [entry('gone.txt', 'file')] }
      },
      read: async () => {
        throw Object.assign(new Error('File not found: gone.txt'), { status: 404 })
      }
    })
    const backend = makeBackend(client)
    const listing = await backend.list({ rootDir: 'D:/ws/a', directory: '' })
    expect(listing.entries.map((item) => item.path)).toEqual(['gone.txt'])
    expect((await caught(backend.read({ rootDir: 'D:/ws/a', path: 'gone.txt' }))).code).toBe(
      'FILE_NOT_FOUND'
    )
  })
})

describe('engine file backend — read-only surface', () => {
  it('exposes only list/read/find', () => {
    const backend = makeBackend(makeClient().client) as unknown as Record<string, unknown>
    expect(Object.keys(backend).sort()).toEqual(['find', 'list', 'read'])
  })
})
