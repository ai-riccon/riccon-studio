import type {
  AgentListInput,
  AgentListOutput,
  CredentialActivateInput,
  CredentialCreateInput,
  CredentialEntry,
  CredentialRemoveInput,
  FormField,
  IntegrationConnectExternalInput,
  IntegrationConnectKeyInput,
  IntegrationInfo,
  IntegrationListInput,
  IntegrationListOutput,
  IntegrationOauthCancelInput,
  IntegrationOauthCompleteInput,
  IntegrationOauthConnectInput,
  IntegrationOauthConnectOutput,
  IntegrationOauthStatusInput,
  IntegrationOauthStatusOutput,
  ModelInfo,
  ModelListInput,
  ModelListOutput,
  ProviderGetInput,
  ProviderGetOutput,
  ProviderInfo,
  ProviderListInput,
  ProviderListOutput
} from '@opencode/client'
import {
  MODEL_LIST_PAGE_SIZE,
  isRError,
  type AgentView,
  type AuthMethodView,
  type CreateCredentialInput,
  type CredentialView,
  type FormFieldView,
  type ModelCostView,
  type ModelView,
  type ProviderAuthStatus,
  type ProviderView,
  type RError,
  type RErrorAction,
  type RErrorCode
} from '@riccon/shared'
import type { ChatConnectionInfo } from '../chat/connection'

/**
 * 003 模型目录/凭证网关（plan §main/models/gateway.ts，research R1）：
 * - main 进程持有 @opencode/client，聚合 ProviderView（ProviderInfo × integration.list 四态）
 * - credential.list 返回明文 value：仅 main 内使用，视图/日志/错误 detail 永不带出
 * - 凭证新增走 integration.connect.key/external（引擎验证并保存），activate/remove 走 credential.*
 * - providerID → integrationID 解析在本层完成；renderer 只见 providerID 语义
 */

/** 网关所需 SDK 表面（结构化子集，便于注入 fake client 测试）。 */
export interface ModelsGatewayClient {
  provider: {
    list(input?: ProviderListInput): Promise<ProviderListOutput>
    get(input: ProviderGetInput): Promise<ProviderGetOutput>
  }
  model: { list(input?: ModelListInput): Promise<ModelListOutput> }
  agent: { list(input?: AgentListInput): Promise<AgentListOutput> }
  credential: {
    list(): Promise<CredentialEntry[]>
    create(input: CredentialCreateInput): Promise<CredentialEntry>
    activate(input: CredentialActivateInput): Promise<void>
    remove(input: CredentialRemoveInput): Promise<void>
  }
  integration: {
    list(input?: IntegrationListInput): Promise<IntegrationListOutput>
    connect: {
      key(input: IntegrationConnectKeyInput): Promise<void>
      external(input: IntegrationConnectExternalInput): Promise<void>
    }
    oauth: {
      connect(input: IntegrationOauthConnectInput): Promise<IntegrationOauthConnectOutput>
      status(input: IntegrationOauthStatusInput): Promise<IntegrationOauthStatusOutput>
      complete(input: IntegrationOauthCompleteInput): Promise<void>
      cancel(input: IntegrationOauthCancelInput): Promise<void>
    }
  }
}

export interface ModelsGatewayOptions {
  /** 002 connection.ts 解析的连接（baseUrl + headers）；失败应抛 RError。 */
  getConnection: () => Promise<ChatConnectionInfo>
  /** 测试注入；默认 dynamic import('@opencode/client').OpenCode.make。 */
  createClient?: (connection: ChatConnectionInfo) => Promise<ModelsGatewayClient>
}

export interface ModelsGateway {
  listProviders(): Promise<ProviderView[]>
  listModels(): Promise<ModelView[]>
  listAgents(): Promise<AgentView[]>
  createCredential(input: CreateCredentialInput): Promise<CredentialView>
  activateCredential(input: { credentialID: string }): Promise<{ ok: true }>
  removeCredential(input: { credentialID: string }): Promise<{ ok: true }>
}

/* ------------------------------------------------------------------ */
/* 错误规范化（MODEL_* / 引擎连接；禁止裸异常穿进程边界）              */
/* ------------------------------------------------------------------ */

const MODEL_ERROR_MESSAGES: Record<string, string> = {
  MODEL_INVALID_INPUT: '参数不合法',
  MODEL_PROVIDER_NOT_FOUND: '未找到模型 Provider 或认证方式',
  MODEL_CREDENTIAL_INVALID: '凭证操作失败，请检查凭证',
  MODEL_OAUTH_FAILED: '授权失败，请重试',
  MODEL_NOT_AVAILABLE: '目标模型或 Agent 不可用'
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function readHttpStatus(error: unknown): number | null {
  if (typeof error !== 'object' || error === null) {
    return null
  }
  const direct = (error as { status?: unknown }).status
  if (typeof direct === 'number') {
    return direct
  }
  const cause = (error as { cause?: unknown }).cause
  if (typeof cause === 'object' && cause !== null) {
    const causeStatus = (cause as { status?: unknown }).status
    if (typeof causeStatus === 'number') {
      return causeStatus
    }
  }
  const message = error instanceof Error ? error.message : ''
  const matched = /UnexpectedStatus:\s*(\d{3})/.exec(message)
  return matched === null ? null : Number(matched[1])
}

function isTransportError(error: unknown): boolean {
  if (error instanceof TypeError) {
    return true
  }
  if (typeof error === 'object' && error !== null) {
    const reason = (error as { reason?: unknown }).reason
    if (reason === 'Transport') {
      return true
    }
  }
  const message = error instanceof Error ? error.message : String(error)
  return /fetch failed|ECONNREFUSED|ECONNRESET|ETIMEDOUT|socket hang up|terminated/i.test(message)
}

export function modelError(code: RErrorCode, message?: string, action?: RErrorAction): RError {
  return {
    code,
    message: message ?? MODEL_ERROR_MESSAGES[code] ?? '模型操作失败',
    ...(action !== undefined ? { action } : {})
  }
}

export interface NormalizeModelsErrorOptions {
  fallbackMessage: string
  /** 404/not found 时映射的码（凭证操作传 MODEL_CREDENTIAL_INVALID）。 */
  notFoundCode?: RErrorCode
  /** 引擎 400/422（参数被拒）时映射的码，默认 MODEL_INVALID_INPUT。 */
  clientErrorCode?: RErrorCode
}

/** SDK/网络异常 → RError（已是 RError 原样透传；detail 不含凭证明文）。 */
export function normalizeModelsError(
  error: unknown,
  options: NormalizeModelsErrorOptions
): RError {
  if (isRError(error)) {
    return error
  }
  const status = readHttpStatus(error)
  const message = error instanceof Error ? error.message : String(error)
  if (
    options.notFoundCode !== undefined &&
    (status === 404 || /not found/i.test(message))
  ) {
    return modelError(options.notFoundCode)
  }
  if (status === 401 || status === 403) {
    return modelError('MODEL_CREDENTIAL_INVALID', '凭证无效或已过期，请重新配置', 'openSettings')
  }
  if (status === 400 || status === 422) {
    return modelError(options.clientErrorCode ?? 'MODEL_INVALID_INPUT')
  }
  if (isTransportError(error)) {
    return {
      code: 'CHAT_ENGINE_UNAVAILABLE',
      message: '无法连接引擎，请稍后重试',
      detail: describe(error),
      action: 'retry'
    }
  }
  return { code: 'INTERNAL', message: options.fallbackMessage, detail: describe(error) }
}

/* ------------------------------------------------------------------ */
/* 输入校验（IPC 边界防御）                                            */
/* ------------------------------------------------------------------ */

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

/** label：可选 ≤64 字符；空串视为未提供。 */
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

function optionalBoolean(value: unknown, field: string): boolean | undefined {
  if (value === undefined || value === null) {
    return undefined
  }
  if (typeof value !== 'boolean') {
    throw modelError('MODEL_INVALID_INPUT', `${field} 必须为布尔值`)
  }
  return value
}

/** key：trim 后 8–4096 字符（data-model §校验规则）。 */
function requireKey(value: unknown): string {
  if (typeof value !== 'string') {
    throw modelError('MODEL_INVALID_INPUT', 'key 必须为字符串')
  }
  const trimmed = value.trim()
  if (trimmed.length < 8) {
    throw modelError('MODEL_INVALID_INPUT', 'Key 长度至少 8 个字符')
  }
  if (trimmed.length > 4096) {
    throw modelError('MODEL_INVALID_INPUT', 'Key 长度不能超过 4096 个字符')
  }
  return trimmed
}

/** 默认凭证标签「provider 名 · 时间」（data-model §校验规则）。 */
export function defaultCredentialLabel(providerName: string, now: Date = new Date()): string {
  const pad = (value: number): string => String(value).padStart(2, '0')
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(
    now.getHours()
  )}:${pad(now.getMinutes())}`
  return `${providerName} · ${stamp}`
}

/* ------------------------------------------------------------------ */
/* 视图映射（脱敏：CredentialEntry.value 永不进入视图）                */
/* ------------------------------------------------------------------ */

function toFormFieldView(field: FormField): FormFieldView | null {
  if ('hidden' in field && field.hidden === true) {
    return null
  }
  const options =
    'options' in field && Array.isArray(field.options)
      ? field.options.map((option) => option.value)
      : undefined
  const required = 'required' in field ? field.required : undefined
  return {
    name: field.key,
    type: field.type,
    ...(field.title !== undefined ? { label: field.title } : {}),
    ...(required !== undefined ? { required } : {}),
    ...(options !== undefined ? { options } : {})
  }
}

function toFormFields(fields: readonly FormField[] | undefined): FormFieldView[] | undefined {
  if (fields === undefined) {
    return undefined
  }
  const mapped = fields
    .map(toFormFieldView)
    .filter((field): field is FormFieldView => field !== null)
  return mapped.length > 0 ? mapped : undefined
}

function toAuthMethodViews(integration: IntegrationInfo | undefined): AuthMethodView[] {
  if (integration === undefined) {
    return []
  }
  return integration.methods.map((method): AuthMethodView => {
    switch (method.type) {
      case 'key': {
        const fields = toFormFields(method.form)
        return {
          type: 'key',
          label: method.label ?? 'API Key',
          ...(fields !== undefined ? { fields } : {})
        }
      }
      case 'oauth': {
        const fields = toFormFields(method.form)
        return {
          type: 'oauth',
          methodID: method.id,
          label: method.label,
          ...(fields !== undefined ? { fields } : {})
        }
      }
      case 'external': {
        const fields = toFormFields(method.form)
        return {
          type: 'external',
          methodID: method.id,
          label: method.label,
          ...(fields !== undefined ? { fields } : {})
        }
      }
      case 'command':
        return { type: 'command', methodID: method.id, label: method.label }
      case 'env':
        return { type: 'env', label: `Environment (${method.names.join(', ')})` }
    }
  })
}

/** Provider 四态（data-model §状态机）：disabled 优先；有连接且无 needs_auth → connected。 */
export function computeProviderStatus(
  info: ProviderInfo,
  integration: IntegrationInfo | undefined
): ProviderAuthStatus {
  if (info.integrationID === undefined || info.integrationID.length === 0) {
    return 'no-auth'
  }
  if (info.activation === 'disabled') {
    return 'disabled'
  }
  if (integration === undefined || integration.connections.length === 0) {
    return 'needs-auth'
  }
  const needsAuth = integration.connections.some(
    (connection) => connection.status?.status === 'needs_auth'
  )
  return needsAuth ? 'needs-auth' : 'connected'
}

function toCredentialView(entry: CredentialEntry): CredentialView {
  return {
    id: entry.id,
    integrationID: entry.integrationID,
    label: entry.label,
    type: entry.value.type,
    active: entry.active
  }
}

function toProviderView(
  info: ProviderInfo,
  integration: IntegrationInfo | undefined,
  credentials: readonly CredentialEntry[]
): ProviderView {
  return {
    id: info.id,
    name: info.name,
    activation: info.activation,
    status: computeProviderStatus(info, integration),
    ...(info.integrationID !== undefined ? { integrationID: info.integrationID } : {}),
    methods: toAuthMethodViews(integration),
    credentials:
      integration === undefined
        ? []
        : credentials
            .filter((entry) => entry.integrationID === integration.id)
            .map(toCredentialView)
  }
}

function toModelCostView(cost: ModelInfo['cost'][number]): ModelCostView {
  return {
    input: cost.input,
    output: cost.output,
    cacheRead: cost.cache.read,
    cacheWrite: cost.cache.write
  }
}

interface ProviderAggregate {
  info: ProviderInfo
  integration: IntegrationInfo | undefined
  status: ProviderAuthStatus
}

function toModelView(info: ModelInfo, provider: ProviderAggregate | undefined): ModelView {
  const providerAvailable =
    provider !== undefined &&
    (provider.status === 'no-auth' || provider.status === 'connected')
  return {
    id: info.id,
    modelID: info.modelID,
    providerID: info.providerID,
    providerName: provider?.info.name ?? info.providerID,
    name: info.name,
    tools: info.capabilities.tools,
    inputModalities: [...info.capabilities.input],
    outputModalities: [...info.capabilities.output],
    contextLimit: info.limit.context,
    outputLimit: info.limit.output,
    cost: info.cost.map(toModelCostView),
    status: info.status,
    enabled: info.enabled && providerAvailable
  }
}

/* ------------------------------------------------------------------ */
/* 网关                                                                */
/* ------------------------------------------------------------------ */

export async function createModelsClient(
  connection: ChatConnectionInfo
): Promise<ModelsGatewayClient> {
  const { OpenCode } = await import('@opencode/client')
  return OpenCode.make({ baseUrl: connection.baseUrl, headers: connection.headers })
}

export function createModelsGateway(options: ModelsGatewayOptions): ModelsGateway {
  const createClient = options.createClient ?? createModelsClient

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

  async function listCredentials(client: ModelsGatewayClient): Promise<CredentialEntry[]> {
    try {
      return await client.credential.list()
    } catch (error) {
      throw normalizeModelsError(error, { fallbackMessage: '获取凭证列表失败' })
    }
  }

  async function resolveProvider(
    client: ModelsGatewayClient,
    providerID: string
  ): Promise<ProviderInfo> {
    try {
      const output = await client.provider.get({ providerID })
      return output.data
    } catch (error) {
      throw normalizeModelsError(error, {
        fallbackMessage: '未找到模型 Provider',
        notFoundCode: 'MODEL_PROVIDER_NOT_FOUND'
      })
    }
  }

  async function findIntegration(
    client: ModelsGatewayClient,
    integrationID: string
  ): Promise<IntegrationInfo | null> {
    try {
      const output = await client.integration.list()
      return output.data.find((integration) => integration.id === integrationID) ?? null
    } catch (error) {
      throw normalizeModelsError(error, { fallbackMessage: '获取认证集成失败' })
    }
  }

  async function activateIfNeeded(
    client: ModelsGatewayClient,
    entry: CredentialEntry,
    activate: boolean
  ): Promise<CredentialView> {
    if (!activate || entry.active) {
      return toCredentialView(entry)
    }
    try {
      await client.credential.activate({ credentialID: entry.id })
    } catch (error) {
      throw normalizeModelsError(error, {
        fallbackMessage: '激活凭证失败',
        notFoundCode: 'MODEL_CREDENTIAL_INVALID',
        clientErrorCode: 'MODEL_CREDENTIAL_INVALID'
      })
    }
    return toCredentialView({ ...entry, active: true })
  }

  async function createKeyCredential(
    client: ModelsGatewayClient,
    record: RawRecord
  ): Promise<CredentialView> {
    const providerID = requireString(record['providerID'], 'providerID')
    const key = requireKey(record['key'])
    const label = optionalLabel(record['label'])
    const activate = optionalBoolean(record['activate'], 'activate') ?? true

    const provider = await resolveProvider(client, providerID)
    const integrationID = provider.integrationID
    if (integrationID === undefined || integrationID.length === 0) {
      throw modelError('MODEL_PROVIDER_NOT_FOUND', '该 Provider 无需认证或不支持凭证配置')
    }
    const integration = await findIntegration(client, integrationID)
    if (integration === null || !integration.methods.some((method) => method.type === 'key')) {
      throw modelError('MODEL_PROVIDER_NOT_FOUND', '该 Provider 不支持 Key 认证')
    }

    const credentialLabel = label ?? defaultCredentialLabel(provider.name)
    const knownIDs = new Set((await listCredentials(client)).map((entry) => entry.id))
    try {
      await client.integration.connect.key({ integrationID, key, label: credentialLabel })
    } catch (error) {
      throw normalizeModelsError(error, {
        fallbackMessage: '保存 Key 凭证失败',
        notFoundCode: 'MODEL_PROVIDER_NOT_FOUND',
        clientErrorCode: 'MODEL_CREDENTIAL_INVALID'
      })
    }
    const entries = await listCredentials(client)
    const created =
      entries.find(
        (entry) =>
          !knownIDs.has(entry.id) &&
          entry.integrationID === integrationID &&
          entry.value.type === 'key'
      ) ??
      entries.find(
        (entry) =>
          entry.integrationID === integrationID &&
          entry.value.type === 'key' &&
          entry.label === credentialLabel
      )
    if (created === undefined) {
      throw modelError('MODEL_CREDENTIAL_INVALID', '引擎未返回新建凭证')
    }
    return await activateIfNeeded(client, created, activate)
  }

  async function createExternalCredential(
    client: ModelsGatewayClient,
    record: RawRecord
  ): Promise<CredentialView> {
    const providerID = requireString(record['providerID'], 'providerID')
    const methodID = requireString(record['methodID'], 'methodID')
    const label = optionalLabel(record['label'])
    const activate = optionalBoolean(record['activate'], 'activate') ?? true

    const provider = await resolveProvider(client, providerID)
    const integrationID = provider.integrationID
    if (integrationID === undefined || integrationID.length === 0) {
      throw modelError('MODEL_PROVIDER_NOT_FOUND', '该 Provider 无需认证或不支持凭证配置')
    }
    const integration = await findIntegration(client, integrationID)
    const externalMethod = integration?.methods.find(
      (method) => method.type === 'external' && method.id === methodID
    )
    if (externalMethod === undefined) {
      throw modelError('MODEL_PROVIDER_NOT_FOUND', '该 Provider 不支持所选外部认证方式')
    }

    const credentialLabel = label ?? defaultCredentialLabel(provider.name)
    const knownIDs = new Set((await listCredentials(client)).map((entry) => entry.id))
    try {
      await client.integration.connect.external({
        integrationID,
        methodID,
        label: credentialLabel
      })
    } catch (error) {
      throw normalizeModelsError(error, {
        fallbackMessage: '登记外部凭证失败',
        notFoundCode: 'MODEL_PROVIDER_NOT_FOUND',
        clientErrorCode: 'MODEL_CREDENTIAL_INVALID'
      })
    }
    const entries = await listCredentials(client)
    const created =
      entries.find(
        (entry) =>
          !knownIDs.has(entry.id) &&
          entry.integrationID === integrationID &&
          entry.value.type === 'external' &&
          entry.value.methodID === methodID
      ) ??
      entries.find(
        (entry) =>
          entry.integrationID === integrationID &&
          entry.value.type === 'external' &&
          entry.label === credentialLabel
      )
    if (created === undefined) {
      throw modelError('MODEL_CREDENTIAL_INVALID', '引擎未返回新建凭证')
    }
    return await activateIfNeeded(client, created, activate)
  }

  return {
    async listProviders() {
      const client = await getClient()
      try {
        const [providers, integrations, credentials] = await Promise.all([
          client.provider.list(),
          client.integration.list(),
          client.credential.list()
        ])
        const integrationByID = new Map(
          integrations.data.map((integration) => [integration.id, integration])
        )
        return providers.data.map((info) =>
          toProviderView(
            info,
            info.integrationID !== undefined ? integrationByID.get(info.integrationID) : undefined,
            credentials
          )
        )
      } catch (error) {
        throw normalizeModelsError(error, { fallbackMessage: '获取 Provider 列表失败' })
      }
    },

    async listModels() {
      const client = await getClient()
      try {
        const [models, providers, integrations] = await Promise.all([
          client.model.list(),
          client.provider.list(),
          client.integration.list()
        ])
        const integrationByID = new Map(
          integrations.data.map((integration) => [integration.id, integration])
        )
        const aggregateByProvider = new Map<string, ProviderAggregate>(
          providers.data.map((info) => [
            info.id,
            {
              info,
              integration:
                info.integrationID !== undefined
                  ? integrationByID.get(info.integrationID)
                  : undefined,
              status: computeProviderStatus(
                info,
                info.integrationID !== undefined
                  ? integrationByID.get(info.integrationID)
                  : undefined
              )
            }
          ])
        )
        return models.data
          .slice(0, MODEL_LIST_PAGE_SIZE)
          .map((info) => toModelView(info, aggregateByProvider.get(info.providerID)))
      } catch (error) {
        throw normalizeModelsError(error, { fallbackMessage: '获取模型列表失败' })
      }
    },

    async listAgents() {
      const client = await getClient()
      try {
        const agents = await client.agent.list()
        return agents.data.map(
          (info): AgentView => ({
            id: info.id,
            name: info.name,
            mode: info.mode,
            hidden: info.hidden
          })
        )
      } catch (error) {
        throw normalizeModelsError(error, { fallbackMessage: '获取 Agent 列表失败' })
      }
    },

    async createCredential(input) {
      const record = asRecord(input)
      if (record === null) {
        throw modelError('MODEL_INVALID_INPUT', '凭证参数不合法')
      }
      const type = record['type']
      if (type !== 'key' && type !== 'external') {
        throw modelError('MODEL_INVALID_INPUT', '凭证类型必须为 key 或 external')
      }
      const client = await getClient()
      return type === 'key'
        ? await createKeyCredential(client, record)
        : await createExternalCredential(client, record)
    },

    async activateCredential(input) {
      const record = asRecord(input)
      const credentialID = requireString(record?.['credentialID'], 'credentialID')
      const client = await getClient()
      try {
        await client.credential.activate({ credentialID })
      } catch (error) {
        throw normalizeModelsError(error, {
          fallbackMessage: '激活凭证失败',
          notFoundCode: 'MODEL_CREDENTIAL_INVALID',
          clientErrorCode: 'MODEL_CREDENTIAL_INVALID'
        })
      }
      return { ok: true }
    },

    async removeCredential(input) {
      const record = asRecord(input)
      const credentialID = requireString(record?.['credentialID'], 'credentialID')
      const client = await getClient()
      try {
        await client.credential.remove({ credentialID })
      } catch (error) {
        throw normalizeModelsError(error, {
          fallbackMessage: '删除凭证失败',
          notFoundCode: 'MODEL_CREDENTIAL_INVALID',
          clientErrorCode: 'MODEL_CREDENTIAL_INVALID'
        })
      }
      return { ok: true }
    }
  }
}
