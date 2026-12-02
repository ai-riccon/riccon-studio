import {
  OAUTH_ATTEMPT_MAX_MS,
  type OAuthAttemptView,
  type OAuthCompleteInput,
  type OAuthConnectInput,
  type OAuthStatusInput,
  type OAuthStatusView
} from '@riccon/shared'
import type { ChatConnectionInfo } from '../chat/connection'
import {
  createModelsClient,
  defaultCredentialLabel,
  modelError,
  normalizeModelsError,
  type ModelsGatewayClient
} from './gateway'

/**
 * 003 OAuth 引导状态机（plan §main/models/oauth.ts，research R2）：
 * - 单并发 attempt，仅 main 内存态（不持久化 attemptID；应用重启即丢弃）
 * - connect → pending（轮询 status）→ complete/cancel；引擎 expires 与本地
 *   OAUTH_ATTEMPT_MAX_MS 取较早者为兜底
 * - 「完成」统一语义：引擎落凭证后确保激活；若引擎未生成凭证（SDK complete/status
 *   不暴露 token，main 无法自行构造 oauth 凭证）→ MODEL_OAUTH_FAILED
 */

export interface ModelsOAuthOptions {
  /** 002 connection.ts 解析的连接（baseUrl + headers）；失败应抛 RError。 */
  getConnection: () => Promise<ChatConnectionInfo>
  /** 测试注入；默认 dynamic import('@opencode/client').OpenCode.make。 */
  createClient?: (connection: ChatConnectionInfo) => Promise<ModelsGatewayClient>
  /** 测试注入时钟（本地兜底超时判定）。 */
  now?: () => number
}

export interface ModelsOAuth {
  connect(input: OAuthConnectInput): Promise<OAuthAttemptView>
  status(input: OAuthStatusInput): Promise<OAuthStatusView>
  complete(input: OAuthCompleteInput): Promise<OAuthStatusView>
  cancel(input: OAuthStatusInput): Promise<{ ok: true }>
}

interface ActiveAttempt {
  attemptID: string
  integrationID: string
  mode: 'auto' | 'code'
  /** 引擎 expires 与本地兜底（now + OAUTH_ATTEMPT_MAX_MS）的较早者。 */
  deadline: number
  /** connect 前已存在的凭证 id（用于识别本次授权新建的凭证）。 */
  knownCredentialIDs: ReadonlySet<string>
}

type RawRecord = Record<string, unknown>

function asRecord(value: unknown): RawRecord | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null
  }
  return value as RawRecord
}

function requireString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw modelError('MODEL_INVALID_INPUT', `${field} 不能为空`)
  }
  return value.trim()
}

function optionalLabel(value: unknown): string | undefined {
  if (value === undefined || value === null) {
    return undefined
  }
  if (typeof value !== 'string') {
    throw modelError('MODEL_INVALID_INPUT', 'label 必须为字符串')
  }
  const trimmed = value.trim()
  if (trimmed.length === 0) {
    return undefined
  }
  if (trimmed.length > 64) {
    throw modelError('MODEL_INVALID_INPUT', 'label 长度不能超过 64 字符')
  }
  return trimmed
}

export function createModelsOAuth(options: ModelsOAuthOptions): ModelsOAuth {
  const createClient = options.createClient ?? createModelsClient
  const now = options.now ?? Date.now
  let active: ActiveAttempt | null = null

  async function getClient(): Promise<ModelsGatewayClient> {
    let connection: ChatConnectionInfo
    try {
      connection = await options.getConnection()
    } catch (error) {
      throw normalizeModelsError(error, { fallbackMessage: '引擎连接不可用' })
    }
    try {
      return await createClient(connection)
    } catch (error) {
      throw normalizeModelsError(error, { fallbackMessage: '引擎客户端初始化失败' })
    }
  }

  function dropIfExpired(): void {
    if (active !== null && now() >= active.deadline) {
      active = null
    }
  }

  function requireActive(attemptID: string): ActiveAttempt {
    dropIfExpired()
    if (active === null || active.attemptID !== attemptID) {
      throw modelError('MODEL_OAUTH_FAILED', '授权会话不存在或已结束，请重新发起')
    }
    return active
  }

  /** 完成语义：确认本次授权生成了 oauth 凭证并激活；否则上报 MODEL_OAUTH_FAILED。 */
  async function ensureCredential(
    client: ModelsGatewayClient,
    attempt: ActiveAttempt
  ): Promise<void> {
    let entries
    try {
      entries = await client.credential.list()
    } catch (error) {
      throw normalizeModelsError(error, { fallbackMessage: '获取凭证列表失败' })
    }
    const oauthEntries = entries.filter(
      (entry) => entry.integrationID === attempt.integrationID && entry.value.type === 'oauth'
    )
    const fresh = oauthEntries.find((entry) => !attempt.knownCredentialIDs.has(entry.id))
    // 引擎可能复用既有凭证条目：仅当该 integration 只有一条 oauth 凭证时视为本次结果
    const target = fresh ?? (oauthEntries.length === 1 ? oauthEntries[0] : undefined)
    if (target === undefined) {
      throw modelError(
        'MODEL_OAUTH_FAILED',
        '授权已完成但引擎未生成凭证，请重试（SDK 不暴露授权令牌，无法由客户端补建）'
      )
    }
    if (!target.active) {
      try {
        await client.credential.activate({ credentialID: target.id })
      } catch (error) {
        throw normalizeModelsError(error, {
          fallbackMessage: '激活 OAuth 凭证失败',
          notFoundCode: 'MODEL_CREDENTIAL_INVALID',
          clientErrorCode: 'MODEL_CREDENTIAL_INVALID'
        })
      }
    }
  }

  return {
    async connect(input) {
      const record = asRecord(input)
      const providerID = requireString(record?.['providerID'], 'providerID')
      const methodID = requireString(record?.['methodID'], 'methodID')
      const label = optionalLabel(record?.['label'])

      const client = await getClient()
      dropIfExpired()
      if (active !== null) {
        throw modelError('MODEL_OAUTH_FAILED', '已有进行中的授权，请完成或取消')
      }

      let provider
      try {
        provider = (await client.provider.get({ providerID })).data
      } catch (error) {
        throw normalizeModelsError(error, {
          fallbackMessage: '未找到模型 Provider',
          notFoundCode: 'MODEL_PROVIDER_NOT_FOUND'
        })
      }
      const integrationID = provider.integrationID
      if (integrationID === undefined || integrationID.length === 0) {
        throw modelError('MODEL_PROVIDER_NOT_FOUND', '该 Provider 无需认证或不支持 OAuth')
      }
      let integrations
      try {
        integrations = await client.integration.list()
      } catch (error) {
        throw normalizeModelsError(error, {
          fallbackMessage: '获取认证集成失败',
          notFoundCode: 'MODEL_PROVIDER_NOT_FOUND'
        })
      }
      const integration = integrations.data.find((item) => item.id === integrationID)
      const method = integration?.methods.find(
        (item) => item.type === 'oauth' && item.id === methodID
      )
      if (method === undefined) {
        throw modelError('MODEL_PROVIDER_NOT_FOUND', '该 Provider 不支持所选 OAuth 认证方式')
      }

      let knownCredentialIDs: Set<string>
      try {
        knownCredentialIDs = new Set((await client.credential.list()).map((entry) => entry.id))
      } catch (error) {
        throw normalizeModelsError(error, { fallbackMessage: '获取凭证列表失败' })
      }

      // T043：默认凭证标签与 key/external 一致（provider 名 · 时间）
      const credentialLabel = label ?? defaultCredentialLabel(provider.name)
      let attempt
      try {
        attempt = (
          await client.integration.oauth.connect({
            integrationID,
            methodID,
            label: credentialLabel
          })
        ).data
      } catch (error) {
        throw normalizeModelsError(error, {
          fallbackMessage: '发起 OAuth 授权失败',
          notFoundCode: 'MODEL_PROVIDER_NOT_FOUND',
          clientErrorCode: 'MODEL_OAUTH_FAILED'
        })
      }

      const expiresAt = attempt.time.expires
      active = {
        attemptID: attempt.attemptID,
        integrationID,
        mode: attempt.mode,
        deadline: Math.min(expiresAt, now() + OAUTH_ATTEMPT_MAX_MS),
        knownCredentialIDs
      }
      return {
        attemptID: attempt.attemptID,
        integrationID,
        url: attempt.url,
        instructions: attempt.instructions,
        mode: attempt.mode,
        expiresAt
      }
    },

    async status(input) {
      const record = asRecord(input)
      const attemptID = requireString(record?.['attemptID'], 'attemptID')

      if (
        active !== null &&
        active.attemptID === attemptID &&
        now() >= active.deadline
      ) {
        active = null
        return { status: 'expired' }
      }
      const attempt = requireActive(attemptID)
      const client = await getClient()

      let output
      try {
        output = await client.integration.oauth.status({
          integrationID: attempt.integrationID,
          attemptID
        })
      } catch (error) {
        throw normalizeModelsError(error, {
          fallbackMessage: '查询 OAuth 授权状态失败',
          notFoundCode: 'MODEL_OAUTH_FAILED',
          clientErrorCode: 'MODEL_OAUTH_FAILED'
        })
      }
      const status = output.data.status
      if (status === 'pending') {
        return { status: 'pending' }
      }
      if (status === 'failed') {
        active = null
        return { status: 'failed' }
      }
      if (status === 'expired') {
        active = null
        return { status: 'expired' }
      }
      await ensureCredential(client, attempt)
      active = null
      return { status: 'complete' }
    },

    async complete(input) {
      const record = asRecord(input)
      const attemptID = requireString(record?.['attemptID'], 'attemptID')
      const codeInput = record?.['code']
      if (codeInput !== undefined && codeInput !== null && typeof codeInput !== 'string') {
        throw modelError('MODEL_INVALID_INPUT', 'code 必须为字符串')
      }
      const code = typeof codeInput === 'string' ? codeInput.trim() : undefined

      const attempt = requireActive(attemptID)
      if (attempt.mode === 'code' && (code === undefined || code.length === 0)) {
        throw modelError('MODEL_INVALID_INPUT', '请输入授权码')
      }
      const client = await getClient()
      try {
        await client.integration.oauth.complete({
          integrationID: attempt.integrationID,
          attemptID,
          ...(code !== undefined && code.length > 0 ? { code } : {})
        })
      } catch (error) {
        throw normalizeModelsError(error, {
          fallbackMessage: '提交授权失败，请重试',
          notFoundCode: 'MODEL_OAUTH_FAILED',
          clientErrorCode: 'MODEL_OAUTH_FAILED'
        })
      }
      await ensureCredential(client, attempt)
      active = null
      return { status: 'complete' }
    },

    async cancel(input) {
      const record = asRecord(input)
      const attemptID = requireString(record?.['attemptID'], 'attemptID')
      const attempt = requireActive(attemptID)
      const client = await getClient()
      try {
        await client.integration.oauth.cancel({
          integrationID: attempt.integrationID,
          attemptID
        })
      } catch {
        // 引擎不可达/已清理：本地 attempt 仍丢弃（重启语义一致）
      }
      active = null
      return { ok: true }
    }
  }
}
