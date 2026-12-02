import { afterEach, describe, expect, it, vi } from 'vitest'
import type {
  FileEntryView,
  FileFindResult,
  FileImageMime,
  FileImagePreview,
  FileListResult,
  FileTextPreview,
  RError
} from '@riccon/shared'
import {
  createFilesController,
  createInitialFilePanelState,
  createInitialFilePreviewState,
  SEARCH_DEBOUNCE_MS,
  type FilesFindInput,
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

describe('files controller — filename search (T019)', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('debounces 300ms, requires non-space input and trims the query', async () => {
    vi.useFakeTimers()
    const find = vi.fn(async (input: FilesFindInput) => ({
      query: input.query,
      entries: [file('unique-needle.txt')],
      truncated: false
    }))
    const controller = createFilesController({ list: emptyList(), find, directory: 'D:/ws' })

    controller.setQuery('   ')
    expect(controller.getState().mode).toBe('tree')
    await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS * 2)
    expect(find).not.toHaveBeenCalled()

    controller.setQuery('  needle  ')
    expect(controller.getState()).toMatchObject({
      mode: 'search',
      query: '  needle  ',
      searching: true
    })
    await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS - 1)
    expect(find).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)

    expect(find).toHaveBeenCalledTimes(1)
    expect(find).toHaveBeenCalledWith({ directory: 'D:/ws', query: 'needle', limit: 50 })
    expect(controller.getState()).toMatchObject({
      searching: false,
      searchResults: [file('unique-needle.txt')],
      searchTruncated: false,
      error: null
    })
  })

  it('only issues the latest query when typing rapidly', async () => {
    vi.useFakeTimers()
    const find = vi.fn(async (input: FilesFindInput) => ({
      query: input.query,
      entries: [file(`${input.query}.txt`)],
      truncated: false
    }))
    const controller = createFilesController({ list: emptyList(), find, directory: 'D:/ws' })

    controller.setQuery('m')
    await vi.advanceTimersByTimeAsync(100)
    controller.setQuery('ma')
    await vi.advanceTimersByTimeAsync(100)
    controller.setQuery('match')
    await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS)

    expect(find).toHaveBeenCalledTimes(1)
    expect(find).toHaveBeenCalledWith({ directory: 'D:/ws', query: 'match', limit: 50 })
    expect(controller.getState().searchResults).toEqual([file('match.txt')])
  })

  it('replaces the tree with results, flags truncation and filters hidden paths', async () => {
    vi.useFakeTimers()
    const find = vi.fn(async () => ({
      query: 'match',
      entries: [
        file('node_modules/pkg/hidden.txt'),
        file('many/match-a.txt'),
        file('many/match-b.txt')
      ],
      truncated: true
    }))
    const controller = createFilesController({
      list: emptyList(),
      find,
      directory: 'D:/ws'
    })
    controller.setQuery('match')
    await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS)

    const state = controller.getState()
    expect(state.mode).toBe('search')
    expect(state.searchTruncated).toBe(true)
    expect(state.searchResults.map((entry) => entry.path)).toEqual([
      'many/match-a.txt',
      'many/match-b.txt'
    ])
  })

  it('drops a response whose query was superseded while in flight', async () => {
    vi.useFakeTimers()
    const stale = deferred<FileFindResult | RError>()
    const fresh = deferred<FileFindResult | RError>()
    const find = vi
      .fn<(input: FilesFindInput) => Promise<FileFindResult | RError>>()
      .mockReturnValueOnce(stale.promise)
      .mockReturnValueOnce(fresh.promise)
    const controller = createFilesController({ list: emptyList(), find, directory: 'D:/ws' })

    controller.setQuery('a')
    await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS)
    controller.setQuery('ab')
    expect(controller.getState().searching).toBe(true)

    stale.resolve({ query: 'a', entries: [file('a.txt')], truncated: false })
    await vi.advanceTimersByTimeAsync(0)
    expect(controller.getState().searchResults).toEqual([])

    await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS)
    fresh.resolve({ query: 'ab', entries: [file('ab.txt')], truncated: false })
    await vi.advanceTimersByTimeAsync(0)

    expect(controller.getState().searchResults).toEqual([file('ab.txt')])
    expect(controller.getState().searching).toBe(false)
  })

  it('surfaces RError and retries the active search through refresh', async () => {
    vi.useFakeTimers()
    const find = vi
      .fn<(input: FilesFindInput) => Promise<FileFindResult | RError>>()
      .mockResolvedValueOnce({ code: 'FILE_ENGINE_UNAVAILABLE', message: '引擎不可用' })
      .mockResolvedValueOnce({
        query: 'needle',
        entries: [file('needle.txt')],
        truncated: false
      })
    const controller = createFilesController({ list: emptyList(), find, directory: 'D:/ws' })

    controller.setQuery('needle')
    await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS)
    expect(controller.getState()).toMatchObject({
      mode: 'search',
      searching: false,
      error: { code: 'FILE_ENGINE_UNAVAILABLE', message: '引擎不可用' }
    })

    controller.refresh()
    expect(controller.getState()).toMatchObject({
      mode: 'search',
      searching: true,
      error: null
    })
    await vi.advanceTimersByTimeAsync(0)

    expect(find).toHaveBeenCalledTimes(2)
    expect(controller.getState()).toMatchObject({
      searchResults: [file('needle.txt')],
      searching: false,
      error: null
    })
  })

  it('normalizes thrown search failures into an INTERNAL error', async () => {
    vi.useFakeTimers()
    const find = vi.fn<(input: FilesFindInput) => Promise<FileFindResult | RError>>()
    find.mockRejectedValueOnce(new Error('通道异常'))
    const controller = createFilesController({ list: emptyList(), find, directory: 'D:/ws' })

    controller.setQuery('boom')
    await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS)

    expect(controller.getState().searching).toBe(false)
    expect(controller.getState().error?.code).toBe('INTERNAL')
  })

  it('clears pending debounce and restores the tree when the query is cleared', async () => {
    vi.useFakeTimers()
    const find = vi.fn(async () => ({
      query: 'needle',
      entries: [file('needle.txt')],
      truncated: false
    }))
    const controller = createFilesController({ list: emptyList(), find, directory: 'D:/ws' })

    controller.setQuery('needle')
    controller.setQuery('')
    await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS * 2)
    expect(find).not.toHaveBeenCalled()
    expect(controller.getState()).toMatchObject({
      mode: 'tree',
      query: '',
      searchResults: [],
      searchTruncated: false,
      searching: false
    })

    controller.setQuery('needle')
    await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS)
    expect(controller.getState().searchResults).toEqual([file('needle.txt')])

    controller.setQuery('')
    expect(controller.getState()).toMatchObject({
      mode: 'tree',
      searchResults: [],
      searchTruncated: false
    })
  })

  it('resets the search state and drops late responses on workspace switch', async () => {
    vi.useFakeTimers()
    const pending = deferred<FileFindResult | RError>()
    const find = vi
      .fn<(input: FilesFindInput) => Promise<FileFindResult | RError>>()
      .mockReturnValueOnce(pending.promise)
    const controller = createFilesController({ list: emptyList(), find, directory: 'D:/a' })

    controller.setQuery('x')
    await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS)
    controller.setDirectory('D:/b')

    expect(controller.getState()).toMatchObject({
      mode: 'tree',
      query: '',
      searchResults: [],
      searchTruncated: false,
      searching: false
    })

    pending.resolve({ query: 'x', entries: [file('x.txt')], truncated: false })
    await vi.advanceTimersByTimeAsync(0)
    expect(controller.getState().searchResults).toEqual([])
  })
})

// ---------------------------------------------------------------------------
// 004 T016：预览编排（data-model §3 FilePreviewState；research R4/R8）
// ---------------------------------------------------------------------------

function textPreview(path: string, overrides: Partial<FileTextPreview> = {}): FileTextPreview {
  return {
    path,
    name: path.split('/').at(-1) ?? path,
    kind: 'text',
    size: 12,
    modifiedAt: 1_700_000_000_000,
    text: 'hello',
    truncated: false,
    encoding: 'utf-8',
    ...overrides
  }
}

function imagePreview(path: string): FileImagePreview {
  return {
    path,
    name: path.split('/').at(-1) ?? path,
    kind: 'image',
    size: 4,
    modifiedAt: 1_700_000_000_000,
    mime: 'image/png',
    bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47])
  }
}

function emptyList(): (input: FilesListInput) => Promise<FileListResult> {
  return vi.fn(async (input: FilesListInput) => listResult(input, []))
}

describe('files controller — open file preview', () => {
  it('starts from the data-model initial preview state', () => {
    const controller = createFilesController({ list: emptyList(), directory: 'D:/ws' })
    expect(controller.getPreviewState()).toEqual(createInitialFilePreviewState())
  })

  it('blocks preview below 1000px via canPreview and notifies (T023)', async () => {
    const read = vi.fn(async () => textPreview('src/hello.ts'))
    const onPreviewBlocked = vi.fn()
    const controller = createFilesController({
      list: emptyList(),
      read,
      directory: 'D:/ws',
      canPreview: () => false,
      onPreviewBlocked
    })

    controller.openFile(file('src/hello.ts'))
    await flush()
    expect(onPreviewBlocked).toHaveBeenCalledTimes(1)
    expect(read).not.toHaveBeenCalled()
    expect(controller.getPreviewState().status).toBe('idle')
    // 未选中/未记录目标（拒绝打开）
    expect(controller.getState().selectedPath).toBeNull()
    expect(controller.getPreviewState().target).toBeNull()
  })

  it('opens preview when canPreview allows it', async () => {
    const read = vi.fn(async () => textPreview('src/hello.ts'))
    const controller = createFilesController({
      list: emptyList(),
      read,
      directory: 'D:/ws',
      canPreview: () => true
    })
    controller.openFile(file('src/hello.ts'))
    await flush()
    expect(controller.getPreviewState().status).toBe('ready')
  })

  it('loads a text preview, selects the file and records the target', async () => {
    const read = vi.fn(async () => textPreview('src/hello.ts'))
    const controller = createFilesController({
      list: emptyList(),
      read,
      directory: 'D:/ws'
    })

    controller.openFile(file('src/hello.ts'))
    expect(controller.getState().selectedPath).toBe('src/hello.ts')
    expect(controller.getPreviewState()).toMatchObject({
      status: 'loading',
      target: { directory: 'D:/ws', path: 'src/hello.ts' },
      preview: null,
      error: null
    })

    await flush()
    expect(read).toHaveBeenCalledWith({ directory: 'D:/ws', path: 'src/hello.ts' })
    expect(controller.getPreviewState().status).toBe('ready')
    expect(controller.getPreviewState().preview).toEqual(textPreview('src/hello.ts'))
  })

  it('ignores directory entries and requests without an active workspace', async () => {
    const read = vi.fn(async () => textPreview('src/hello.ts'))
    const withWorkspace = createFilesController({
      list: emptyList(),
      read,
      directory: 'D:/ws'
    })
    withWorkspace.openFile(directory('src'))
    await flush()
    expect(read).not.toHaveBeenCalled()
    expect(withWorkspace.getPreviewState().status).toBe('idle')

    const withoutWorkspace = createFilesController({ list: emptyList(), read, directory: null })
    withoutWorkspace.openFile(file('a.txt'))
    await flush()
    expect(read).not.toHaveBeenCalled()
    expect(withoutWorkspace.getPreviewState().status).toBe('idle')
  })

  it('keeps only the latest response when files are opened rapidly', async () => {
    const first = deferred<FileTextPreview | RError>()
    const second = deferred<FileTextPreview | RError>()
    const read = vi
      .fn<() => Promise<FileTextPreview | RError>>()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise)
    const controller = createFilesController({
      list: emptyList(),
      read,
      directory: 'D:/ws'
    })

    controller.openFile(file('a.txt'))
    controller.openFile(file('b.txt'))
    second.resolve(textPreview('b.txt'))
    await flush()
    expect(controller.getPreviewState().preview?.path).toBe('b.txt')

    first.resolve(textPreview('a.txt'))
    await flush()
    expect(controller.getPreviewState().preview?.path).toBe('b.txt')
  })

  it('drops a stale failure after a newer file already resolved (rapid switching)', async () => {
    const first = deferred<FileTextPreview | RError>()
    const second = deferred<FileTextPreview | RError>()
    const read = vi
      .fn<() => Promise<FileTextPreview | RError>>()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise)
    const controller = createFilesController({
      list: emptyList(),
      read,
      directory: 'D:/ws'
    })

    controller.openFile(file('a.txt'))
    controller.openFile(file('b.txt'))
    second.resolve(textPreview('b.txt'))
    await flush()
    expect(controller.getPreviewState().status).toBe('ready')

    // 先发起但后返回的失败不得覆盖已展示的新结果
    first.resolve({ code: 'FILE_ENGINE_UNAVAILABLE', message: '引擎不可用', action: 'retry' })
    await flush()
    expect(controller.getPreviewState().status).toBe('ready')
    expect(controller.getPreviewState().error).toBeNull()
    expect(controller.getPreviewState().preview?.path).toBe('b.txt')
  })

  it('surfaces FILE_ENGINE_UNAVAILABLE with retry and recovers on refreshPreview', async () => {
    const read = vi
      .fn<() => Promise<FileTextPreview | RError>>()
      .mockResolvedValueOnce({
        code: 'FILE_ENGINE_UNAVAILABLE',
        message: '无法从引擎读取文件，请稍后重试',
        action: 'retry'
      })
      .mockResolvedValueOnce(textPreview('README.md'))
    const controller = createFilesController({ list: emptyList(), read, directory: 'D:/ws' })

    controller.openFile(file('README.md'))
    await flush()
    expect(controller.getPreviewState().status).toBe('error')
    expect(controller.getPreviewState().error).toMatchObject({
      code: 'FILE_ENGINE_UNAVAILABLE',
      action: 'retry'
    })

    controller.refreshPreview()
    await flush()
    expect(controller.getPreviewState().status).toBe('ready')
    expect(controller.getPreviewState().preview?.path).toBe('README.md')
  })

  it('automatically reloads the file directory after FILE_NOT_FOUND and drops the missing entry', async () => {
    const list = vi
      .fn<(input: FilesListInput) => Promise<FileListResult>>()
      .mockResolvedValueOnce(listResult({ directory: 'D:/ws' }, [file('README.md')]))
      .mockResolvedValueOnce(listResult({ directory: 'D:/ws' }, []))
    const read = vi.fn<() => Promise<FileTextPreview | RError>>().mockResolvedValueOnce({
      code: 'FILE_NOT_FOUND',
      message: '文件或目录不存在'
    })
    const controller = createFilesController({ list, read, directory: 'D:/ws' })

    controller.setActive(true)
    await flush()
    expect(controller.getState().childrenByPath['']).toEqual([file('README.md')])

    controller.openFile(file('README.md'))
    await flush()
    // 错误提示保留（重试入口仍在）
    expect(controller.getPreviewState().status).toBe('error')
    expect(controller.getPreviewState().error?.code).toBe('FILE_NOT_FOUND')

    // T032：无需手动刷新——根层文件消失自动重载根目录，条目被移除（不残留幽灵行）
    expect(list).toHaveBeenCalledTimes(2)
    expect(list).toHaveBeenLastCalledWith({ directory: 'D:/ws' })
    expect(controller.getState().childrenByPath['']).toEqual([])

    // 无循环请求：目录重载不再触发额外列表/读取
    await flush()
    expect(list).toHaveBeenCalledTimes(2)
    expect(read).toHaveBeenCalledTimes(1)
  })

  it('reloads the containing directory (not the root) for a nested vanished file', async () => {
    const list = vi.fn(async (input: FilesListInput) =>
      input.path === 'src'
        ? listResult(input, [file('src/other.ts')])
        : listResult(input, [directory('src')])
    )
    const read = vi.fn<() => Promise<FileTextPreview | RError>>().mockResolvedValueOnce({
      code: 'FILE_NOT_FOUND',
      message: '文件或目录不存在'
    })
    const controller = createFilesController({ list, read, directory: 'D:/ws' })

    controller.setActive(true)
    await flush()

    controller.openFile(file('src/gone.ts'))
    await flush()

    expect(controller.getPreviewState().error?.code).toBe('FILE_NOT_FOUND')
    expect(list).toHaveBeenLastCalledWith({ directory: 'D:/ws', path: 'src' })
    expect(controller.getState().childrenByPath['src']).toEqual([file('src/other.ts')])
  })

  it('drops the auto-refresh response after a workspace switch (race)', async () => {
    const pending = deferred<FileListResult | RError>()
    const list = vi
      .fn<(input: FilesListInput) => Promise<FileListResult | RError>>()
      .mockResolvedValueOnce(listResult({ directory: 'D:/a' }, [file('README.md')]))
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce(listResult({ directory: 'D:/b' }, [file('b.txt')]))
    const read = vi.fn<() => Promise<FileTextPreview | RError>>().mockResolvedValueOnce({
      code: 'FILE_NOT_FOUND',
      message: '文件或目录不存在'
    })
    const controller = createFilesController({ list, read, directory: 'D:/a' })

    controller.setActive(true)
    await flush()
    controller.openFile(file('README.md'))
    await flush()
    expect(list).toHaveBeenCalledTimes(2) // 自动目录重载在途

    controller.setDirectory('D:/b')
    pending.resolve(listResult({ directory: 'D:/a' }, [file('a.txt')]))
    await flush()

    // 旧工作空间的自动刷新响应被代际守卫丢弃；预览重置为 idle
    expect(controller.getState().childrenByPath['']).toEqual([file('b.txt')])
    expect(controller.getPreviewState().status).toBe('idle')
  })

  it('surfaces RError results and recovers through refreshPreview', async () => {
    const read = vi
      .fn<() => Promise<FileTextPreview | RError>>()
      .mockResolvedValueOnce({ code: 'FILE_NOT_FOUND', message: '文件不存在' })
      .mockResolvedValueOnce(textPreview('missing.txt'))
    const controller = createFilesController({
      list: emptyList(),
      read,
      directory: 'D:/ws'
    })

    controller.openFile(file('missing.txt'))
    await flush()
    expect(controller.getPreviewState().status).toBe('error')
    expect(controller.getPreviewState().error).toEqual({
      code: 'FILE_NOT_FOUND',
      message: '文件不存在'
    })

    controller.refreshPreview()
    expect(controller.getPreviewState().status).toBe('loading')
    await flush()
    expect(controller.getPreviewState().status).toBe('ready')
    expect(read).toHaveBeenCalledTimes(2)
    expect(read).toHaveBeenLastCalledWith({ directory: 'D:/ws', path: 'missing.txt' })
  })

  it('normalizes thrown failures into an INTERNAL preview error', async () => {
    const read = vi.fn<() => Promise<FileTextPreview | RError>>().mockRejectedValueOnce(new Error('通道异常'))
    const controller = createFilesController({ list: emptyList(), read, directory: 'D:/ws' })
    controller.openFile(file('a.txt'))
    await flush()
    expect(controller.getPreviewState().status).toBe('error')
    expect(controller.getPreviewState().error?.code).toBe('INTERNAL')
  })

  it('refreshPreview re-reads the current target and keeps it', async () => {
    const read = vi
      .fn<() => Promise<FileTextPreview | RError>>()
      .mockResolvedValueOnce(textPreview('big.txt', { text: 'first', truncated: false }))
      .mockResolvedValueOnce(textPreview('big.txt', { text: 'second', truncated: true }))
    const controller = createFilesController({ list: emptyList(), read, directory: 'D:/ws' })

    controller.openFile(file('big.txt'))
    await flush()
    controller.refreshPreview()
    expect(controller.getPreviewState().status).toBe('loading')
    expect(controller.getPreviewState().target).toEqual({ directory: 'D:/ws', path: 'big.txt' })
    await flush()
    expect(controller.getPreviewState().preview).toMatchObject({ text: 'second', truncated: true })
  })

  it('refreshPreview is a no-op without an open target', () => {
    const read = vi.fn(async () => textPreview('a.txt'))
    const controller = createFilesController({ list: emptyList(), read, directory: 'D:/ws' })
    controller.refreshPreview()
    expect(read).not.toHaveBeenCalled()
    expect(controller.getPreviewState().status).toBe('idle')
  })
})

describe('files controller — blob URL lifecycle', () => {
  it('creates a blob URL for images and revokes it on close', async () => {
    const createObjectUrl = vi.fn(() => 'blob:test-1')
    const revokeObjectUrl = vi.fn()
    const read = vi.fn(async () => imagePreview('logo.png'))
    const controller = createFilesController({
      list: emptyList(),
      read,
      directory: 'D:/ws',
      createObjectUrl,
      revokeObjectUrl
    })

    controller.openFile(file('logo.png'))
    await flush()
    expect(createObjectUrl).toHaveBeenCalledWith(expect.any(Uint8Array), 'image/png')
    expect(controller.getPreviewState().imageUrl).toBe('blob:test-1')

    controller.closePreview()
    expect(revokeObjectUrl).toHaveBeenCalledWith('blob:test-1')
    expect(controller.getPreviewState()).toMatchObject({ status: 'idle', target: null, preview: null })
  })

  it('revokes the previous blob URL when switching files and on workspace change', async () => {
    const createObjectUrl = vi
      .fn<(bytes: Uint8Array, mime: FileImageMime) => string>()
      .mockReturnValueOnce('blob:img-1')
      .mockReturnValueOnce('blob:img-2')
    const revokeObjectUrl = vi.fn()
    const read = vi
      .fn<() => Promise<FileImagePreview | FileTextPreview | RError>>()
      .mockResolvedValueOnce(imagePreview('one.png'))
      .mockResolvedValueOnce(imagePreview('two.png'))
    const controller = createFilesController({
      list: emptyList(),
      read,
      directory: 'D:/ws',
      createObjectUrl,
      revokeObjectUrl
    })

    controller.openFile(file('one.png'))
    await flush()
    controller.openFile(file('two.png'))
    await flush()
    expect(revokeObjectUrl).toHaveBeenCalledWith('blob:img-1')
    expect(controller.getPreviewState().imageUrl).toBe('blob:img-2')

    controller.setDirectory('D:/other')
    expect(revokeObjectUrl).toHaveBeenCalledWith('blob:img-2')
    expect(controller.getPreviewState()).toMatchObject({ status: 'idle', target: null })
  })

  it('drops a late image response after close without creating a blob URL', async () => {
    const pending = deferred<FileImagePreview | RError>()
    const createObjectUrl = vi.fn(() => 'blob:late')
    const read = vi.fn<() => Promise<FileImagePreview | RError>>().mockReturnValueOnce(pending.promise)
    const controller = createFilesController({
      list: emptyList(),
      read,
      directory: 'D:/ws',
      createObjectUrl
    })

    controller.openFile(file('late.png'))
    controller.closePreview()
    pending.resolve(imagePreview('late.png'))
    await flush()

    expect(controller.getPreviewState().status).toBe('idle')
    expect(createObjectUrl).not.toHaveBeenCalled()
  })
})

describe('files controller — refresh reloads the open preview', () => {
  it('re-reads the preview target when the panel refresh runs', async () => {
    const read = vi
      .fn<() => Promise<FileTextPreview | RError>>()
      .mockResolvedValueOnce(textPreview('README.md'))
      .mockResolvedValueOnce(textPreview('README.md', { text: 'refreshed' }))
    const list = emptyList()
    const controller = createFilesController({ list, read, directory: 'D:/ws' })

    controller.openFile(file('README.md'))
    await flush()
    controller.refresh()
    expect(controller.getPreviewState().status).toBe('loading')
    await flush()
    expect(read).toHaveBeenCalledTimes(2)
    expect(controller.getPreviewState().preview).toMatchObject({ text: 'refreshed' })
  })
})
