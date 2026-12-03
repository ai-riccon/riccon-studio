import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import {
  isRError,
  type FileEntryView,
  type FileFindResult,
  type FileImageMime,
  type FileListResult,
  type FilePreviewView,
  type FileTarget,
  type RError
} from '@riccon/shared'
import { filterVisibleEntries } from './FileTree'

/**
 * 004 T013/T016 文件面板与预览编排（FR-016；data-model §3）：
 * - 目录懒加载 + 客户端缓存（childrenByPath）；折叠/展开不重拉
 * - 请求代际（generation，工作空间切换/刷新）+ 每目录请求序号：过期响应丢弃
 * - 工作空间切换重置（清空缓存/展开/选中/错误）；手动刷新重载根目录
 * - T016 预览生命周期：status/target/preview/error/requestSeq；打开/刷新/关闭；
 *   过期响应丢弃；图片 Blob URL 在关闭/切换/刷新/工作空间变化时回收
 * - T019 搜索编排：300ms 防抖、≥1 字符（去空白）、请求版本号丢弃过期响应；
 *   结果替换树（mode='search'）、清空恢复树；失败复用 error + 刷新重试
 * - T032 文件消失：预览读取 FILE_NOT_FOUND → 保留错误提示与重试，同时自动重载所在目录
 * - 会话内内存状态，不持久化
 * 控制器与 React 解耦（createFilesController），供 node 环境单测；useFiles 仅为订阅壳。
 */

/** 搜索防抖窗口（design-decisions Q13）。 */
export const SEARCH_DEBOUNCE_MS = 300
/** 搜索结果上限（contracts/ipc-contract.md files:find；数据模型 FileFindResult）。 */
export const SEARCH_RESULT_LIMIT = 50

export interface FilePanelState {
  /** 树视图 / 搜索视图（US3 T019 接通搜索；B3 恒为 tree）。 */
  mode: 'tree' | 'search'
  /** 已展开目录相对路径（会话内）。 */
  expandedPaths: string[]
  /** 已加载目录缓存（key=目录相对路径，根为 ''）。 */
  childrenByPath: Record<string, FileEntryView[]>
  /** 加载中目录相对路径。 */
  loadingPaths: string[]
  /** 搜索词（≥1 触发；US3 接通）。 */
  query: string
  /** 最近一次搜索结果（US3 接通）。 */
  searchResults: FileEntryView[]
  /** 搜索结果是否超过上限（US3 接通）。 */
  searchTruncated: boolean
  /** 搜索请求进行中（含 300ms 防抖窗口；T020 细 spinner 不遮罩）。 */
  searching: boolean
  /** 选中文件相对路径。 */
  selectedPath: string | null
  /** 当前错误（加载失败；null 表示无错误）。 */
  error: RError | null
}

export function createInitialFilePanelState(): FilePanelState {
  return {
    mode: 'tree',
    expandedPaths: [],
    childrenByPath: {},
    loadingPaths: [],
    query: '',
    searchResults: [],
    searchTruncated: false,
    searching: false,
    selectedPath: null,
    error: null
  }
}

/** 预览生命周期状态（data-model §3 FilePreviewState）。 */
export interface FilePreviewState {
  status: 'idle' | 'loading' | 'ready' | 'error'
  /** 当前预览目标（活动工作空间 + 相对路径）。 */
  target: FileTarget | null
  /** 成功载荷。 */
  preview: FilePreviewView | null
  /** 失败载荷。 */
  error: RError | null
  /** 递增序号（丢弃过期响应）。 */
  requestSeq: number
  /**
   * 派生字段：kind='image' 时 renderer 生成的 Blob URL；
   * 关闭/切换/刷新/工作空间变化时由控制器 revoke。
   */
  imageUrl: string | null
}

export function createInitialFilePreviewState(): FilePreviewState {
  return {
    status: 'idle',
    target: null,
    preview: null,
    error: null,
    requestSeq: 0,
    imageUrl: null
  }
}

export interface FilesListInput {
  directory: string
  path?: string
}

/** files:list 的最小依赖面（preload 桥或测试 fake）。 */
export interface FilesListApi {
  list(input: FilesListInput): Promise<FileListResult | RError>
}

export interface FilesReadInput {
  directory: string
  path: string
}

/** files:read 的最小依赖面（preload 桥或测试 fake）。 */
export interface FilesReadApi {
  read(input: FilesReadInput): Promise<FilePreviewView | RError>
}

export interface FilesFindInput {
  directory: string
  query: string
  limit?: number
}

/** files:find 的最小依赖面（preload 桥或测试 fake）。 */
export interface FilesFindApi {
  find(input: FilesFindInput): Promise<FileFindResult | RError>
}

export type CreateObjectUrl = (bytes: Uint8Array, mime: FileImageMime) => string
export type RevokeObjectUrl = (url: string) => void

/** 缺省 Blob URL 工厂：结构类型访问，测试 tsconfig 无 DOM lib 也可编译。 */
function defaultObjectUrlApi(): {
  create: CreateObjectUrl | null
  revoke: RevokeObjectUrl | null
} {
  const scope = globalThis as unknown as {
    URL?: {
      createObjectURL?: (blob: unknown) => string
      revokeObjectURL?: (url: string) => void
    }
    Blob?: new (parts: Uint8Array[], options: { type: string }) => unknown
  }
  if (typeof scope.URL?.createObjectURL !== 'function' || typeof scope.Blob !== 'function') {
    return { create: null, revoke: null }
  }
  return {
    create: (bytes, mime) => scope.URL!.createObjectURL!(new scope.Blob!([bytes], { type: mime })),
    revoke: (url) => scope.URL?.revokeObjectURL?.(url)
  }
}

export interface FilesControllerOptions {
  list: FilesListApi['list']
  read?: FilesReadApi['read']
  /** 文件名搜索（files:find）；缺省时搜索以 INTERNAL 错误呈现。 */
  find?: FilesFindApi['find']
  /** 初始工作空间绝对路径（null=无活动工作空间）。 */
  directory?: string | null
  /** 测试注入 Blob URL 工厂（缺省使用 globalThis.URL/Blob）。 */
  createObjectUrl?: CreateObjectUrl
  revokeObjectUrl?: RevokeObjectUrl
  /** 005 T023：预览守门（<1000 拒绝）；缺省按 globalThis.innerWidth ≥ PREVIEW_BLOCK_WIDTH。 */
  canPreview?: () => boolean
  /** 005 T023：预览被拒绝时的 UI 提示回调。 */
  onPreviewBlocked?: () => void
}

export interface FilesController {
  getState(): FilePanelState
  getPreviewState(): FilePreviewState
  subscribe(listener: () => void): () => void
  /** 切换工作空间：重置全部会话内状态（含预览与 Blob URL）。 */
  setDirectory(directory: string | null): void
  /** 面板可见性：首次可见时懒加载根目录（打开面板即加载）。 */
  setActive(active: boolean): void
  /** 手动刷新：作废在途请求并重载根目录（预览打开时同时重载）。 */
  refresh(): void
  /** 展开/折叠目录；首次展开触发懒加载。 */
  toggleExpand(path: string): void
  /** 选中文件（不打开预览）。 */
  select(entry: FileEntryView): void
  /** 打开文件预览（仅 type=file；同时更新选中态）。 */
  openFile(entry: FileEntryView): void
  /** 关闭预览并回收 Blob URL。 */
  closePreview(): void
  /** 重载当前预览目标。 */
  refreshPreview(): void
  /** 搜索词（US3 T019 接通请求；B3 仅保持输入受控）。 */
  setQuery(query: string): void
}

const LOAD_ERROR_FALLBACK: RError = { code: 'INTERNAL', message: '加载文件失败' }
const PREVIEW_ERROR_FALLBACK: RError = { code: 'INTERNAL', message: '预览失败' }
const SEARCH_ERROR_FALLBACK: RError = { code: 'INTERNAL', message: '搜索文件失败' }

export function createFilesController(options: FilesControllerOptions): FilesController {
  let directory: string | null = options.directory ?? null
  let active = false
  let generation = 0
  let requestCounter = 0
  const requestSeq = new Map<string, number>()
  const listeners = new Set<() => void>()
  let state = createInitialFilePanelState()
  let preview = createInitialFilePreviewState()
  /** 防抖定时器与搜索请求版本号（版本变化即丢弃在途响应）。 */
  let searchTimer: ReturnType<typeof setTimeout> | null = null
  let searchVersion = 0
  const defaults = defaultObjectUrlApi()
  const createObjectUrl = options.createObjectUrl ?? defaults.create
  const revokeObjectUrl = options.revokeObjectUrl ?? defaults.revoke

  const notify = (): void => {
    for (const listener of listeners) {
      listener()
    }
  }

  const patch = (next: Partial<FilePanelState>): void => {
    state = { ...state, ...next }
    notify()
  }

  const reset = (): void => {
    state = createInitialFilePanelState()
    notify()
  }

  const revokePreviewUrl = (): void => {
    if (preview.imageUrl !== null) {
      revokeObjectUrl?.(preview.imageUrl)
    }
  }

  const cancelPendingSearch = (): void => {
    if (searchTimer !== null) {
      clearTimeout(searchTimer)
      searchTimer = null
    }
  }

  /** 执行 files:find；版本号/代际任一过期即丢弃响应（含错误）。 */
  const runSearch = async (
    targetDirectory: string,
    rawQuery: string,
    version: number,
    requestGeneration: number
  ): Promise<void> => {
    const isCurrent = (): boolean =>
      version === searchVersion && requestGeneration === generation
    const find = options.find
    if (find === undefined) {
      if (isCurrent()) {
        patch({ searching: false, error: SEARCH_ERROR_FALLBACK })
      }
      return
    }
    try {
      const result = await find({
        directory: targetDirectory,
        query: rawQuery.trim(),
        limit: SEARCH_RESULT_LIMIT
      })
      if (!isCurrent()) {
        return
      }
      if (isRError(result)) {
        patch({ searching: false, error: result })
        return
      }
      patch({
        searching: false,
        error: null,
        // 隐藏规则与排序为客户端展示口径（backend 已过滤；research R2 不二次改写匹配语义）
        searchResults: filterVisibleEntries(result.entries),
        searchTruncated: result.truncated
      })
    } catch (caught) {
      if (!isCurrent()) {
        return
      }
      patch({
        searching: false,
        error: isRError(caught) ? caught : SEARCH_ERROR_FALLBACK
      })
    }
  }

  /** 进入搜索视图并调度（防抖或立即，刷新重试走立即）。 */
  const beginSearch = (query: string, immediate: boolean): void => {
    if (directory === null) {
      return
    }
    cancelPendingSearch()
    const version = ++searchVersion
    const requestGeneration = generation
    const targetDirectory = directory
    patch({ mode: 'search', searching: true, error: null })
    if (immediate) {
      void runSearch(targetDirectory, query, version, requestGeneration)
      return
    }
    searchTimer = setTimeout(() => {
      searchTimer = null
      void runSearch(targetDirectory, query, version, requestGeneration)
    }, SEARCH_DEBOUNCE_MS)
  }

  const isPreviewCurrent = (seq: number, requestGeneration: number): boolean =>
    requestGeneration === generation && preview.requestSeq === seq

  /**
   * T032（Edge Cases/design Q19）：文件在列表与读取之间被删除 → 提示 FILE_NOT_FOUND 的同时
   * 自动重载该文件所在目录（根层为根目录），移除幽灵条目；预览错误与重试保留。
   * 仅目录加载不触发预览读取，且受既有代际/请求序号约束（无循环请求、过期响应丢弃）。
   */
  const refreshDirectoryAfterNotFound = (path: string, error: RError): void => {
    if (error.code !== 'FILE_NOT_FOUND' || directory === null) {
      return
    }
    const separator = path.lastIndexOf('/')
    void loadDirectory(separator === -1 ? '' : path.slice(0, separator))
  }

  const loadPreview = async (
    target: FileTarget,
    seq: number,
    requestGeneration: number
  ): Promise<void> => {
    const read = options.read
    if (read === undefined) {
      preview = {
        status: 'error',
        target,
        preview: null,
        error: PREVIEW_ERROR_FALLBACK,
        requestSeq: seq,
        imageUrl: null
      }
      notify()
      return
    }
    try {
      const result = await read({ directory: target.directory, path: target.path })
      if (!isPreviewCurrent(seq, requestGeneration)) {
        return
      }
      if (isRError(result)) {
        preview = {
          status: 'error',
          target,
          preview: null,
          error: result,
          requestSeq: seq,
          imageUrl: null
        }
        notify()
        refreshDirectoryAfterNotFound(target.path, result)
        return
      }
      let imageUrl: string | null = null
      if (result.kind === 'image' && createObjectUrl !== null) {
        try {
          imageUrl = createObjectUrl(result.bytes, result.mime)
        } catch {
          imageUrl = null
        }
      }
      preview = {
        status: 'ready',
        target,
        preview: result,
        error: null,
        requestSeq: seq,
        imageUrl
      }
      notify()
    } catch (caught) {
      if (!isPreviewCurrent(seq, requestGeneration)) {
        return
      }
      const error = isRError(caught) ? caught : PREVIEW_ERROR_FALLBACK
      preview = {
        status: 'error',
        target,
        preview: null,
        error,
        requestSeq: seq,
        imageUrl: null
      }
      notify()
      refreshDirectoryAfterNotFound(target.path, error)
    }
  }

  const startPreview = (target: FileTarget): void => {
    revokePreviewUrl()
    const seq = preview.requestSeq + 1
    const requestGeneration = generation
    preview = {
      status: 'loading',
      target,
      preview: null,
      error: null,
      requestSeq: seq,
      imageUrl: null
    }
    notify()
    void loadPreview(target, seq, requestGeneration)
  }

  const resetPreview = (): void => {
    revokePreviewUrl()
    preview = {
      ...createInitialFilePreviewState(),
      requestSeq: preview.requestSeq + 1
    }
  }

  const loadDirectory = async (path: string): Promise<void> => {
    const targetDirectory = directory
    if (targetDirectory === null) {
      return
    }
    const requestId = ++requestCounter
    requestSeq.set(path, requestId)
    const requestGeneration = generation
    patch({
      loadingPaths: [...state.loadingPaths.filter((item) => item !== path), path],
      ...(path === '' ? { error: null } : {})
    })
    const isCurrent = (): boolean =>
      requestGeneration === generation && requestSeq.get(path) === requestId
    try {
      const result = await options.list(
        path === ''
          ? { directory: targetDirectory }
          : { directory: targetDirectory, path }
      )
      if (!isCurrent()) {
        return
      }
      if (isRError(result)) {
        patch({
          loadingPaths: state.loadingPaths.filter((item) => item !== path),
          error: result
        })
        return
      }
      patch({
        loadingPaths: state.loadingPaths.filter((item) => item !== path),
        childrenByPath: { ...state.childrenByPath, [path]: filterVisibleEntries(result.entries) }
      })
    } catch (caught) {
      if (!isCurrent()) {
        return
      }
      patch({
        loadingPaths: state.loadingPaths.filter((item) => item !== path),
        error: isRError(caught) ? caught : LOAD_ERROR_FALLBACK
      })
    }
  }

  const loadRoot = (): void => {
    if (directory === null) {
      return
    }
    void loadDirectory('')
  }

  return {
    getState: () => state,
    getPreviewState: () => preview,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    setDirectory: (next) => {
      if (next === directory) {
        return
      }
      directory = next
      generation += 1
      requestSeq.clear()
      cancelPendingSearch()
      searchVersion += 1
      resetPreview()
      reset()
      if (active && directory !== null) {
        loadRoot()
      }
    },
    setActive: (next) => {
      if (next === active) {
        return
      }
      active = next
      if (active && directory !== null && state.childrenByPath[''] === undefined) {
        loadRoot()
      }
    },
    refresh: () => {
      if (directory === null) {
        return
      }
      generation += 1
      requestSeq.clear()
      cancelPendingSearch()
      searchVersion += 1
      // 搜索视图刷新 = 重载根目录 + 立即重跑当前搜索（搜索失败重试复用同一路径）
      const wasSearching = state.mode === 'search' && state.query.trim().length > 0
      const preservedQuery = state.query
      state = {
        ...createInitialFilePanelState(),
        query: preservedQuery,
        selectedPath: state.selectedPath,
        mode: wasSearching ? 'search' : 'tree'
      }
      const previewTarget = preview.target
      if (previewTarget !== null) {
        // Q18：刷新重载当前目录与预览（同一代际内重新发起，旧响应已被序号/代际丢弃）
        revokePreviewUrl()
        const seq = preview.requestSeq + 1
        const requestGeneration = generation
        preview = {
          status: 'loading',
          target: previewTarget,
          preview: null,
          error: null,
          requestSeq: seq,
          imageUrl: null
        }
        notify()
        void loadPreview(previewTarget, seq, requestGeneration)
      } else {
        notify()
      }
      loadRoot()
      if (wasSearching) {
        beginSearch(preservedQuery, true)
      }
    },
    toggleExpand: (path) => {
      if (state.expandedPaths.includes(path)) {
        patch({ expandedPaths: state.expandedPaths.filter((item) => item !== path) })
        return
      }
      patch({ expandedPaths: [...state.expandedPaths, path] })
      if (
        state.childrenByPath[path] === undefined &&
        !state.loadingPaths.includes(path)
      ) {
        void loadDirectory(path)
      }
    },
    select: (entry) => {
      patch({ selectedPath: entry.path })
    },
    openFile: (entry) => {
      if (entry.type !== 'file' || directory === null) {
        return
      }
      // 005 T023：<1000 禁止打开预览（FR-037(b)(g)，NFR-014）
      if (options.canPreview !== undefined && !options.canPreview()) {
        options.onPreviewBlocked?.()
        return
      }
      patch({ selectedPath: entry.path })
      startPreview({ directory, path: entry.path })
    },
    closePreview: () => {
      revokePreviewUrl()
      preview = {
        ...createInitialFilePreviewState(),
        requestSeq: preview.requestSeq + 1
      }
      notify()
    },
    refreshPreview: () => {
      const target = preview.target
      if (target === null) {
        return
      }
      startPreview(target)
    },
    setQuery: (query) => {
      const trimmed = query.trim()
      if (trimmed.length === 0) {
        // 清空恢复树视图；作废在途搜索与防抖定时器
        cancelPendingSearch()
        searchVersion += 1
        patch({
          query,
          mode: 'tree',
          searchResults: [],
          searchTruncated: false,
          searching: false,
          error: null
        })
        if (
          directory !== null &&
          state.childrenByPath[''] === undefined &&
          !state.loadingPaths.includes('')
        ) {
          // 搜索失败可能掩盖了根目录加载错误；恢复树时若根层从未成功加载则重试
          loadRoot()
        }
        return
      }
      if (query !== state.query) {
        patch({ query })
      }
      beginSearch(query, false)
    }
  }
}

export interface UseFilesOptions {
  /** 活动工作空间绝对路径（null=无）。 */
  directory: string | null
  /** 文件面板当前可见（首次可见时加载根目录）。 */
  active: boolean
  /** 005 T023：预览守门（<1000 拒绝）；缺省按 innerWidth。 */
  canPreview?: () => boolean
  /** 005 T023：预览被拒绝时的提示回调（toast 由装配层执行）。 */
  onPreviewBlocked?: () => void
}

export interface UseFilesResult {
  state: FilePanelState
  previewState: FilePreviewState
  refresh: () => void
  toggleExpand: (path: string) => void
  select: (entry: FileEntryView) => void
  openFile: (entry: FileEntryView) => void
  closePreview: () => void
  refreshPreview: () => void
  setQuery: (query: string) => void
}

/** preload 桥（renderer 唯一通信入口）；经 globalThis 取用以便测试 tsconfig 无 DOM lib。 */
function bridgeFilesApi(): FilesListApi & FilesReadApi & FilesFindApi {
  const holder = globalThis as unknown as {
    riccon?: { files?: FilesListApi & FilesReadApi & FilesFindApi }
  }
  const files = holder.riccon?.files
  if (files === undefined) {
    throw new Error('riccon bridge unavailable')
  }
  return files
}

/** React 订阅壳：控制器持有会话内状态；preload 桥为唯一数据通道。 */
export function useFiles(options: UseFilesOptions): UseFilesResult {
  const optionsRef = useRef(options)
  optionsRef.current = options
  const controller = useMemo(
    () =>
      createFilesController({
        list: (input) => bridgeFilesApi().list(input),
        read: (input) => bridgeFilesApi().read(input),
        find: (input) => bridgeFilesApi().find(input),
        directory: null,
        canPreview: () => {
          const explicit = optionsRef.current.canPreview
          if (explicit !== undefined) {
            return explicit()
          }
          const width = (globalThis as { innerWidth?: number }).innerWidth
          return typeof width !== 'number' || width >= 1000
        },
        onPreviewBlocked: () => optionsRef.current.onPreviewBlocked?.()
      }),
    // 控制器生命周期 = 组件生命周期；工作空间/可见性经 setDirectory/setActive 同步
    []
  )
  const state = useSyncExternalStore(
    controller.subscribe,
    controller.getState,
    controller.getState
  )
  const previewState = useSyncExternalStore(
    controller.subscribe,
    controller.getPreviewState,
    controller.getPreviewState
  )

  useEffect(() => {
    controller.setDirectory(options.directory)
  }, [controller, options.directory])

  useEffect(() => {
    controller.setActive(options.active)
  }, [controller, options.active])

  return useMemo(
    () => ({
      state,
      previewState,
      refresh: () => {
        controller.refresh()
      },
      toggleExpand: (path) => {
        controller.toggleExpand(path)
      },
      select: (entry) => {
        controller.select(entry)
      },
      openFile: (entry) => {
        controller.openFile(entry)
      },
      closePreview: () => {
        controller.closePreview()
      },
      refreshPreview: () => {
        controller.refreshPreview()
      },
      setQuery: (query) => {
        controller.setQuery(query)
      }
    }),
    [controller, state, previewState]
  )
}
