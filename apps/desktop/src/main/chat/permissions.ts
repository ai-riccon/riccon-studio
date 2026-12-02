import type {
  PermissionDecision,
  PermissionRequestView,
  RError,
  SavedPermissionView
} from '@riccon/shared'

/**
 * US4 权限服务（T029）：
 * - 待处理请求按工作空间目录查询（permission.request.list({location.directory})）
 * - 回复决策 once/always/reject（校验 + 引擎 reply；已处理/不存在 → CHAT_PERMISSION_NOT_FOUND）
 * - 已保存规则按工作空间解析 projectID（project.list canonical 匹配在 gateway 内完成）
 * - 撤销规则（引擎侧持久化，客户端只查看/撤销）
 * gateway 负责 SDK 调用与错误规范化；本层负责输入校验与聚合（快照 created=0 不展示）。
 */

export interface PermissionGatewayPort {
  listPendingPermissions(input: { directory: string }): Promise<PermissionRequestView[]>
  replyPermission(input: {
    sessionID: string
    requestID: string
    decision: PermissionDecision
    message?: string
  }): Promise<{ ok: boolean }>
  listSavedPermissions(input: { directory: string }): Promise<SavedPermissionView[]>
  removeSavedPermission(input: { id: string }): Promise<{ ok: boolean }>
}

export interface PendingPermissionsSummary {
  requests: PermissionRequestView[]
  countsBySession: Record<string, number>
}

export interface ReplyPermissionInput {
  sessionID: string
  requestID: string
  decision: PermissionDecision
  message?: string
}

export interface PermissionService {
  listPending(directory: string): Promise<PermissionRequestView[]>
  summarize(directory: string): Promise<PendingPermissionsSummary>
  reply(input: ReplyPermissionInput): Promise<{ ok: boolean }>
  listSaved(directory: string): Promise<SavedPermissionView[]>
  removeSaved(id: string): Promise<{ ok: boolean }>
}

const DECISIONS: readonly PermissionDecision[] = ['once', 'always', 'reject']

function invalidInput(message: string): RError {
  return { code: 'CHAT_INVALID_INPUT', message }
}

function requireString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw invalidInput(`${field} 必须为非空字符串`)
  }
  return value.trim()
}

export function countPendingBySession(
  requests: readonly PermissionRequestView[]
): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const request of requests) {
    counts[request.sessionID] = (counts[request.sessionID] ?? 0) + 1
  }
  return counts
}

export function createPermissionService(deps: { gateway: PermissionGatewayPort }): PermissionService {
  const { gateway } = deps

  return {
    async listPending(directory) {
      const target = requireString(directory, 'directory')
      return await gateway.listPendingPermissions({ directory: target })
    },

    async summarize(directory) {
      const requests = await this.listPending(directory)
      return { requests, countsBySession: countPendingBySession(requests) }
    },

    async reply(input) {
      const sessionID = requireString(input.sessionID, 'sessionID')
      const requestID = requireString(input.requestID, 'requestID')
      if (!DECISIONS.includes(input.decision)) {
        throw invalidInput('decision 仅支持 once/always/reject')
      }
      if (input.message !== undefined && typeof input.message !== 'string') {
        throw invalidInput('message 必须为字符串')
      }
      return await gateway.replyPermission({
        sessionID,
        requestID,
        decision: input.decision,
        ...(input.message !== undefined ? { message: input.message } : {})
      })
    },

    async listSaved(directory) {
      const target = requireString(directory, 'directory')
      return await gateway.listSavedPermissions({ directory: target })
    },

    async removeSaved(id) {
      return await gateway.removeSavedPermission({ id: requireString(id, 'id') })
    }
  }
}
