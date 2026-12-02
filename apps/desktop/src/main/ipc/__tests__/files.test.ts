import { describe, expect, it, vi } from 'vitest'
import { IPC_INVOKE_CHANNELS, isRError, type RError } from '@riccon/shared'
import type { FileService } from '../../files/service'
import { registerFilesIpc, type FilesStatPath } from '../files'
import { IpcRegistry, type IpcTransport } from '../registry'

/**
 * T007 files:* IPC 契约（contracts §文件浏览与预览；data-model §2）：
 * 注册面/载荷透传、shell 本地动作、外部模式 FILE_UNSUPPORTED、错误规范化。
 */

function makeRegistry(): { registry: IpcRegistry; mounted: string[] } {
  const mounted: string[] = []
  const transport: IpcTransport = {
    handle: (channel) => {
      mounted.push(channel)
    }
  }
  return { registry: new IpcRegistry(transport), mounted }
}

function makeService(overrides: Partial<FileService> = {}): FileService {
  return {
    list: async (input) => ({ directory: input.path ?? '', entries: [] }),
    read: async (input) => ({
      path: input.path,
      name: 'note.txt',
      kind: 'text',
      size: 5,
      modifiedAt: 1,
      text: 'hello',
      truncated: false,
      encoding: 'utf-8'
    }),
    find: async (input) => ({ query: input.query, entries: [], truncated: false }),
    resolveLocalTarget: async () => 'D:/ws/a/note.txt',
    ...overrides
  }
}

function makeShell() {
  return {
    showItemInFolder: vi.fn<(path: string) => void>(),
    openPath: vi.fn<(path: string) => Promise<string>>(async () => '')
  }
}

/** T025：files:open 类型探测（既有用例默认按普通文件放行）。 */
const FILE_STAT: FilesStatPath = async () => ({
  isFile: () => true,
  isDirectory: () => false
})

const DIRECTORY_STAT: FilesStatPath = async () => ({
  isFile: () => false,
  isDirectory: () => true
})

describe('files:* IPC registration', () => {
  it('mounts the whitelist and registers exactly the five files channels', () => {
    const { registry, mounted } = makeRegistry()
    registerFilesIpc(registry, {
      service: makeService(),
      shell: makeShell(),
      statPath: FILE_STAT
    })
    registry.install()

    expect(mounted).toEqual([...IPC_INVOKE_CHANNELS])
    const registered = registry.registeredChannels()
    expect(registered.sort()).toEqual([
      'files:find',
      'files:list',
      'files:open',
      'files:read',
      'files:reveal'
    ])
  })

  it('routes list/read/find payloads to the service and returns its views', async () => {
    const { registry } = makeRegistry()
    const service = makeService()
    registerFilesIpc(registry, { service, shell: makeShell(), statPath: FILE_STAT })

    const list = await registry.dispatch('files:list', { directory: 'D:/ws/a' })
    expect(list).toEqual({ directory: '', entries: [] })

    const read = (await registry.dispatch('files:read', {
      directory: 'D:/ws/a',
      path: 'note.txt'
    })) as { kind: string; text?: string }
    expect(read.kind).toBe('text')
    expect(read.text).toBe('hello')

    const find = await registry.dispatch('files:find', {
      directory: 'D:/ws/a',
      query: 'note'
    })
    expect(find).toEqual({ query: 'note', entries: [], truncated: false })
  })

  it('reveals local targets through the injected shell', async () => {
    const { registry } = makeRegistry()
    const shell = makeShell()
    registerFilesIpc(registry, { service: makeService(), shell, statPath: FILE_STAT })

    const result = await registry.dispatch('files:reveal', {
      directory: 'D:/ws/a',
      path: 'note.txt'
    })
    expect(result).toEqual({ ok: true })
    expect(shell.showItemInFolder).toHaveBeenCalledWith('D:/ws/a/note.txt')
    expect(shell.openPath).not.toHaveBeenCalled()
  })

  it('opens local targets and reports shell failures as ok=false', async () => {
    const { registry } = makeRegistry()
    const shell = makeShell()
    registerFilesIpc(registry, { service: makeService(), shell, statPath: FILE_STAT })

    expect(
      await registry.dispatch('files:open', { directory: 'D:/ws/a', path: 'note.txt' })
    ).toEqual({ ok: true })

    shell.openPath.mockResolvedValueOnce('没有关联的应用程序')
    expect(
      await registry.dispatch('files:open', { directory: 'D:/ws/a', path: 'note.txt' })
    ).toEqual({ ok: false })
    expect(shell.showItemInFolder).not.toHaveBeenCalled()
  })

  it('refuses to open directories (T025) while reveal still works for directories', async () => {
    const { registry } = makeRegistry()
    const shell = makeShell()
    const service = makeService({
      resolveLocalTarget: async () => 'D:/ws/a/src'
    })
    registerFilesIpc(registry, { service, shell, statPath: DIRECTORY_STAT })

    const opened = (await registry.dispatch('files:open', {
      directory: 'D:/ws/a',
      path: 'src'
    })) as RError
    expect(isRError(opened)).toBe(true)
    expect(opened.code).toBe('FILE_UNSUPPORTED')
    expect(opened.message).toContain('仅支持文件')
    expect(shell.openPath).not.toHaveBeenCalled()

    // 资源管理器定位对目录仍然有效（仅 open 受限）
    expect(
      await registry.dispatch('files:reveal', { directory: 'D:/ws/a', path: 'src' })
    ).toEqual({ ok: true })
    expect(shell.showItemInFolder).toHaveBeenCalledWith('D:/ws/a/src')
  })

  it('maps stat failures for files:open (missing → FILE_NOT_FOUND, denied → FILE_PATH_DENIED)', async () => {
    const { registry } = makeRegistry()
    const shell = makeShell()
    let failure: unknown = Object.assign(new Error('ENOENT: no such file'), { code: 'ENOENT' })
    registerFilesIpc(registry, {
      service: makeService(),
      shell,
      statPath: async () => {
        throw failure
      }
    })

    const missing = (await registry.dispatch('files:open', {
      directory: 'D:/ws/a',
      path: 'note.txt'
    })) as RError
    expect(missing.code).toBe('FILE_NOT_FOUND')

    failure = Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' })
    const denied = (await registry.dispatch('files:open', {
      directory: 'D:/ws/a',
      path: 'note.txt'
    })) as RError
    expect(denied.code).toBe('FILE_PATH_DENIED')
    expect(shell.openPath).not.toHaveBeenCalled()
  })

  it('passes FILE_UNSUPPORTED through for external mode local actions', async () => {
    const { registry } = makeRegistry()
    const shell = makeShell()
    const unsupported: RError = {
      code: 'FILE_UNSUPPORTED',
      message: '本地文件操作仅在本地引擎模式可用'
    }
    registerFilesIpc(registry, {
      service: makeService({
        resolveLocalTarget: async () => {
          throw unsupported
        }
      }),
      shell,
      statPath: FILE_STAT
    })

    const reveal = await registry.dispatch('files:reveal', {
      directory: 'D:/ws/a',
      path: 'note.txt'
    })
    expect(isRError(reveal)).toBe(true)
    expect(reveal).toEqual(unsupported)

    // T023：open 与 reveal 同口径（外部模式 FILE_UNSUPPORTED，不触达 shell）
    const open = await registry.dispatch('files:open', {
      directory: 'D:/ws/a',
      path: 'note.txt'
    })
    expect(isRError(open)).toBe(true)
    expect(open).toEqual(unsupported)
    expect(shell.showItemInFolder).not.toHaveBeenCalled()
    expect(shell.openPath).not.toHaveBeenCalled()
  })

  it('passes the full FileTarget (directory/path) to resolveLocalTarget', async () => {
    const { registry } = makeRegistry()
    const shell = makeShell()
    const resolveLocalTarget = vi.fn<FileService['resolveLocalTarget']>(
      async () => 'D:/ws/a/note.txt'
    )
    registerFilesIpc(registry, {
      service: makeService({ resolveLocalTarget }),
      shell,
      statPath: FILE_STAT
    })

    await registry.dispatch('files:reveal', { directory: 'D:/ws/a', path: 'note.txt' })
    expect(resolveLocalTarget).toHaveBeenLastCalledWith({
      directory: 'D:/ws/a',
      path: 'note.txt'
    })

    await registry.dispatch('files:open', { directory: 'D:/ws/a', path: 'sub/app.ts' })
    expect(resolveLocalTarget).toHaveBeenLastCalledWith({
      directory: 'D:/ws/a',
      path: 'sub/app.ts'
    })
    expect(shell.showItemInFolder).toHaveBeenCalledTimes(1)
    expect(shell.openPath).toHaveBeenCalledWith('D:/ws/a/note.txt')
  })

  it('normalizes unexpected service failures to INTERNAL', async () => {
    const { registry } = makeRegistry()
    registerFilesIpc(registry, {
      service: makeService({
        list: async () => {
          throw new Error('boom')
        }
      }),
      shell: makeShell(),
      statPath: FILE_STAT
    })
    const result = (await registry.dispatch('files:list', {
      directory: 'D:/ws/a'
    })) as RError
    expect(result.code).toBe('INTERNAL')
    expect(result.detail).toBe('boom')
  })
})
