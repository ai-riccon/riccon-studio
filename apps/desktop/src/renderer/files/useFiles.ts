import { useEffect, useMemo, useSyncExternalStore } from 'react'
import {
  isRError,
  type FileEntryView,
  type FileListResult,
  type RError
} from '@riccon/shared'
import { filterVisibleEntries } from './FileTree'

/**
 * 004 T013 文件面板加载编排（FR-016；data-model §3 FilePanelState；research R1/R8）：
 * - 目录懒加载 + 客户端缓存（childrenByPath）；折叠/展开不重拉
 * - 请求代际（generation，工作空间切换/刷新）+ 每目录请求序号：过期响应丢弃
 * - 工作空间切换重置（清空缓存/展开/选中/错误）；手动刷新重载根目录
 * - 会话内内存状态，不持久化
 * 控制器与 React 解耦（createFilesController），供 node 环境单测；useFiles 仅为订阅壳。
 */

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
    selectedPath: null,
    error: null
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

export interface FilesControllerOptions {
  list: FilesListApi['list']
  /** 初始工作空间绝对路径（null=无活动工作空间）。 */
  directory?: string | null
}

export interface FilesController {
  getState(): FilePanelState
  subscribe(listener: () => void): () => void
  /** 切换工作空间：重置全部会话内状态（US1 边界）。 */
  setDirectory(directory: string | null): void
  /** 面板可见性：首次可见时懒加载根目录（打开面板即加载）。 */
  setActive(active: boolean): void
  /** 手动刷新：作废在途请求并重载根目录。 */
  refresh(): void
  /** 展开/折叠目录；首次展开触发懒加载。 */
  toggleExpand(path: string): void
  /** 选中文件（B3 仅选中；预览由 T015+ 渲染编排）。 */
  select(entry: FileEntryView): void
  /** 搜索词（US3 T019 接通请求；B3 仅保持输入受控）。 */
  setQuery(query: string): void
}

const LOAD_ERROR_FALLBACK: RError = { code: 'INTERNAL', message: '加载文件失败' }

export function createFilesController(options: FilesControllerOptions): FilesController {
  let directory: string | null = options.directory ?? null
  let active = false
  let generation = 0
  let requestCounter = 0
  const requestSeq = new Map<string, number>()
  const listeners = new Set<() => void>()
  let state = createInitialFilePanelState()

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
      state = {
        ...createInitialFilePanelState(),
        query: state.query,
        selectedPath: state.selectedPath
      }
      notify()
      loadRoot()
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
    setQuery: (query) => {
      // US3 T019 在此触发防抖搜索与 mode 切换；B3 仅保持输入受控。
      patch({ query })
    }
  }
}

export interface UseFilesOptions {
  /** 活动工作空间绝对路径（null=无）。 */
  directory: string | null
  /** 文件面板当前可见（首次可见时加载根目录）。 */
  active: boolean
}

export interface UseFilesResult {
  state: FilePanelState
  refresh: () => void
  toggleExpand: (path: string) => void
  select: (entry: FileEntryView) => void
  setQuery: (query: string) => void
}

/** preload 桥（renderer 唯一通信入口）；经 globalThis 取用以便测试 tsconfig 无 DOM lib。 */
function bridgeFilesApi(): FilesListApi {
  const holder = globalThis as unknown as {
    riccon?: { files?: FilesListApi }
  }
  const files = holder.riccon?.files
  if (files === undefined) {
    throw new Error('riccon bridge unavailable')
  }
  return files
}

/** React 订阅壳：控制器持有会话内状态；preload 桥为唯一数据通道。 */
export function useFiles(options: UseFilesOptions): UseFilesResult {
  const controller = useMemo(
    () =>
      createFilesController({
        list: (input) => bridgeFilesApi().list(input),
        directory: null
      }),
    // 控制器生命周期 = 组件生命周期；工作空间/可见性经 setDirectory/setActive 同步
    []
  )
  const state = useSyncExternalStore(
    controller.subscribe,
    controller.getState,
    controller.getState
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
      refresh: () => {
        controller.refresh()
      },
      toggleExpand: (path) => {
        controller.toggleExpand(path)
      },
      select: (entry) => {
        controller.select(entry)
      },
      setQuery: (query) => {
        controller.setQuery(query)
      }
    }),
    [controller, state]
  )
}
