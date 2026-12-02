import { Input, Modal, message } from 'antd'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type JSX
} from 'react'
import {
  isRError,
  type AttachmentRef,
  type ChatEventBatch,
  type FileEntryView,
  type ModelView,
  type PermissionDecision,
  type PermissionRequestView,
  type RError,
  type SessionView,
  type SettingsTab,
  type WorkspaceStateView
} from '@riccon/shared'
import AppShell, { type SidePanelView } from './app-shell/AppShell'
import { useEngine } from './app-shell/useEngine'
import ContextPanel from './context-panel/ContextPanel'
import FilePanel from './files/FilePanel'
import FilePreview from './files/FilePreview'
import { hasOpenAntdOverlay, shouldClosePreviewOnEscape } from './files/a11y'
import {
  fileContextCopyText,
  toFileActionInput,
  type FileContextMenuAction
} from './files/FileContextMenu'
import { useFiles } from './files/useFiles'
import { overlayToMessage } from './events/apply'
import { createChatStore } from './events/store'
import {
  selectPendingPermissions,
  selectSessionMessages,
  selectSessionPermissionCount,
  selectSessions
} from './events/selectors'
import SettingsModal from './settings/SettingsModal'
import ChatPane from './sessions/ChatPane'
import { zhCN } from './i18n/zh-CN'
import HomeView from './home/HomeView'
import { sendHomePrompt } from './home/home-send'
import { modelUnavailableGuidance } from './models/model-guidance'
import { NoSessionModelPicker } from './sessions/Composer'
import ConnectionBanner from './sessions/ConnectionBanner'
import SessionSidebar from './sessions/SessionSidebar'
import WorkspaceSwitcher from './sessions/WorkspaceSwitcher'
import { useScratchSessions } from './sessions/useScratchSessions'
import * as actions from './sessions/session-actions'
import type { WorkspaceLoadResult, WorkspaceSessionApi } from './sessions/session-actions'
import {
  buildScratchSwitcherItems,
  filterScratchSessions,
  mergeScratchSessionSources
} from './sessions/scratch-mode'

/**
 * 002 应用入口（US1/US2，T017/T018/T021/T023）：
 * - 工作空间最近列表/切换/打开/移除（原生目录对话框；E2E 经 workspaces:add 注入）
 * - 会话列表分组/搜索/已归档筛选；新建/重命名/归档/删除（二次确认）
 * - 启动恢复 activeWorkspacePath + activeSessionByWorkspace（校验/回退并持久化）
 * - 对话面板：历史分页/虚拟滚动 + 流式覆盖 + execution 终态/消息落盘快照刷新
 */

type PromptState = { mode: 'create' } | { mode: 'rename'; session: SessionView } | null

export default function App(): JSX.Element {
  const api = useMemo(() => window.riccon as unknown as WorkspaceSessionApi, [])
  const refreshRef = useRef<() => void>(() => undefined)
  const store = useMemo(
    () =>
      createChatStore({
        onRefresh: () => {
          refreshRef.current()
        }
      }),
    []
  )
  const chatState = useSyncExternalStore(store.subscribe, store.getState, store.getState)

  const { state: engineState, loading, error: engineError, restarting, restart } = useEngine()
  const [workspaceState, setWorkspaceState] = useState<WorkspaceStateView | null>(null)
  const [activeSessionID, setActiveSessionID] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [showArchived, setShowArchived] = useState(false)
  const [sessionsLoading, setSessionsLoading] = useState(false)
  const [error, setError] = useState<RError | null>(null)
  const [promptState, setPromptState] = useState<PromptState>(null)
  const [promptTitle, setPromptTitle] = useState('')
  /** 003 US2：新建会话的临时模型选择（null = 跟随 settings 默认；不写回）。 */
  const [createModel, setCreateModel] = useState<{ providerID: string; id: string } | null>(null)
  const [createModelDefault, setCreateModelDefault] = useState<{
    providerID: string
    id: string
  } | null>(null)
  const [createModelOptions, setCreateModelOptions] = useState<ModelView[]>([])
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('engine')
  /** 004 T013：右栏视图（上下文/工作区文件）；打开文件视图时懒加载根目录。 */
  const [sidePanelView, setSidePanelView] = useState<SidePanelView>('context')
  /** 消息落盘/生成终态触发 chat:refresh 后 +1 → ChatPane 合并最新一页（工具名/终态补齐）。 */
  const [chatRefreshToken, setChatRefreshToken] = useState(0)
  const [composerAttachments, setComposerAttachments] = useState<AttachmentRef[]>([])
  const refreshDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  /** 005 T022：文件选择令牌（+1 → AppShell 关闭覆盖式文件树）。 */
  const [treeOverlayCloseToken, setTreeOverlayCloseToken] = useState(0)
  /** 005 T042：运行中计时起点（busy/retry 时由顶栏格式化）。 */
  const [busyStartedAt, setBusyStartedAt] = useState<number | null>(null)
  /** 005：主页模型目录/默认模型（只读 chip 与「无启用模型」引导）。 */
  const [homeModels, setHomeModels] = useState<ModelView[]>([])
  const [homeDefaultModel, setHomeDefaultModel] = useState<{
    providerID: string
    id: string
  } | null>(null)
  const [homeModelsLoading, setHomeModelsLoading] = useState(false)
  const [homeError, setHomeError] = useState<RError | null>(null)

  const workspacePath = workspaceState?.activeWorkspacePath ?? null
  const workspaceName =
    workspacePath === null
      ? null
      : (workspaceState?.workspaces.find((workspace) => workspace.path === workspacePath)?.name ??
        zhCN.scratch.label)
  const workspacePaths = workspaceState?.workspaces.map((workspace) => workspace.path) ?? []
  const workspacePathsKey = workspacePaths.join('|')
  const engineReady = engineState?.status === 'ready'
  /** 005：活动路径是否为真实目录（否则处于 scratch 模式：含 null 与临时空间）。 */
  const activeIsRealWorkspace =
    workspacePath !== null && workspacePaths.includes(workspacePath)
  const scratchActive = !activeIsRealWorkspace
  const selectionRestoredRef = useRef(false)
  const workspacePathsRef = useRef<string[]>([])
  workspacePathsRef.current = workspacePaths
  const previousConnectionStatusRef = useRef<string | null>(null)
  /** 004 T013：文件面板树加载编排（文件视图可见或预览打开时加载；工作空间切换重置）。 */
  const filesView = useFiles({
    directory: workspacePath,
    active: sidePanelView === 'files',
    canPreview: () => {
      const width = (globalThis as { innerWidth?: number }).innerWidth
      return typeof width !== 'number' || width >= 1000
    },
    onPreviewBlocked: () => {
      void message.warning(zhCN.layout.previewBlocked)
    }
  })
  /** 004 T017：预览状态驱动中央画布主视图；关闭后对话画布恢复（保持挂载 → 滚动位置保留）。 */
  const filePreviewState = filesView.previewState
  const filePreviewActive = filePreviewState.status !== 'idle'
  const previewTarget = filePreviewState.target
  /** 本地（bundled）工作空间才展示「用系统应用打开」；外部模式由 main 拒绝。 */
  const localFileActions = engineState?.mode === 'bundled'

  /**
   * 005 T049：切换器标题源独立于当前模式——只要存在 scratch 索引且引擎就绪，
   * 即后台并行（≤20 目录）聚合每目录最新会话标题；真实工作空间激活时同样生效。
   */
  const scratchTitleState = useScratchSessions({
    workspaces: workspaceState?.scratchWorkspaces ?? [],
    active: engineReady === true && (workspaceState?.scratchWorkspaces.length ?? 0) > 0,
    archived: false
  })
  /** 005 T027：归档视图聚合（仅 scratch 模式且查看已归档时）。 */
  const scratchArchivedState = useScratchSessions({
    workspaces: workspaceState?.scratchWorkspaces ?? [],
    active: engineReady === true && scratchActive && showArchived,
    archived: true
  })
  const scratchSessionsState = showArchived ? scratchArchivedState : scratchTitleState
  /**
   * 005：scratch 模式下侧栏聚合全部临时会话；当前活动目录的 store 会话优先覆盖
   * （主页首次发送后立即可见，无需等待聚合刷新）。
   */
  const realSessions = workspacePath !== null ? selectSessions(chatState, workspacePath) : []
  const scratchMergedSessions = useMemo(() => {
    if (!scratchActive) {
      return realSessions
    }
    const byId = new Map<string, SessionView>()
    for (const session of scratchSessionsState.sessions) {
      byId.set(session.id, session)
    }
    for (const session of realSessions) {
      byId.set(session.id, session)
    }
    return [...byId.values()].sort(
      (a, b) =>
        b.updatedAt - a.updatedAt ||
        (a.directory < b.directory ? -1 : a.directory > b.directory ? 1 : 0)
    )
  }, [scratchActive, realSessions, scratchSessionsState.sessions])
  /** 005 T027：scratch 模式本地标题搜索 + 已归档过滤；真实目录保持 002 引擎语义。 */
  const sessions = useMemo(
    () =>
      scratchActive
        ? filterScratchSessions(scratchMergedSessions, { query: search, showArchived })
        : scratchMergedSessions,
    [scratchActive, scratchMergedSessions, search, showArchived]
  )
  /**
   * 005 T026/T049：切换器临时空间条目——后台聚合（≤20 目录）∪ 当前已知 scratch 会话；
   * 与当前模式无关；时间戳仅在该目录尚无会话标题时兜底；不携带路径展示。
   */
  const scratchSwitcherItems = useMemo(
    () =>
      buildScratchSwitcherItems(
        workspaceState?.scratchWorkspaces ?? [],
        mergeScratchSessionSources({
          aggregated: scratchTitleState.sessions,
          sessionsByWorkspace: chatState.sessionsByWorkspace,
          workspaces: workspaceState?.scratchWorkspaces ?? []
        })
      ),
    [
      workspaceState?.scratchWorkspaces,
      scratchTitleState.sessions,
      chatState.sessionsByWorkspace
    ]
  )

  /** 005 T028：聚合中单条临时空间失败（目录缺失/引擎不可用）→ 跳过并提示一次。 */
  const scratchWarningRef = useRef('')
  useEffect(() => {
    const failed = scratchSessionsState.failedCount
    if (!scratchActive || failed === 0) {
      scratchWarningRef.current = ''
      return
    }
    const signature = `${failed}:${scratchSessionsState.error?.code ?? ''}`
    if (scratchWarningRef.current !== signature) {
      scratchWarningRef.current = signature
      void message.warning(zhCN.scratch.unavailableCount(failed))
    }
  }, [scratchActive, scratchSessionsState.failedCount, scratchSessionsState.error])

  /** T022：复制文本（renderer Clipboard API；不经过 main）。 */
  const copyTextToClipboard = async (text: string): Promise<void> => {
    try {
      const clipboard = (
        globalThis as {
          navigator?: { clipboard?: { writeText?: (value: string) => Promise<void> } }
        }
      ).navigator?.clipboard
      if (clipboard?.writeText === undefined) {
        throw new Error('clipboard unavailable')
      }
      await clipboard.writeText(text)
      void message.success(zhCN.files.copied)
    } catch {
      void message.error(zhCN.files.copyFailed)
    }
  }

  const copyPreviewPath = async (relative: boolean): Promise<void> => {
    if (previewTarget === null) {
      return
    }
    await copyTextToClipboard(
      fileContextCopyText(previewTarget.directory, previewTarget.path, relative)
    )
  }

  /** T022：树/搜索行右键菜单动作（复制走 Clipboard；reveal/open 仅经 main files:*）。 */
  const handleFileAction = async (
    action: FileContextMenuAction,
    entry: FileEntryView
  ): Promise<void> => {
    if (workspacePath === null) {
      return
    }
    if (action === 'copyPath' || action === 'copyRelativePath') {
      await copyTextToClipboard(
        fileContextCopyText(workspacePath, entry.path, action === 'copyRelativePath')
      )
      return
    }
    const input = toFileActionInput(workspacePath, entry.path, action)
    try {
      const result =
        action === 'reveal'
          ? await window.riccon.files.reveal(input)
          : await window.riccon.files.open(input)
      if (isRError(result)) {
        void message.error(result.message)
      }
    } catch (caught) {
      if (isRError(caught)) {
        void message.error(caught.message)
      }
    }
  }

  const openPreviewWithSystem = async (): Promise<void> => {
    if (previewTarget === null) {
      return
    }
    try {
      const result = await window.riccon.files.open({
        directory: previewTarget.directory,
        path: previewTarget.path
      })
      if (isRError(result)) {
        void message.error(result.message)
      }
    } catch (caught) {
      if (isRError(caught)) {
        void message.error(caught.message)
      }
    }
  }

  const handleChatError = useCallback((caught: unknown) => {
    if (isRError(caught)) {
      setError(caught)
      // 003 T042：无可用模型 → 引导「设置 → 模型」配置（可操作提示）
      const guidance = modelUnavailableGuidance(caught)
      if (guidance !== null) {
        message.warning(guidance)
      } else {
        message.error(caught.message)
      }
    }
  }, [])

  const refreshWorkspacePermissions = useCallback(
    async (paths: string[]): Promise<void> => {
      await Promise.all(
        paths.map(async (path) => {
          try {
            const result = await window.riccon.chat.listPendingPermissions({ directory: path })
            if (!isRError(result)) {
              store.hydrateWorkspacePermissions(path, result)
            }
          } catch {
            // 单空间失败不阻塞其他空间；事件/重连会再次补齐
          }
        })
      )
    },
    [store]
  )

  const applyLoadResult = useCallback(
    (result: WorkspaceLoadResult) => {
      setWorkspaceState(result.state)
      setActiveSessionID(result.activeSessionID)
      setSearch('')
      setShowArchived(false)
      setError(null)
      if (result.state.activeWorkspacePath !== null) {
        store.mergeSessions(result.state.activeWorkspacePath, result.sessions)
        void refreshWorkspacePermissions([result.state.activeWorkspacePath])
      }
    },
    [store, refreshWorkspacePermissions]
  )

  const reloadSessions = useCallback(
    async (
      directory: string,
      options: { search?: string; archived?: boolean } = {}
    ): Promise<SessionView[]> => {
      setSessionsLoading(true)
      try {
        const sessions = await actions.listSessionsFiltered(api, directory, {
          search: options.search ?? search,
          archived: options.archived ?? showArchived
        })
        store.mergeSessions(directory, sessions)
        return sessions
      } catch (caught) {
        handleChatError(caught)
        return []
      } finally {
        setSessionsLoading(false)
      }
    },
    [api, store, search, showArchived, handleChatError]
  )

  // 启动恢复（activeWorkspacePath + 选中会话；失败不阻塞）
  useEffect(() => {
    let alive = true
    void (async () => {
      try {
        const restored = await actions.restoreWorkspace(api)
        if (!alive) {
          return
        }
        setWorkspaceState(restored.state)
        setActiveSessionID(restored.activeSessionID)
        if (restored.state.activeWorkspacePath !== null) {
          store.mergeSessions(restored.state.activeWorkspacePath, restored.sessions)
        }
        if (restored.error !== undefined) {
          setError(restored.error)
        }
      } catch (caught) {
        if (alive) {
          handleChatError(caught)
        }
      }
    })()
    return () => {
      alive = false
    }
  }, [api, store, handleChatError])

  // 初始化连接状态（T048③）：renderer 重载后主进程事件桥可能已 connected 且无新推送，
  // 主动读取一次，避免横幅长期停留在“正在连接引擎…”。
  useEffect(() => {
    let alive = true
    void window.riccon.chat
      .getConnection()
      .then((connection) => {
        if (alive && !isRError(connection)) {
          store.applyConnection(connection)
        }
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [store])

  // 事件/连接订阅（main 批处理事件 → 单一 store）
  useEffect(() => {
    const offEvents = window.riccon.onChatEvents((batch: ChatEventBatch) => {
      store.applyBatch(batch)
      // message.updated：消息已落盘 → 拉快照补齐完整 parts/工具名（T023）；
      // 防抖避免同一消息多次 content.updated 造成重复刷新。
      if (batch.events.some((event) => event.type === 'message.updated')) {
        if (refreshDebounceRef.current !== null) {
          clearTimeout(refreshDebounceRef.current)
        }
        refreshDebounceRef.current = setTimeout(() => {
          refreshDebounceRef.current = null
          refreshRef.current()
        }, 120)
      }
    })
    const offConnection = window.riccon.onChatConnection((connection) => {
      store.applyConnection(connection)
    })
    return () => {
      if (refreshDebounceRef.current !== null) {
        clearTimeout(refreshDebounceRef.current)
        refreshDebounceRef.current = null
      }
      offEvents()
      offConnection()
    }
  }, [store])

  // 启动/最近工作空间变化：对每个最近空间拉取待处理权限（≤10，跨空间角标）
  useEffect(() => {
    if (!engineReady || workspacePathsKey.length === 0) {
      return
    }
    void refreshWorkspacePermissions(workspacePathsKey.split('|'))
  }, [engineReady, workspacePathsKey, refreshWorkspacePermissions])

  // 连接恢复（双路径）：reconnected=true 或 非 connected→connected（引擎重启）都补齐权限
  useEffect(() => {
    const status = chatState.connection.status
    const previous = previousConnectionStatusRef.current
    if (previous !== null && previous !== 'connected' && status === 'connected') {
      void refreshWorkspacePermissions(workspacePathsRef.current)
    }
    previousConnectionStatusRef.current = status
  }, [chatState.connection, refreshWorkspacePermissions])

  // 搜索（引擎 search，防抖）/ 已归档筛选变化 → 重新查询（真实目录 002 语义；scratch 本地过滤）
  useEffect(() => {
    if (workspacePath === null || !engineReady || scratchActive) {
      return
    }
    const timer = setTimeout(
      () => {
        void reloadSessions(workspacePath)
      },
      search.trim().length > 0 ? 200 : 0
    )
    return () => {
      clearTimeout(timer)
    }
  }, [workspacePath, search, showArchived, reloadSessions, engineReady, scratchActive])

  // 引擎首次就绪后恢复会话列表（005 FR-039(c)：不自动打开上次会话，activeSessionID 保持 null）
  // 仅启动时执行一次：无活动工作空间也标记完成，避免首次 scratch/目录激活时误清空用户选择。
  useEffect(() => {
    if (!engineReady || workspaceState === null || selectionRestoredRef.current) {
      return
    }
    selectionRestoredRef.current = true
    if (workspacePath === null) {
      setActiveSessionID(null)
      return
    }
    void (async () => {
      try {
        const sessions = await actions.listSessionsFiltered(api, workspacePath)
        store.mergeSessions(workspacePath, sessions)
        setError(null)
      } catch (caught) {
        selectionRestoredRef.current = false
        handleChatError(caught)
      }
    })()
  }, [engineReady, workspaceState, workspacePath, api, store, handleChatError])

  refreshRef.current = () => {
    if (workspacePath === null) {
      return
    }
    void window.riccon.chat
      .refresh({
        directory: workspacePath,
        ...(activeSessionID !== null ? { sessionID: activeSessionID } : {})
      })
      .then((result) => {
        if (!isRError(result)) {
          store.hydrate(result)
          setChatRefreshToken((token) => token + 1)
          // 快照 counts 可能包含非当前会话的待处理权限：同步 hydrate 条目，避免「有角标无卡片」
          void refreshWorkspacePermissions([result.workspacePath])
        }
      })
      .catch(() => undefined)
  }

  useEffect(() => {
    const off = window.riccon.onNavigateSettings((payload) => {
      setSettingsTab(payload.tab)
      setSettingsOpen(true)
    })
    return off
  }, [])

  // 004 T013：应用菜单「打开工作区文件」/CmdOrCtrl+Shift+E → 切换到文件视图（AppShell 负责展开右栏）
  useEffect(() => {
    const off = window.riccon.onNavigateFiles(() => {
      setSidePanelView('files')
    })
    return off
  }, [])

  // 004 T026：Esc 返回/关闭预览（焦点常在文件树 → 窗口级监听；浮层打开时让位给浮层自身）
  useEffect(() => {
    if (!filePreviewActive) {
      return
    }
    const scope = globalThis as unknown as {
      addEventListener?: (type: 'keydown', listener: (event: KeyboardEvent) => void) => void
      removeEventListener?: (type: 'keydown', listener: (event: KeyboardEvent) => void) => void
      document?: Document | null
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (
        !shouldClosePreviewOnEscape(event, {
          overlayOpen: hasOpenAntdOverlay(scope.document ?? null)
        })
      ) {
        return
      }
      event.preventDefault()
      filesView.closePreview()
    }
    scope.addEventListener?.('keydown', onKeyDown)
    return () => {
      scope.removeEventListener?.('keydown', onKeyDown)
    }
  }, [filePreviewActive, filesView])

  const updateActiveSelection = (path: string, sessionID: string | null): void => {
    setActiveSessionID(sessionID)
    setWorkspaceState((previous) =>
      previous === null
        ? previous
        : {
            ...previous,
            activeSessionByWorkspace: {
              ...previous.activeSessionByWorkspace,
              [path]: sessionID
            }
          }
    )
  }

  // 005：主页模型目录/默认模型（只读 chip；models:invalidate 时重拉）
  useEffect(() => {
    if (!engineReady) {
      return
    }
    let cancelled = false
    const load = async (): Promise<void> => {
      setHomeModelsLoading(true)
      try {
        const [settingsResult, modelsResult] = await Promise.all([
          window.riccon.settings.get(),
          window.riccon.models.listModels()
        ])
        if (cancelled) {
          return
        }
        if (!isRError(settingsResult)) {
          setHomeDefaultModel(settingsResult.models?.defaultModel ?? null)
        }
        if (!isRError(modelsResult)) {
          setHomeModels(modelsResult)
        }
      } catch {
        // 目录不可用：保持空列表（发送禁用 + 引导）
      } finally {
        if (!cancelled) {
          setHomeModelsLoading(false)
        }
      }
    }
    void load()
    const off = window.riccon.onModelsInvalidate(() => {
      void load()
    })
    return () => {
      cancelled = true
      off()
    }
  }, [engineReady])

  // 005 T012：主页发送编排（真实目录 → createSession+sendPrompt；否则 scratch）
  const handleHomeSend = async (text: string): Promise<boolean> => {
    setHomeError(null)
    try {
      const outcome = await sendHomePrompt(
        {
          createScratch: async () => await api.workspaces.createScratch(),
          createSession: async (input) => await actions.createSession(api, input),
          sendPrompt: async (input) => {
            const result = await window.riccon.chat.sendPrompt(input)
            if (isRError(result)) {
              throw result
            }
            return result
          }
        },
        {
          text,
          activeWorkspacePath: workspacePath,
          realWorkspacePaths: workspacePaths
        }
      )
      if (outcome.workspaceState !== null) {
        setWorkspaceState(outcome.workspaceState)
      }
      updateActiveSelection(outcome.directory, outcome.session.id)
      store.mergeSessions(outcome.directory, [outcome.session])
      if (outcome.session.defaultModelFallback === true) {
        void message.warning(zhCN.models.defaultFallbackHint)
      }
      await reloadSessions(outcome.directory, { search: '', archived: false })
      return true
    } catch (caught) {
      if (isRError(caught)) {
        setHomeError(caught)
        handleChatError(caught)
      }
      return false
    }
  }

  const handleOpenWorkspace = async (): Promise<void> => {
    try {
      const result = await actions.openWorkspace(api)
      if (result !== null) {
        applyLoadResult(result)
      }
    } catch (caught) {
      handleChatError(caught)
    }
  }

  const handleSelectWorkspace = async (path: string): Promise<void> => {
    if (workspaceState === null || path === workspaceState.activeWorkspacePath) {
      return
    }
    try {
      applyLoadResult(await actions.selectWorkspace(api, workspaceState, path))
    } catch (caught) {
      handleChatError(caught)
    }
  }

  const handleRemoveWorkspace = async (path: string): Promise<void> => {
    try {
      const result = await actions.removeWorkspace(api, path)
      setWorkspaceState(result.state)
      if (result.activeCleared) {
        // 005 T028：移除当前临时空间 → 主页；下次发送自动重建
        setActiveSessionID(null)
        setSearch('')
        setShowArchived(false)
        store.mergeSessions(path, [])
      }
    } catch (caught) {
      handleChatError(caught)
    }
  }

  /** 005 T026：选中临时空间 → setActive + 打开其最新会话；无会话回主页。 */
  const handleSelectScratchWorkspace = async (path: string): Promise<void> => {
    try {
      const result = await actions.selectScratchWorkspace(api, path)
      setWorkspaceState(result.state)
      store.mergeSessions(path, result.sessions)
      setActiveSessionID(result.activeSessionID)
      setSearch('')
      setShowArchived(false)
      void refreshWorkspacePermissions([path])
    } catch (caught) {
      // 目录缺失/引擎失败：跳过该临时空间并提示，不阻塞真实工作空间
      setActiveSessionID(null)
      if (isRError(caught)) {
        void message.error(zhCN.scratch.selectFailed)
      }
      handleChatError(caught)
    }
  }

  const handleSelectSession = async (sessionID: string): Promise<void> => {
    const target = sessions.find((session) => session.id === sessionID)
    try {
      let path = workspacePath
      // 005 T012：scratch 模式下选中聚合会话 → setActive(scratch) + setActiveSession + 打开
      if (scratchActive && (path === null || (target !== undefined && target.directory !== path))) {
        const targetPath = target?.directory ?? path
        if (targetPath === null) {
          return
        }
        const state = await api.workspaces.setActive({ path: targetPath })
        if (isRError(state)) {
          throw state
        }
        setWorkspaceState(state)
        path = targetPath
      }
      if (path === null) {
        return
      }
      await actions.selectSession(api, path, sessionID)
      updateActiveSelection(path, sessionID)
      // 切换会话时补齐该空间待处理权限（快照 counts 与卡片条目保持一致）
      void refreshWorkspacePermissions([path])
    } catch (caught) {
      handleChatError(caught)
    }
  }

  const openCreatePrompt = (): void => {
    setPromptState({ mode: 'create' })
    setPromptTitle('')
    setCreateModel(null)
    setCreateModelDefault(null)
    setCreateModelOptions([])
    // 003 US2：读取默认模型与可选模型（加载失败不阻断创建，main 仍注入默认模型）
    void (async () => {
      try {
        const [settingsResult, modelsResult] = await Promise.all([
          window.riccon.settings.get(),
          window.riccon.models.listModels()
        ])
        if (!isRError(settingsResult)) {
          setCreateModelDefault(settingsResult.models?.defaultModel ?? null)
        }
        if (!isRError(modelsResult)) {
          setCreateModelOptions(modelsResult)
        }
      } catch {
        // 选择器不可用：保持“跟随默认”
      }
    })()
  }

  const openRenamePrompt = (session: SessionView): void => {
    setPromptState({ mode: 'rename', session })
    setPromptTitle(session.title)
  }

  const submitPrompt = async (): Promise<void> => {
    if (promptState === null) {
      return
    }
    try {
      if (promptState.mode === 'create') {
        // 005 T045：scratch/未选真实目录 → 先创建全新临时空间（一会话一目录），不复用当前 scratch
        const target = await actions.resolveNewSessionDirectory(api, {
          activeWorkspacePath: workspacePath,
          realWorkspacePaths: workspacePaths
        })
        if (target.state !== null) {
          setWorkspaceState(target.state)
        }
        const session = await actions.createSession(api, {
          directory: target.directory,
          title: promptTitle,
          ...(createModel !== null ? { model: createModel } : {})
        })
        // 003 US2：默认模型失效回退提示（每次创建仅提示一次）
        if (session.defaultModelFallback === true) {
          void message.warning(zhCN.models.defaultFallbackHint)
        }
        setCreateModel(null)
        updateActiveSelection(target.directory, session.id)
        setSearch('')
        setShowArchived(false)
        store.mergeSessions(target.directory, [session])
        await reloadSessions(target.directory, { search: '', archived: false })
      } else {
        if (workspacePath === null) {
          return
        }
        await actions.renameSession(api, promptState.session.id, promptTitle)
        await reloadSessions(workspacePath)
      }
      setPromptState(null)
      setPromptTitle('')
    } catch (caught) {
      handleChatError(caught)
    }
  }

  const handleArchive = async (session: SessionView): Promise<void> => {
    if (workspacePath === null) {
      return
    }
    try {
      const result = await actions.setSessionArchived(api, {
        directory: workspacePath,
        session,
        archived: !session.archived,
        currentSessionID: activeSessionID
      })
      updateActiveSelection(workspacePath, result.activeSessionID)
      if (showArchived) {
        await reloadSessions(workspacePath, { archived: true })
      } else {
        store.mergeSessions(workspacePath, result.sessions)
      }
    } catch (caught) {
      handleChatError(caught)
    }
  }

  const handleDelete = (session: SessionView): void => {
    Modal.confirm({
      title: '删除会话？',
      content: `「${actions.sessionTitle(session)}」将被永久删除，此操作不可恢复。`,
      okText: '删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        if (workspacePath === null) {
          return
        }
        try {
          const result = await actions.deleteSessionFlow(api, {
            directory: workspacePath,
            session,
            currentSessionID: activeSessionID
          })
          updateActiveSelection(workspacePath, result.activeSessionID)
          if (showArchived) {
            await reloadSessions(workspacePath, { archived: true })
          } else {
            store.mergeSessions(workspacePath, result.sessions)
          }
        } catch (caught) {
          // T052：引擎端已不存在（并发删除）→ 重载列表/选中回退，并保留「已不存在」提示
          if (isRError(caught) && caught.code === 'CHAT_SESSION_NOT_FOUND') {
            try {
              const selection = await actions.loadWorkspaceSelection(
                api,
                workspacePath,
                activeSessionID
              )
              updateActiveSelection(workspacePath, selection.activeSessionID)
              if (showArchived) {
                await reloadSessions(workspacePath, { archived: true })
              } else {
                store.mergeSessions(workspacePath, selection.sessions)
              }
            } catch {
              // 刷新失败不覆盖原始「已不存在」错误提示
            }
          }
          handleChatError(caught)
        }
      }
    })
  }

  const handleDecidePermission = async (
    request: PermissionRequestView,
    decision: PermissionDecision
  ): Promise<boolean> => {
    try {
      const result = await window.riccon.chat.replyPermission({
        sessionID: request.sessionID,
        requestID: request.id,
        decision
      })
      if (isRError(result)) {
        message.error(result.message)
        return false
      }
      await refreshWorkspacePermissions(workspacePathsRef.current)
      refreshRef.current()
      return true
    } catch (caught) {
      if (isRError(caught)) {
        message.error(caught.message)
      }
      return false
    }
  }

  const activeSession =
    activeSessionID === null ? null : (sessions.find((session) => session.id === activeSessionID) ?? null)
  const busy =
    activeSession !== null &&
    (activeSession.status === 'busy' || activeSession.status === 'retry')

  // 005 T042：运行中计时起点（顶栏胶囊显示 0m00s 起）
  useEffect(() => {
    if (busy) {
      setBusyStartedAt((previous) => previous ?? Date.now())
    } else {
      setBusyStartedAt(null)
    }
  }, [busy])
  const liveOverlays =
    activeSessionID === null
      ? []
      : Object.values(chatState.streaming)
          .filter((overlay) => overlay.sessionID === activeSessionID)
          .map(overlayToMessage)
  const activePendingPermissions =
    activeSessionID === null ? [] : selectPendingPermissions(chatState, activeSessionID)
  const contextMessages =
    activeSessionID === null ? [] : selectSessionMessages(chatState, activeSessionID)
  const permissionCountBySession: Record<string, number> = {}
  for (const session of sessions) {
    permissionCountBySession[session.id] = selectSessionPermissionCount(chatState, session.id)
  }

  /** 005 T047：新建会话禁用原因（引擎未就绪 / 无工作空间），作为按钮可读提示。 */
  const createSessionDisabledReason =
    engineState?.status !== 'ready'
      ? '引擎未就绪，请等待引擎启动完成再新建会话'
      : workspacePath === null
        ? '请先打开工作空间，或从主页发送消息创建临时空间'
        : null

  const sidebar = (
    <div className="ric-sidebar__stack">
      {error !== null ? (
        <div className="ric-sidebar__error" role="alert">
          {error.message}
        </div>
      ) : null}
      <SessionSidebar
        sessions={sessions}
        activeSessionID={activeSessionID}
        search={search}
        showArchived={showArchived}
        loading={
          sessionsLoading || (scratchActive && scratchSessionsState.status === 'loading')
        }
        disabled={workspacePath === null || engineState?.status !== 'ready'}
        createDisabledReason={createSessionDisabledReason}
        permissionCountBySession={permissionCountBySession}
        onSearchChange={setSearch}
        onToggleArchived={() => setShowArchived((value) => !value)}
        onCreate={openCreatePrompt}
        onSelectSession={(sessionID) => {
          void handleSelectSession(sessionID)
        }}
        onRename={openRenamePrompt}
        onArchive={(session) => {
          void handleArchive(session)
        }}
        onDelete={handleDelete}
      />
    </div>
  )

  const workspaceCard = (
    <WorkspaceSwitcher
      workspaces={workspaceState?.workspaces ?? []}
      scratchWorkspaces={scratchSwitcherItems}
      activeWorkspacePath={workspacePath}
      permissionCountByWorkspace={chatState.permissionCountByWorkspace}
      onSelect={(path) => {
        void handleSelectWorkspace(path)
      }}
      onRemove={(path) => {
        void handleRemoveWorkspace(path)
      }}
      onSelectScratch={(path) => {
        void handleSelectScratchWorkspace(path)
      }}
      onRemoveScratch={(path) => {
        void handleRemoveWorkspace(path)
      }}
      onOpenDialog={() => {
        void handleOpenWorkspace()
      }}
    />
  )

  return (
    <>
      <AppShell
        engineState={engineState}
        engineLoading={loading}
        engineError={engineError}
        restarting={restarting}
        onRestart={() => {
          void restart()
        }}
        onOpenSettings={() => setSettingsOpen(true)}
        breadcrumb={{
          workspace: workspaceName,
          session: activeSession !== null ? actions.sessionTitle(activeSession) : null
        }}
        sessionStatus={
          activeSession !== null
            ? {
                status: activeSession.status,
                ...(busyStartedAt !== null ? { startedAt: busyStartedAt } : {})
              }
            : null
        }
        isHome={activeSession === null}
        onPreviewTooNarrow={() => {
          filesView.closePreview()
          void message.warning(zhCN.layout.previewClosed)
        }}
        treeOverlayCloseToken={treeOverlayCloseToken}
        workspaceCard={workspaceCard}
        sidePanelView={sidePanelView}
        onToggleFiles={() => {
          setSidePanelView((view) => (view === 'files' ? 'context' : 'files'))
        }}
        previewActive={filePreviewActive}
        filePreview={
          filePreviewActive ? (
            <FilePreview
              state={filePreviewState}
              localActions={localFileActions}
              onClose={filesView.closePreview}
              onRefresh={filesView.refreshPreview}
              onCopyPath={() => {
                void copyPreviewPath(false)
              }}
              onOpenWithSystem={() => {
                void openPreviewWithSystem()
              }}
            />
          ) : undefined
        }
        files={
          <FilePanel
            view={filesView.state}
            workspacePath={workspacePath}
            onRefresh={filesView.refresh}
            onToggleExpand={filesView.toggleExpand}
            onSelect={(entry) => {
              filesView.openFile(entry)
              // 005 T022：选中文件后关闭覆盖式文件树（四栏列/右侧面板不受影响）
              setTreeOverlayCloseToken((token) => token + 1)
            }}
            onQueryChange={filesView.setQuery}
            localActions={localFileActions}
            onFileAction={(action, entry) => {
              void handleFileAction(action, entry)
            }}
          />
        }
        sidebar={sidebar}
        context={
          <ContextPanel
            session={activeSession}
            messages={contextMessages}
            pendingPermissions={activePendingPermissions}
            attachments={composerAttachments}
            workspacePath={workspacePath}
            sessionCount={sessions.length}
            scratchWorkspace={scratchActive && workspacePath !== null}
            usage={activeSession !== null ? (chatState.sessionUsage[activeSession.id] ?? null) : null}
          />
        }
        chat={
          activeSession !== null ? (
            <div className="ric-chat-stack">
              <ConnectionBanner
                connection={chatState.connection}
                engineReady={engineReady}
                onRetry={() => {
                  void restart()
                }}
              />
              <ChatPane
                session={activeSession}
                busy={busy}
                liveOverlays={liveOverlays}
                pendingPermissions={activePendingPermissions}
                onDecidePermission={handleDecidePermission}
                refreshToken={chatRefreshToken}
                onAfterSend={() => refreshRef.current()}
                onAttachmentsChange={setComposerAttachments}
              />
            </div>
          ) : (
            <div className="ric-chat-stack">
              <ConnectionBanner
                connection={chatState.connection}
                engineReady={engineReady}
                onRetry={() => {
                  void restart()
                }}
              />
              {engineReady ? (
                <HomeView
                  engineReady={engineReady}
                  models={homeModels}
                  modelsLoading={homeModelsLoading}
                  defaultModel={homeDefaultModel}
                  attachmentsEnabled={activeIsRealWorkspace}
                  error={homeError}
                  onSend={handleHomeSend}
                  onOpenModelSettings={() => {
                    setSettingsTab('models')
                    setSettingsOpen(true)
                  }}
                />
              ) : null}
            </div>
          )
        }
      />
      <Modal
        open={promptState !== null}
        title={promptState?.mode === 'rename' ? '重命名会话' : '新建会话'}
        okText="确定"
        cancelText="取消"
        onOk={() => {
          void submitPrompt()
        }}
        onCancel={() => {
          setPromptState(null)
          setPromptTitle('')
          setCreateModel(null)
        }}
      >
        <Input
          aria-label="会话标题"
          placeholder="会话标题（可留空自动命名）"
          value={promptTitle}
          maxLength={120}
          onChange={(event) => setPromptTitle(event.target.value)}
          onPressEnter={() => {
            void submitPrompt()
          }}
        />
        {promptState?.mode === 'create' ? (
          <div style={{ marginTop: 12 }}>
            <NoSessionModelPicker
              models={createModelOptions}
              value={
                createModel ??
                (createModelDefault !== null &&
                createModelOptions.some(
                  (model) =>
                    model.enabled &&
                    model.providerID === createModelDefault.providerID &&
                    model.id === createModelDefault.id
                )
                  ? createModelDefault
                  : null)
              }
              onChange={setCreateModel}
            />
          </div>
        ) : null}
      </Modal>
      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        activeTab={settingsTab}
        onTabChange={setSettingsTab}
        workspacePath={workspacePath}
      />
    </>
  )
}
