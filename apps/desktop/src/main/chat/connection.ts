import type { AppSettingsView, EngineRuntimeState, RError } from '@riccon/shared'
import { buildExternalAuthHeaders } from '../engine/external'
import type { ServiceEndpoint } from '../engine/lifecycle'

/**
 * 002 聊天连接解析（data-model.md §ChatConnectionState、plan §main/chat/connection.ts）：
 * - 由 EngineModeController 状态与 SettingsStore 凭证解析连接信息
 * - bundled：EngineLifecycle ready 端点 + Basic auth → headers（Service 秘密不出 main）
 * - external：持久化 externalServer 配置 + safeStorage 明文凭证 → headers
 * - 连接不可用 → CHAT_ENGINE_UNAVAILABLE（可操作 action）；配置非法 → SETTINGS_INVALID
 * headers 含凭证，仅主进程内存使用，不得日志/事件/DB。
 */

export interface ChatConnectionInfo {
  baseUrl: string
  headers: Record<string, string>
}

export interface ChatConnectionDeps {
  getRuntimeState: () => EngineRuntimeState
  /** EngineLifecycle.getEndpoint()：仅 ready 时返回 url + auth。 */
  getEndpoint: () => ServiceEndpoint | null
  /** SettingsStore.getView()（脱敏视图）。 */
  readSettings: () => Promise<AppSettingsView>
  /** SettingsStore.getSecret()（safeStorage 解密后的明文，仅内存使用）。 */
  getSecret: () => Promise<string | null>
}

function unavailable(message: string, action: 'retry' | 'openSettings'): RError {
  return { code: 'CHAT_ENGINE_UNAVAILABLE', message, action }
}

function basicAuthHeader(username: string, password: string): string {
  return `Basic ${Buffer.from(`${username}:${password}`, 'utf8').toString('base64')}`
}

/**
 * 解析当前聊天连接；每次调用实时读取状态（引擎重启/模式切换后 headers 随即可用）。
 */
export async function resolveChatConnection(
  deps: ChatConnectionDeps
): Promise<ChatConnectionInfo> {
  const settings = await deps.readSettings()

  if (settings.engine.mode === 'external') {
    const external = settings.externalServer
    if (!external.enabled || external.url === null) {
      throw unavailable('外部 server 未启用或未配置地址，请前往设置', 'openSettings')
    }

    let secret: string | null
    try {
      secret = await deps.getSecret()
    } catch (error) {
      throw {
        code: 'CHAT_ENGINE_UNAVAILABLE',
        message: '无法读取外部 server 凭证，请前往设置重新保存',
        detail: error instanceof Error ? error.message : String(error),
        action: 'openSettings'
      } satisfies RError
    }
    if (secret === null || secret.length === 0) {
      throw unavailable('外部 server 凭证缺失，请前往设置重新配置', 'openSettings')
    }

    // 配置合法性由 buildExternalAuthHeaders 统一校验（非法 → SETTINGS_INVALID RError）
    const headers = buildExternalAuthHeaders({
      url: external.url,
      authType: external.authType,
      ...(external.username !== null ? { username: external.username } : {}),
      ...(external.headerName !== null ? { headerName: external.headerName } : {}),
      secret
    })
    return { baseUrl: external.url, headers }
  }

  const state = deps.getRuntimeState()
  if (state.status !== 'ready') {
    throw unavailable('引擎尚未就绪，请稍后重试', 'retry')
  }
  const endpoint = deps.getEndpoint()
  if (endpoint === null) {
    throw unavailable('引擎端点不可用，请稍后重试', 'retry')
  }
  const headers: Record<string, string> =
    endpoint.auth === undefined
      ? {}
      : { authorization: basicAuthHeader(endpoint.auth.username, endpoint.auth.password) }
  return { baseUrl: endpoint.url, headers }
}
