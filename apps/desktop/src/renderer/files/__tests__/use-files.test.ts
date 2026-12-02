import { describe, expect, it, vi } from 'vitest'
import type { FileEntryView, FileListResult, RError } from '@riccon/shared'
import {
  createFilesController,
  createInitialFilePanelState,
  type FilesListInput
} from '../useFiles'

/**
 * T013 文件面板加载编排：
 * - 状态字段（data-model §3 FilePanelState）：mode/expandedPaths/childrenByPath/loadingPaths/error
 * - 懒加载 + 缓存、请求序号/代际（过期响应丢弃）、工作空间切换重置、选中、刷新重试
 */

function file(path: string): FileEntryView {
  return { path, name: path.split('/').at(-1) ?? path, type: 'file' }
}

function directory(path: string): FileEntryView {
  return { path, name: path.split('/').at(-1) ?? path, type: 'directory' }
}

function listResult(input: FilesListInput, entries: FileEntryView[]): FileListResult {
  return { directory: input.path ?? '', entries }
}

interface Deferred<T> {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (error: unknown) => void
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

describe('files controller — initial state and root load', () => {
  it('starts from the data-model initial state and does not load while inactive', () => {
    const list = vi.fn(async (input: FilesListInput) => listResult(input, []))
    const controller = createFilesController({ list, directory: 'D:/ws' })
    expect(controller.getState()).toEqual(createInitialFilePanelState())
    expect(list).not.toHaveBeenCalled()
  })

  it('loads the root once activated and stores sorted/filtered entries', async () => {
    const list = vi.fn(async (input: FilesListInput) =>
      listResult(
        input,
        input.path === undefined
          ? [file('zeta.txt'), directory('src'), directory('node_modules'), file('Alpha.md')]
          : []
      )
    )
    const controller = createFilesController({ list, directory: 'D:/ws' })
    controller.setActive(true)
    expect(controller.getState().loadingPaths).toEqual([''])
    await flush()
    expect(list).toHaveBeenCalledWith({ directory: 'D:/ws' })
    expect(controller.getState().childrenByPath['']?.map((entry) => entry.path)).toEqual([
      'src',
      'Alpha.md',
      'zeta.txt'
    ])
    expect(controller.getState().loadingPaths).toEqual([])
    expect(controller.getState().error).toBeNull()
  })

  it('does not load without an active workspace', async () => {
    const list = vi.fn(async (input: FilesListInput) => listResult(input, []))
    const controller = createFilesController({ list, directory: null })
    controller.setActive(true)
    await flush()
    expect(list).not.toHaveBeenCalled()
  })
})

describe('files controller — lazy expand and cache', () => {
  it('loads a directory on first expand and reuses the cache afterwards', async () => {
    const list = vi.fn(async (input: FilesListInput) =>
      listResult(input, input.path === undefined ? [directory('src')] : [file('src/hello.ts')])
    )
    const controller = createFilesController({ list, directory: 'D:/ws' })
    controller.setActive(true)
    await flush()
    expect(list).toHaveBeenCalledTimes(1)

    controller.toggleExpand('src')
    expect(controller.getState().loadingPaths).toEqual(['src'])
    await flush()
    expect(list).toHaveBeenCalledTimes(2)
    expect(list).toHaveBeenLastCalledWith({ directory: 'D:/ws', path: 'src' })
    expect(controller.getState().childrenByPath['src']).toEqual([file('src/hello.ts')])

    controller.toggleExpand('src') // 折叠
    controller.toggleExpand('src') // 再展开 → 命中缓存，不重拉
    await flush()
    expect(list).toHaveBeenCalledTimes(2)
    expect(controller.getState().expandedPaths).toEqual(['src'])
  })
})

describe('files controller — selection and workspace reset', () => {
  it('tracks the selected file and resets everything on workspace switch', async () => {
    const list = vi.fn(async (input: FilesListInput) =>
      listResult(input, input.directory === 'D:/a' ? [directory('src')] : [file('b.txt')])
    )
    const controller = createFilesController({ list, directory: 'D:/a' })
    controller.setActive(true)
    await flush()

    controller.select(file('README.md'))
    controller.toggleExpand('src')
    await flush()
    expect(controller.getState().selectedPath).toBe('README.md')

    controller.setDirectory('D:/b')
    expect(controller.getState()).toEqual({
      ...createInitialFilePanelState(),
      loadingPaths: ['']
    })
    await flush()
    expect(controller.getState().childrenByPath['']).toEqual([file('b.txt')])
    expect(controller.getState().selectedPath).toBeNull()
    expect(controller.getState().expandedPaths).toEqual([])
  })

  it('drops a late response from the previous workspace', async () => {
    const first = deferred<FileListResult | RError>()
    const second = deferred<FileListResult | RError>()
    const list = vi
      .fn<(input: FilesListInput) => Promise<FileListResult | RError>>()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise)
    const controller = createFilesController({ list, directory: 'D:/a' })
    controller.setActive(true)

    controller.setDirectory('D:/b')
    second.resolve({ directory: '', entries: [file('b.txt')] })
    await flush()
    first.resolve({ directory: '', entries: [file('a.txt')] })
    await flush()

    expect(controller.getState().childrenByPath['']).toEqual([file('b.txt')])
  })
})

describe('files controller — refresh and errors', () => {
  it('refresh invalidates in-flight requests and reloads the root', async () => {
    const first = deferred<FileListResult | RError>()
    const second = deferred<FileListResult | RError>()
    const list = vi
      .fn<(input: FilesListInput) => Promise<FileListResult | RError>>()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise)
    const controller = createFilesController({ list, directory: 'D:/ws' })
    controller.setActive(true)
    controller.refresh()

    first.resolve({ directory: '', entries: [file('stale.txt')] })
    await flush()
    second.resolve({ directory: '', entries: [file('fresh.txt')] })
    await flush()

    expect(controller.getState().childrenByPath['']).toEqual([file('fresh.txt')])
  })

  it('surfaces RError, then refresh clears it and retries successfully', async () => {
    const list = vi.fn<(input: FilesListInput) => Promise<FileListResult | RError>>()
    list.mockResolvedValueOnce({ code: 'FILE_ENGINE_UNAVAILABLE', message: '引擎不可用' })
    list.mockResolvedValueOnce({ directory: '', entries: [file('ok.txt')] })
    const controller = createFilesController({ list, directory: 'D:/ws' })
    controller.setActive(true)
    await flush()

    expect(controller.getState().error).toEqual({
      code: 'FILE_ENGINE_UNAVAILABLE',
      message: '引擎不可用'
    })
    expect(controller.getState().loadingPaths).toEqual([])

    controller.refresh()
    expect(controller.getState().error).toBeNull()
    await flush()
    expect(controller.getState().childrenByPath['']).toEqual([file('ok.txt')])
  })

  it('normalizes thrown failures into an INTERNAL error', async () => {
    const list = vi.fn<(input: FilesListInput) => Promise<FileListResult | RError>>()
    list.mockRejectedValueOnce(new Error('通道异常'))
    const controller = createFilesController({ list, directory: 'D:/ws' })
    controller.setActive(true)
    await flush()
    expect(controller.getState().error?.code).toBe('INTERNAL')
    expect(controller.getState().loadingPaths).toEqual([])
  })
})

describe('files controller — query input (search wired in T019)', () => {
  it('keeps the query controlled while staying in tree mode for B3', () => {
    const list = vi.fn(async (input: FilesListInput) => listResult(input, []))
    const controller = createFilesController({ list, directory: 'D:/ws' })
    controller.setQuery('needle')
    expect(controller.getState().query).toBe('needle')
    expect(controller.getState().mode).toBe('tree')
  })
})
