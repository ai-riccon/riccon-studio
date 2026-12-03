import type { ScratchWorkspaceRef, SessionView } from '@riccon/shared'
import { zhCN } from '../i18n/zh-CN'

/**
 * 005 T026/T027/T028 scratch 模式纯函数（FR-040(b)(c)(f)）：
 * - 展示名：会话标题优先；无标题 → 「临时工作空间 · MM-DD HH:mm」（绝不回退到绝对路径）
 * - 切换器条目：真实工作空间之外独立分组；按 lastOpenedAt desc（服务端已排序）
 * - 聚合过滤：本地标题搜索；已归档视图仅显示 archived（真实目录仍走 002 引擎语义）
 */

export interface ScratchSwitcherItem {
  path: string
  title: string
  lastOpenedAt: string
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

/** ISO → 「MM-DD HH:mm」（本地时区）；非法回退当前时间格式。 */
export function formatScratchStamp(iso: string): string {
  const date = new Date(iso)
  const safe = Number.isNaN(date.getTime()) ? new Date() : date
  return `${pad(safe.getMonth() + 1)}-${pad(safe.getDate())} ${pad(safe.getHours())}:${pad(
    safe.getMinutes()
  )}`
}

/** 展示名（FR-040(c)）：标题非空用标题；否则时间戳兜底；不含路径。 */
export function scratchDisplayTitle(
  sessionTitle: string | null | undefined,
  lastOpenedAt: string
): string {
  const title = sessionTitle?.trim() ?? ''
  if (title.length > 0) {
    return title
  }
  return zhCN.scratch.fallbackTitle(formatScratchStamp(lastOpenedAt))
}

/** 会话目录 → 标题映射（每个 scratch 目录一个会话；同目录取 updatedAt 最新）。 */
export function latestSessionByDirectory(
  sessions: readonly SessionView[]
): Record<string, SessionView> {
  const map: Record<string, SessionView> = {}
  for (const session of sessions) {
    const existing = map[session.directory]
    if (existing === undefined || session.updatedAt > existing.updatedAt) {
      map[session.directory] = session
    }
  }
  return map
}

/** 构建切换器临时空间条目（标题/兜底；不携带路径展示）。 */
export function buildScratchSwitcherItems(
  workspaces: readonly ScratchWorkspaceRef[],
  sessions: readonly SessionView[]
): ScratchSwitcherItem[] {
  const byDirectory = latestSessionByDirectory(sessions)
  return workspaces.map((workspace) => ({
    path: workspace.path,
    title: scratchDisplayTitle(byDirectory[workspace.path]?.title, workspace.lastOpenedAt),
    lastOpenedAt: workspace.lastOpenedAt
  }))
}

/**
 * 005 T049：切换器标题的会话源 = 后台聚合 ∪ renderer 当前已知的 scratch 目录会话。
 * - 聚合负责未在本会话加载过的目录（真实工作空间激活/重启）；
 * - store 覆盖聚合（同 id 取 store）：新建/重命名后无需等待下一次聚合即可显示标题；
 * - 仅遍历 scratch 目录，真实目录会话不参与。
 */
export function mergeScratchSessionSources(input: {
  aggregated: readonly SessionView[]
  sessionsByWorkspace: Readonly<Record<string, readonly SessionView[]>>
  workspaces: readonly ScratchWorkspaceRef[]
}): SessionView[] {
  const byId = new Map<string, SessionView>()
  for (const session of input.aggregated) {
    byId.set(session.id, session)
  }
  for (const workspace of input.workspaces) {
    for (const session of input.sessionsByWorkspace[workspace.path] ?? []) {
      byId.set(session.id, session)
    }
  }
  return [...byId.values()]
}

/**
 * scratch 模式侧栏过滤：
 * - 已归档视图仅 archived；否则仅非归档
 * - 搜索按标题本地过滤（大小写不敏感；去空白）
 * - 保持输入顺序（调用方已按 updatedAt desc 合并）
 */
export function filterScratchSessions(
  sessions: readonly SessionView[],
  options: { query: string; showArchived: boolean }
): SessionView[] {
  const needle = options.query.trim().toLowerCase()
  return sessions
    .filter((session) => session.archived === options.showArchived)
    .filter((session) => {
      if (needle.length === 0) {
        return true
      }
      const title = session.title.length > 0 ? session.title : '未命名会话'
      return title.toLowerCase().includes(needle)
    })
}
