import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { RError } from '@riccon/shared'
import { createFileService, type FileBackend } from '../service'

/**
 * T005 FileService（research R5/R6；contracts §输入校验）：
 * 活动工作空间复核、路径规范化、limit 语义、后端路由、本地动作目标复核。
 */

type BackendCall =
  | { method: 'list'; input: { rootDir: string; directory: string } }
  | { method: 'read'; input: { rootDir: string; path: string } }
  | { method: 'find'; input: { rootDir: string; query: string; limit: number } }

function makeBackend(): { backend: FileBackend; calls: BackendCall[] } {
  const calls: BackendCall[] = []
  const backend: FileBackend = {
    list: async (input) => {
      calls.push({ method: 'list', input })
      return { directory: input.directory, entries: [] }
    },
    read: async (input) => {
      calls.push({ method: 'read', input })
      return {
        path: input.path,
        name: input.path.split('/').pop() ?? input.path,
        kind: 'text',
        size: 1,
        modifiedAt: 1,
        text: 'x',
        truncated: false,
        encoding: 'utf-8'
      }
    },
    find: async (input) => {
      calls.push({ method: 'find', input })
      return { query: input.query, entries: [], truncated: false }
    }
  }
  return { backend, calls }
}

async function caught(promise: Promise<unknown>): Promise<RError> {
  try {
    await promise
  } catch (error) {
    return error as RError
  }
  throw new Error('expected promise to reject')
}

describe('FileService workspace + path validation', () => {
  let root: string
  let active: string
  let calls: BackendCall[]
  let service: ReturnType<typeof createFileService>

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'riccon-files-service-'))
    await writeFile(join(root, 'note.txt'), 'hello', 'utf8')
    active = root
    const made = makeBackend()
    calls = made.calls
    service = createFileService({
      resolveActiveWorkspace: async () => active,
      getBackend: () => made.backend,
      isLocalMode: () => true
    })
  })

  afterAll(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('lists with the active canonical root and a normalized relative directory', async () => {
    const caseVariant = process.platform === 'win32' ? root.toUpperCase() : root
    const result = await service.list({ directory: caseVariant, path: 'src\\nested/.' })
    expect(result.directory).toBe('src/nested')
    expect(calls.at(-1)).toEqual({
      method: 'list',
      input: { rootDir: root, directory: 'src/nested' }
    })
    expect((await service.list({ directory: root })).directory).toBe('')
  })

  it('rejects non-active or missing workspaces with FILE_PATH_DENIED', async () => {
    expect((await caught(service.list({ directory: '/other/ws' }))).code).toBe('FILE_PATH_DENIED')
    expect((await caught(service.list({ directory: '' }))).code).toBe('FILE_INVALID_INPUT')
    expect((await caught(service.list(undefined as never))).code).toBe('FILE_INVALID_INPUT')

    const noWorkspace = createFileService({
      resolveActiveWorkspace: async () => null,
      getBackend: () => makeBackend().backend,
      isLocalMode: () => true
    })
    expect((await caught(noWorkspace.list({ directory: root }))).code).toBe('FILE_PATH_DENIED')
  })

  it('normalizes read paths and rejects traversal/absolute/root', async () => {
    await service.read({ directory: root, path: 'src\\main.ts' })
    expect(calls.at(-1)).toEqual({
      method: 'read',
      input: { rootDir: root, path: 'src/main.ts' }
    })
    for (const bad of ['../outside.txt', '/etc/passwd', 'C:\\Windows\\win.ini', '']) {
      const error = await caught(service.read({ directory: root, path: bad }))
      expect(['FILE_PATH_DENIED', 'FILE_INVALID_INPUT']).toContain(error.code)
    }
  })

  it('validates query and caps limit at 50', async () => {
    await service.find({ directory: root, query: 'main' })
    expect(calls.at(-1)).toEqual({
      method: 'find',
      input: { rootDir: root, query: 'main', limit: 50 }
    })

    await service.find({ directory: root, query: 'main', limit: 70 })
    expect((calls.at(-1) as { input: { limit: number } }).input.limit).toBe(50)
    await service.find({ directory: root, query: ' main ', limit: 20 })
    expect((calls.at(-1) as { input: { query: string; limit: number } }).input).toMatchObject({
      query: ' main ',
      limit: 20
    })

    for (const bad of [{ query: '' }, { query: '   ' }, { query: 42 }]) {
      const error = await caught(service.find({ directory: root, ...bad } as never))
      expect(error.code).toBe('FILE_INVALID_INPUT')
    }
    for (const limit of [0, -3, Number.NaN, '10']) {
      const error = await caught(
        service.find({ directory: root, query: 'a', limit } as never)
      )
      expect(error.code).toBe('FILE_INVALID_INPUT')
    }
  })

  it('resolves local targets only in local mode and inside the active workspace', async () => {
    const resolved = await service.resolveLocalTarget({ directory: root, path: 'note.txt' })
    expect(resolved.toLowerCase().endsWith('note.txt')).toBe(true)

    for (const bad of [
      { directory: root, path: '../escape.txt' },
      { directory: root, path: '/abs.txt' }
    ]) {
      expect((await caught(service.resolveLocalTarget(bad))).code).toBe('FILE_PATH_DENIED')
    }
    expect(
      (await caught(service.resolveLocalTarget({ directory: root, path: 'missing.txt' }))).code
    ).toBe('FILE_NOT_FOUND')
    expect(
      (await caught(service.resolveLocalTarget({ directory: '/other', path: 'note.txt' }))).code
    ).toBe('FILE_PATH_DENIED')

    const external = createFileService({
      resolveActiveWorkspace: async () => active,
      getBackend: () => makeBackend().backend,
      isLocalMode: () => false
    })
    expect(
      (await caught(external.resolveLocalTarget({ directory: root, path: 'note.txt' }))).code
    ).toBe('FILE_UNSUPPORTED')
  })

  it('selects the backend per request (mode switch takes effect immediately)', async () => {
    let localMode = true
    const local = makeBackend()
    const engine = makeBackend()
    const switching = createFileService({
      resolveActiveWorkspace: async () => root,
      getBackend: () => (localMode ? local.backend : engine.backend),
      isLocalMode: () => localMode
    })
    await switching.list({ directory: root })
    localMode = false
    await switching.list({ directory: root })
    expect(local.calls).toHaveLength(1)
    expect(engine.calls).toHaveLength(1)
    expect((await caught(switching.resolveLocalTarget({ directory: root, path: 'note.txt' }))).code).toBe(
      'FILE_UNSUPPORTED'
    )
  })
})
