import {
  isRError,
  type ChatConnectionState,
  type ChatSnapshotView,
  type CreateSessionResult,
  type RError
} from '@riccon/shared'
import type { AttachmentService } from '../chat/attachments'
import type { ChatGateway } from '../chat/gateway'
import { createPermissionService, type PermissionService } from '../chat/permissions'
import type { IpcRegistry } from './registry'

/**
 * 002 chat:* IPC（contracts/ipc-contract.md §会话与消息/§权限/§附件与连接）：
 * - 命令直通 ChatGateway（输入校验/错误规范化在 gateway 内部）
 * - chat:refresh 组合 ChatSnapshotView（列表 + 当前会话消息 + 待处理权限 + 运行状态）
 * - chat:pickAttachments 经注入的 AttachmentService（原生 dialog 在 main/index 注入）
 * - chat:getConnection 暴露事件桥连接状态（连接/凭证不出 main）
 * 003 增量：
 * - chat:createSession 注入 settings 默认模型（enabled 校验；失效回退并标记 defaultModelFallback）
 * - chat:switchModel/switchAgent 目标可用性校验（MODEL_NOT_AVAILABLE）后切换
 */

/** 003：模型目录解析（main/index 注入；测试可注入 fake）。 */
export interface ChatModelsIpcDeps {
  resolveDefaultModel(): Promise<{
    model: { providerID: string; id: string } | null
    fallback: boolean
  }>
  isModelAvailable(model: { providerID: string; id: string }): Promise<boolean>
  isAgentAvailable(agentID: string): Promise<boolean>
}

export interface ChatIpcDeps {
  gateway: ChatGateway
  attachments: AttachmentService
  eventBridge: { getState(): ChatConnectionState }
  /** 测试注入；默认由 gateway 构建（US4 权限作用域/聚合）。 */
  permissions?: PermissionService
  /** 003：默认模型注入与切换目标校验；缺省时保持 002 行为（不注入/不校验）。 */
  models?: ChatModelsIpcDeps
}

function invalidInput(message: string): RError {
  return { code: 'CHAT_INVALID_INPUT', message }
}

function requireDirectory(input: unknown): string {
  if (typeof input !== 'object' || input === null) {
    throw invalidInput('参数必须为对象')
  }
  const directory = (input as { directory?: unknown }).directory
  if (typeof directory !== 'string' || directory.trim().length === 0) {
    throw invalidInput('directory 必须为非空字符串')
  }
  return directory
}

function requireSwitchModel(input: unknown): {
  sessionID: string
  model: { providerID: string; id: string }
} {
  if (typeof input !== 'object' || input === null) {
    throw invalidInput('参数必须为对象')
  }
  const record = input as { sessionID?: unknown; model?: unknown }
  if (typeof record.sessionID !== 'string' || record.sessionID.trim().length === 0) {
    throw invalidInput('sessionID 必须为非空字符串')
  }
  const model = record.model
  if (typeof model !== 'object' || model === null) {
    throw invalidInput('model 必须为 {providerID,id} 对象')
  }
  const { providerID, id } = model as { providerID?: unknown; id?: unknown }
  if (typeof providerID !== 'string' || providerID.trim().length === 0) {
    throw invalidInput('model.providerID 必须为非空字符串')
  }
  if (typeof id !== 'string' || id.trim().length === 0) {
    throw invalidInput('model.id 必须为非空字符串')
  }
  return { sessionID: record.sessionID, model: { providerID, id } }
}

function requireSwitchAgent(input: unknown): { sessionID: string; agent: string } {
  if (typeof input !== 'object' || input === null) {
    throw invalidInput('参数必须为对象')
  }
  const record = input as { sessionID?: unknown; agent?: unknown }
  if (typeof record.sessionID !== 'string' || record.sessionID.trim().length === 0) {
    throw invalidInput('sessionID 必须为非空字符串')
  }
  if (typeof record.agent !== 'string' || record.agent.trim().length === 0) {
    throw invalidInput('agent 必须为非空字符串')
  }
  return { sessionID: record.sessionID, agent: record.agent }
}

function requireModelRef(value: unknown): { providerID: string; id: string } {
  if (typeof value !== 'object' || value === null) {
    throw invalidInput('model 必须为 {providerID,id} 对象')
  }
  const { providerID, id } = value as { providerID?: unknown; id?: unknown }
  if (typeof providerID !== 'string' || providerID.trim().length === 0) {
    throw invalidInput('model.providerID 必须为非空字符串')
  }
  if (typeof id !== 'string' || id.trim().length === 0) {
    throw invalidInput('model.id 必须为非空字符串')
  }
  return { providerID, id }
}

function modelNotAvailable(message: string): RError {
  return { code: 'MODEL_NOT_AVAILABLE', message }
}

export function registerChatIpc(registry: IpcRegistry, deps: ChatIpcDeps): void {
  const { gateway } = deps
  const permissions = deps.permissions ?? createPermissionService({ gateway })

  registry.register('chat:listSessions', async (input) => await gateway.listSessions(input))
  registry.register('chat:createSession', async (input) => {
    const request = input as {
      directory: string
      title?: string
      model?: { providerID: string; id: string }
    }
    let model: { providerID: string; id: string } | undefined
    let fallback = false
    if (request.model !== undefined) {
      // 003：无会话临时选择（仅本次创建，不写回默认设置）；目标须在最新列表 enabled
      const requested = requireModelRef(request.model)
      if (deps.models !== undefined && !(await deps.models.isModelAvailable(requested))) {
        throw modelNotAvailable('目标模型不可用或未启用，请刷新模型列表后重试')
      }
      model = requested
    } else if (deps.models !== undefined) {
      const resolution = await deps.models.resolveDefaultModel()
      if (resolution.model !== null) {
        model = resolution.model
      }
      fallback = resolution.fallback
    }
    const session = await gateway.createSession({
      directory: request.directory,
      ...(request.title !== undefined ? { title: request.title } : {}),
      ...(model !== undefined ? { model } : {})
    })
    const result: CreateSessionResult = {
      ...session,
      ...(fallback ? { defaultModelFallback: true } : {})
    }
    return result
  })
  registry.register('chat:switchModel', async (input) => {
    const request = requireSwitchModel(input)
    if (deps.models !== undefined && !(await deps.models.isModelAvailable(request.model))) {
      throw modelNotAvailable('目标模型不可用或未启用，请刷新模型列表后重试')
    }
    return await gateway.switchModel(request)
  })
  registry.register('chat:switchAgent', async (input) => {
    const request = requireSwitchAgent(input)
    if (deps.models !== undefined && !(await deps.models.isAgentAvailable(request.agent))) {
      throw modelNotAvailable('目标 Agent 不可用，请刷新 Agent 列表后重试')
    }
    return await gateway.switchAgent(request)
  })
  registry.register('chat:updateSession', async (input) => await gateway.updateSession(input))
  registry.register('chat:deleteSession', async (input) => await gateway.deleteSession(input))
  registry.register('chat:listMessages', async (input) => await gateway.listMessages(input))
  registry.register('chat:sendPrompt', async (input) => await gateway.sendPrompt(input))
  registry.register('chat:interrupt', async (input) => await gateway.interrupt(input))

  registry.register('chat:refresh', async (input): Promise<ChatSnapshotView> => {
    const directory = requireDirectory(input)
    const sessionID =
      typeof (input as { sessionID?: unknown }).sessionID === 'string'
        ? ((input as { sessionID: string }).sessionID)
        : undefined

    const [sessions, permissionSummary] = await Promise.all([
      gateway.listSessions({ directory }),
      permissions.summarize(directory)
    ])
    const pendingPermissions = permissionSummary.requests
    const pendingPermissionCounts = permissionSummary.countsBySession

    let activeSession: ChatSnapshotView['activeSession'] = null
    if (sessionID !== undefined) {
      let session = sessions.items.find((item) => item.id === sessionID)
      if (session === undefined) {
        // 非首屏/归档会话：按 id 回退获取（T016；归档会话不在默认列表）
        try {
          session = await gateway.getSession({ sessionID })
        } catch (error) {
          if (!(isRError(error) && error.code === 'CHAT_SESSION_NOT_FOUND')) {
            throw error
          }
        }
      }
      if (session !== undefined) {
        try {
          const messages = await gateway.listMessages({ sessionID })
          activeSession = {
            session,
            messages,
            pendingPermissions: pendingPermissions.filter(
              (request) => request.sessionID === sessionID
            )
          }
        } catch (error) {
          // 并发删除：快照组合期间会话消失 → 视为无激活会话（不返回裸错误）
          if (!(isRError(error) && error.code === 'CHAT_SESSION_NOT_FOUND')) {
            throw error
          }
        }
      }
    }

    return {
      workspacePath: directory,
      sessions,
      activeSession,
      pendingPermissionCounts,
      connection: deps.eventBridge.getState()
    }
  })

  registry.register('chat:listPendingPermissions', async (input) => {
    requireDirectory(input)
    return await permissions.listPending((input as { directory: string }).directory)
  })
  registry.register('chat:replyPermission', async (input) => await permissions.reply(input))
  registry.register('chat:listSavedPermissions', async (input) => {
    requireDirectory(input)
    return await permissions.listSaved((input as { directory: string }).directory)
  })
  registry.register('chat:removeSavedPermission', async (input) =>
    await permissions.removeSaved(input.id)
  )

  registry.register('chat:pickAttachments', async (input) => {
    if (typeof input !== 'object' || input === null) {
      throw invalidInput('参数必须为对象')
    }
    const workspacePath = (input as { workspacePath?: unknown }).workspacePath
    if (typeof workspacePath !== 'string' || workspacePath.trim().length === 0) {
      throw invalidInput('workspacePath 必须为非空字符串')
    }
    return await deps.attachments.pick(workspacePath)
  })

  registry.register('chat:getConnection', () => deps.eventBridge.getState())
}
