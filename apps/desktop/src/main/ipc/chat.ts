import { isRError, type ChatConnectionState, type ChatSnapshotView, type RError } from '@riccon/shared'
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
 */

export interface ChatIpcDeps {
  gateway: ChatGateway
  attachments: AttachmentService
  eventBridge: { getState(): ChatConnectionState }
  /** 测试注入；默认由 gateway 构建（US4 权限作用域/聚合）。 */
  permissions?: PermissionService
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

export function registerChatIpc(registry: IpcRegistry, deps: ChatIpcDeps): void {
  const { gateway } = deps
  const permissions = deps.permissions ?? createPermissionService({ gateway })

  registry.register('chat:listSessions', async (input) => await gateway.listSessions(input))
  registry.register('chat:createSession', async (input) => await gateway.createSession(input))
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
