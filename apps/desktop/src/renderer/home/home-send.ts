import {
  isRError,
  type CreateScratchWorkspaceResult,
  type CreateSessionResult,
  type RError,
  type WorkspaceStateView
} from '@riccon/shared'

/**
 * 005 T012 主页发送编排（FR-039(d)、FR-040(a)、research R7）：
 * - 有真实活动目录 → 直接在该目录建会话；
 * - 活动路径为已索引 scratch → 复用该临时空间；
 * - 否则 `workspaces.createScratch()` → 在新 scratch 目录建会话 → 发送；
 * - 会话标题留空（引擎自动命名）；createSession 内部由 actions 持久化选中会话。
 * 失败以 RError 抛出（不在此吞错）：调用方保留草稿并提示。
 */

export interface HomeSendDeps {
  createScratch(): Promise<CreateScratchWorkspaceResult | RError>
  /** actions.createSession 已解包 RError 并持久化 activeSession（失败抛 RError）。 */
  createSession(input: { directory: string; title: string }): Promise<CreateSessionResult>
  sendPrompt(input: { sessionID: string; text: string }): Promise<{ accepted: boolean }>
}

export interface HomeSendInput {
  text: string
  activeWorkspacePath: string | null
  realWorkspacePaths: readonly string[]
  scratchWorkspacePaths: readonly string[]
}

export interface HomeSendOutcome {
  directory: string
  session: CreateSessionResult
  /** 新建 scratch 时的最新 WorkspaceStateView（供 App 更新侧栏/切换器）；复用时为 null。 */
  workspaceState: WorkspaceStateView | null
}

export async function sendHomePrompt(
  deps: HomeSendDeps,
  input: HomeSendInput
): Promise<HomeSendOutcome> {
  const text = input.text.trim()
  if (text.length === 0) {
    throw { code: 'CHAT_INVALID_INPUT', message: '消息不能为空' } satisfies RError
  }

  let directory = input.activeWorkspacePath
  let workspaceState: WorkspaceStateView | null = null
  const activeIsReal = directory !== null && input.realWorkspacePaths.includes(directory)
  const activeIsScratch = directory !== null && input.scratchWorkspacePaths.includes(directory)

  if (!activeIsReal && !activeIsScratch) {
    const created = await deps.createScratch()
    if (isRError(created)) {
      throw created
    }
    workspaceState = created.state
    directory = created.workspace.path
  }
  if (directory === null) {
    throw {
      code: 'WORKSPACE_NOT_FOUND',
      message: '无法确定工作空间，请重试'
    } satisfies RError
  }

  const session = await deps.createSession({ directory, title: '' })
  const sent = await deps.sendPrompt({ sessionID: session.id, text })
  if (!sent.accepted) {
    throw { code: 'CHAT_INVALID_INPUT', message: '消息未被引擎接受' } satisfies RError
  }
  return { directory, session, workspaceState }
}
