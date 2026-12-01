import type {
  ChatConnectionState,
  MessageView,
  PermissionRequestView,
  SessionView
} from '@riccon/shared'
import { overlayToMessage, type ChatState, type SessionMessagesWindow } from './apply'

/**
 * 002 renderer 选择器（T014；组件消费面）：会话列表、消息窗口（含流式覆盖合并）、
 * 待处理权限、跨空间角标、连接状态。
 */

export function selectSessions(state: ChatState, workspacePath: string): SessionView[] {
  return state.sessionsByWorkspace[workspacePath] ?? []
}

export function selectActiveSessionID(state: ChatState, workspacePath: string): string | null {
  return state.activeSessionByWorkspace[workspacePath] ?? null
}

export function selectWindow(state: ChatState, sessionID: string): SessionMessagesWindow | undefined {
  return state.windows[sessionID]
}

/** 窗口消息 + 该会话尚未落盘的流式覆盖（pending assistant 消息，按到达顺序追加）。 */
export function selectSessionMessages(state: ChatState, sessionID: string): MessageView[] {
  const items = state.windows[sessionID]?.items ?? []
  const overlays = Object.values(state.streaming).filter(
    (overlay) => overlay.sessionID === sessionID
  )
  const extra = overlays
    .filter((overlay) => !items.some((message) => message.id === overlay.messageID))
    .map(overlayToMessage)
  return extra.length === 0 ? items : [...items, ...extra]
}

export function selectPendingPermissions(
  state: ChatState,
  sessionID: string
): PermissionRequestView[] {
  return state.pendingPermissions
    .filter((entry) => entry.request.sessionID === sessionID)
    .map((entry) => entry.request)
}

export function selectWorkspacePermissionCount(state: ChatState, workspacePath: string): number {
  return state.permissionCountByWorkspace[workspacePath] ?? 0
}

export function selectSessionPermissionCount(state: ChatState, sessionID: string): number {
  return state.permissionCountBySession[sessionID] ?? 0
}

export function selectConnection(state: ChatState): ChatConnectionState {
  return state.connection
}
