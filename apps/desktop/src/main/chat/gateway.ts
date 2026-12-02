import { resolve } from 'node:path'
import type {
  AgentListInput,
  AgentListOutput,
  MessageListInput,
  ModelDefaultInput,
  ModelDefaultOutput,
  ModelListInput,
  ModelListOutput,
  PermissionReplyInput,
  PermissionRequest,
  PermissionRequestListInput,
  PermissionRequestListOutput,
  PermissionSavedInfo,
  PermissionSavedListInput,
  Project,
  SessionCreateInput,
  SessionGetInput,
  SessionInfo,
  SessionInterruptInput,
  SessionListInput,
  SessionMessageAssistant,
  SessionMessageAssistantTool,
  SessionMessageInfo,
  SessionMessageUser,
  SessionMessagesResponse,
  SessionPromptInput,
  SessionRemoveInput,
  SessionSwitchAgentInput,
  SessionSwitchModelInput,
  SessionUpdateInput,
  TokenUsageInfo,
  SessionsResponse,
  ToolContent
} from '@opencode/client'
import {
  MAX_ATTACHMENTS,
  MESSAGE_PAGE_SIZE,
  SESSION_PAGE_SIZE,
  isRError,
  type AttachmentRef,
  type DeliveryMode,
  type MessagePageView,
  type MessagePart,
  type MessageView,
  type PermissionDecision,
  type PermissionRequestView,
  type RError,
  type RErrorCode,
  type SavedPermissionView,
  type SessionPageView,
  type SessionView
} from '@riccon/shared'
import { toFileUri } from './attachments'
import type { ChatConnectionInfo } from './connection'

/**
 * 002 聊天命令网关（plan §main/chat/gateway.ts，research R1/R3/R9）：
 * - main 进程持有 @opencode/client（OpenCode.make({baseUrl, headers})，ESM-only 动态 import）
 * - 会话 CRUD / 消息分页 / prompt（files+delivery）/ interrupt / 权限 / project 薄封装
 * - 输入校验（IPC 边界防御）+ 错误规范化（CHAT_* RError；禁止裸异常穿进程边界）
 * - 展示模型映射（SessionView/MessageView/PermissionRequestView/SavedPermissionView）
 * 连接信息每次调用实时解析（引擎重启/模式切换后即刻生效）；headers 仅内存使用。
 */

/** 网关所需 SDK 表面（结构化子集，便于注入 fake client 测试）。 */
export interface ChatGatewayClient {
  /** 003 T044：切换提示展示名解析（可选；fake client 可缺省，缺失回退 id）。 */
  model?: {
    list(input?: ModelListInput): Promise<ModelListOutput>
    /**
     * 003 T049：引擎实际默认模型（US2 AC3：未显式选择时执行期使用）。
     * 可选：fake client/旧引擎缺失时保持占位，不阻断会话操作。
     */
    default?(input?: ModelDefaultInput): Promise<ModelDefaultOutput>
  }
  agent?: { list(input?: AgentListInput): Promise<AgentListOutput> }
  session: {
    list(input?: SessionListInput): Promise<SessionsResponse>
    create(input?: SessionCreateInput): Promise<SessionInfo>
    get(input: SessionGetInput): Promise<SessionInfo>
    update(input: SessionUpdateInput): Promise<void>
    remove(input: SessionRemoveInput): Promise<void>
    active(): Promise<Record<string, { type: 'running' }>>
    prompt(input: SessionPromptInput): Promise<unknown>
    interrupt(input: SessionInterruptInput): Promise<{ interrupted: boolean }>
    /** 003：会话级模型/Agent 切换（引擎持久状态 + durable 事件 + 切换消息）。 */
    switchModel(input: SessionSwitchModelInput): Promise<void>
    switchAgent(input: SessionSwitchAgentInput): Promise<void>
  }
  message: { list(input: MessageListInput): Promise<SessionMessagesResponse> }
  permission: {
    request: { list(input?: PermissionRequestListInput): Promise<PermissionRequestListOutput> }
    reply(input: PermissionReplyInput): Promise<void>
    saved: {
      list(input?: PermissionSavedListInput): Promise<PermissionSavedInfo[]>
      remove(input: { id: string }): Promise<void>
    }
  }
  project: { list(input?: { archived?: boolean }): Promise<Project[]> }
}

export interface ProjectSummary {
  id: string
  canonical: string
  name?: string
}

export interface ChatGatewayOptions {
  /** 002 connection.ts 解析的连接（baseUrl + headers）；失败应抛 CHAT_ENGINE_UNAVAILABLE。 */
  getConnection: () => Promise<ChatConnectionInfo>
  /** 测试注入；默认 dynamic import('@opencode/client').OpenCode.make。 */
  createClient?: (connection: ChatConnectionInfo) => Promise<ChatGatewayClient>
}

export interface ListSessionsInput {
  directory: string
  search?: string
  archived?: boolean
  cursor?: string
  limit?: number
}

export interface UpdateSessionInput {
  sessionID: string
  title?: string
  archived?: boolean
}

export interface ListMessagesInput {
  sessionID: string
  cursor?: string
  limit?: number
}

export interface SendPromptInput {
  sessionID: string
  text: string
  files?: AttachmentRef[]
  delivery?: DeliveryMode
}

export interface ReplyPermissionInput {
  sessionID: string
  requestID: string
  decision: PermissionDecision
  message?: string
}

export interface ChatGateway {
  listSessions(input: ListSessionsInput): Promise<SessionPageView>
  createSession(input: {
    directory: string
    title?: string
    /** 003：默认模型由 IPC 层注入（enabled 校验在 IPC 层）。 */
    model?: { providerID: string; id: string }
    agent?: string
  }): Promise<SessionView>
  /** 003：切换并返回更新后的会话快照（目标可用性校验在 IPC 层）。 */
  switchModel(input: {
    sessionID: string
    model: { providerID: string; id: string }
  }): Promise<SessionView>
  switchAgent(input: { sessionID: string; agent: string }): Promise<SessionView>
  /** 按 id 获取会话快照（T016：chat:refresh 在非首屏/归档时回退使用）。 */
  getSession(input: { sessionID: string }): Promise<SessionView>
  updateSession(input: UpdateSessionInput): Promise<SessionView>
  deleteSession(input: { sessionID: string }): Promise<{ ok: boolean }>
  listMessages(input: ListMessagesInput): Promise<MessagePageView>
  sendPrompt(input: SendPromptInput): Promise<{ accepted: boolean }>
  interrupt(input: { sessionID: string }): Promise<{ ok: boolean }>
  listPendingPermissions(input: { directory: string }): Promise<PermissionRequestView[]>
  replyPermission(input: ReplyPermissionInput): Promise<{ ok: boolean }>
  listSavedPermissions(input: { directory: string }): Promise<SavedPermissionView[]>
  removeSavedPermission(input: { id: string }): Promise<{ ok: boolean }>
  listProjects(): Promise<ProjectSummary[]>
}

/* ------------------------------------------------------------------ */
/* 错误规范化                                                          */
/* ------------------------------------------------------------------ */

const NOT_FOUND_MESSAGES: Partial<Record<RErrorCode, string>> = {
  CHAT_SESSION_NOT_FOUND: '会话不存在或已被删除',
  CHAT_PERMISSION_NOT_FOUND: '权限请求或规则不存在（可能已被处理）'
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

/** SDK/网络异常 → RError（已是 RError 原样透传）。 */
export function normalizeChatError(
  error: unknown,
  options: { notFoundCode?: RErrorCode; fallbackMessage: string }
): RError {
  if (isRError(error)) {
    return error
  }
  // 003 T042：引擎无可用模型（ModelNotSelectedError）→ 可操作引导（openSettings）
  if (/no model is available/i.test(describe(error))) {
    return {
      code: 'MODEL_NOT_AVAILABLE',
      message: '当前没有可用模型，请先在「设置 → 模型」中配置模型与凭证',
      action: 'openSettings'
    }
  }
  const status = readHttpStatus(error)
  if (status === 404 && options.notFoundCode !== undefined) {
    return {
      code: options.notFoundCode,
      message: NOT_FOUND_MESSAGES[options.notFoundCode] ?? options.fallbackMessage
    }
  }
  const message = error instanceof Error ? error.message : String(error)
  // 引擎部分端点以纯文本 "Session not found: <id>" 表达 404（2.4.3 实测 session.get/prompt）
  if (options.notFoundCode !== undefined && /not found/i.test(message)) {
    return {
      code: options.notFoundCode,
      message: NOT_FOUND_MESSAGES[options.notFoundCode] ?? options.fallbackMessage
    }
  }
  if (status === 401 || status === 403) {
    return {
      code: 'CHAT_ENGINE_UNAVAILABLE',
      message: '引擎拒绝了凭证，请检查连接配置',
      action: 'openSettings'
    }
  }
  if (isTransportError(error)) {
    return {
      code: 'CHAT_ENGINE_UNAVAILABLE',
      message: '无法连接引擎，请稍后重试',
      detail: describe(error),
      action: 'retry'
    }
  }
  return {
    code: 'INTERNAL',
    message: options.fallbackMessage,
    detail: describe(error)
  }
}

/* ------------------------------------------------------------------ */
/* 输入校验                                                            */
/* ------------------------------------------------------------------ */

function invalidInput(message: string): RError {
  return { code: 'CHAT_INVALID_INPUT', message }
}

function asRecord(input: unknown): Record<string, unknown> {
  if (typeof input !== 'object' || input === null) {
    throw invalidInput('参数必须为对象')
  }
  return input as Record<string, unknown>
}

function requireNonEmptyString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw invalidInput(`${field} 必须为非空字符串`)
  }
  return value.trim()
}

function optionalString(value: unknown, field: string): string | undefined {
  if (value === undefined || value === null) {
    return undefined
  }
  if (typeof value !== 'string') {
    throw invalidInput(`${field} 必须为字符串`)
  }
  const trimmed = value.trim()
  return trimmed.length === 0 ? undefined : trimmed
}

/** 标题：显式提供时必须为非空（CHAT_INVALID_INPUT，契约 §错误契约）。 */
function optionalTitle(value: unknown): string | undefined {
  if (value === undefined || value === null) {
    return undefined
  }
  if (typeof value !== 'string') {
    throw invalidInput('title 必须为字符串')
  }
  const trimmed = value.trim()
  if (trimmed.length === 0) {
    throw invalidInput('title 不能为空')
  }
  return trimmed
}

function optionalBoolean(value: unknown, field: string): boolean | undefined {
  if (value === undefined || value === null) {
    return undefined
  }
  if (typeof value !== 'boolean') {
    throw invalidInput(`${field} 必须为布尔值`)
  }
  return value
}

function optionalLimit(value: unknown, fallback: number): number {
  if (value === undefined || value === null) {
    return fallback
  }
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 200) {
    throw invalidInput('limit 必须为 1–200 的整数')
  }
  return value
}

function readDelivery(value: unknown): DeliveryMode | undefined {
  if (value === undefined || value === null) {
    return undefined
  }
  if (value !== 'steer' && value !== 'queue') {
    throw invalidInput('delivery 仅支持 steer/queue')
  }
  return value
}

function readDecision(value: unknown): PermissionDecision {
  if (value !== 'once' && value !== 'always' && value !== 'reject') {
    throw invalidInput('decision 仅支持 once/always/reject')
  }
  return value
}

function readAttachments(value: unknown): AttachmentRef[] {
  if (value === undefined || value === null) {
    return []
  }
  if (!Array.isArray(value)) {
    throw invalidInput('files 必须为数组')
  }
  if (value.length > MAX_ATTACHMENTS) {
    throw {
      code: 'ATTACHMENT_INVALID',
      message: `单条消息最多 ${MAX_ATTACHMENTS} 个附件`
    } satisfies RError
  }
  return value.map((item) => {
    const record = asRecord(item)
    if (typeof record['path'] !== 'string' || record['path'].trim().length === 0) {
      throw invalidInput('附件 path 必须为绝对路径字符串')
    }
    if (typeof record['name'] !== 'string' || record['name'].length === 0) {
      throw invalidInput('附件 name 必须为非空字符串')
    }
    if (typeof record['size'] !== 'number' || !Number.isFinite(record['size'])) {
      throw invalidInput('附件 size 必须为数字')
    }
    return { path: record['path'], name: record['name'], size: record['size'] }
  })
}

/** 003：可选模型引用校验（providerID/id 均非空）。 */
function readModelRefInput(value: unknown): { providerID: string; id: string } | undefined {
  if (value === undefined || value === null) {
    return undefined
  }
  const record = asRecord(value)
  if (record === null) {
    throw invalidInput('model 必须为 {providerID,id} 对象')
  }
  return {
    providerID: requireNonEmptyString(record['providerID'], 'model.providerID'),
    id: requireNonEmptyString(record['id'], 'model.id')
  }
}

/* ------------------------------------------------------------------ */
/* 展示模型映射                                                        */
/* ------------------------------------------------------------------ */

export function toSessionView(info: SessionInfo, running: boolean): SessionView {
  return {
    id: info.id,
    projectID: info.projectID,
    directory: info.location.directory,
    title: info.title ?? '',
    archived: info.time.archived !== undefined,
    createdAt: info.time.created,
    updatedAt: info.time.updated,
    status: running ? 'busy' : 'idle',
    ...(info.agent !== undefined ? { agent: info.agent } : {}),
    ...(info.model !== undefined
      ? { model: { providerID: info.model.providerID, id: info.model.id } }
      : {}),
    // 003：累计用量快照（用量卡快照校正/重开后一致）
    cost: info.cost,
    tokens: toTokenUsageView(info.tokens)
  }
}

/** 引擎 TokenUsageInfo（cache.read/write）→ 共享 TokenUsageView。 */
function toTokenUsageView(tokens: TokenUsageInfo): {
  input: number
  output: number
  reasoning: number
  cacheRead: number
  cacheWrite: number
} {
  return {
    input: tokens.input,
    output: tokens.output,
    reasoning: tokens.reasoning,
    cacheRead: tokens.cache.read,
    cacheWrite: tokens.cache.write
  }
}

/**
 * T049（US2 AC3）：引擎实际默认模型（model.default 路由）。
 * 未显式传 model 的会话在引擎执行期使用该默认；返回 null 表示无法解析
 * （model.default 为空/失败/客户端面缺失）——界面保持占位，不阻断创建/列表。
 */
async function resolveEngineDefaultModel(
  client: ChatGatewayClient,
  directory: string
): Promise<{ providerID: string; id: string } | null> {
  if (client.model?.default === undefined) {
    return null
  }
  try {
    const result = await client.model.default({ location: { directory } })
    const data = result.data
    return data === null ? null : { providerID: data.providerID, id: data.id }
  } catch {
    return null
  }
}

function toolContentText(content: readonly ToolContent[] | undefined): string | undefined {
  if (content === undefined || content.length === 0) {
    return undefined
  }
  const texts = content
    .filter((item): item is Extract<ToolContent, { type: 'text' }> => item.type === 'text')
    .map((item) => item.text)
  return texts.length === 0 ? undefined : texts.join('\n')
}

function toToolPart(part: SessionMessageAssistantTool): MessagePart {
  const state = part.state
  const base = {
    type: 'tool' as const,
    id: part.id,
    name: part.name,
    status: state.status,
    input: state.input,
    startedAt: part.time.ran ?? part.time.created,
    ...(part.time.completed !== undefined ? { completedAt: part.time.completed } : {})
  }
  if (state.status === 'completed') {
    const output = toolContentText(state.content)
    return output === undefined ? base : { ...base, output }
  }
  if (state.status === 'error') {
    const output = toolContentText(state.content)
    return {
      ...base,
      error: state.error.message,
      ...(output !== undefined ? { output } : {})
    }
  }
  return base
}

function toAssistantParts(message: SessionMessageAssistant): MessagePart[] {
  return message.content.map((part) => {
    if (part.type === 'text') {
      return { type: 'text', text: part.text }
    }
    if (part.type === 'reasoning') {
      return {
        type: 'reasoning',
        text: part.text,
        completed: part.time?.completed !== undefined
      }
    }
    return toToolPart(part)
  })
}

function toUserParts(message: SessionMessageUser): MessagePart[] {
  const parts: MessagePart[] = [{ type: 'text', text: message.text }]
  for (const file of message.files ?? []) {
    if (file.source.type === 'uri') {
      parts.push({
        type: 'file',
        uri: file.source.uri,
        ...(file.name !== undefined ? { name: file.name } : {}),
        mime: file.mime
      })
    }
  }
  return parts
}

/**
 * 引擎消息联合 → MessageView：
 * - user/assistant 保留角色；synthetic/system/skill/shell/compaction/切换类归一为 system 样式
 * - idle 消息携带生成终态 outcome（parts 为空，UI 依附最近 assistant 消息展示）
 */
export interface SwitchDisplayNames {
  modelNames: ReadonlyMap<string, string>
  agentNames: ReadonlyMap<string, string>
}

/** 切换消息展示名（目录补齐；请求失败/缺省 → 空表，回退 id）。 */
async function resolveSwitchDisplayNames(
  client: ChatGatewayClient,
  messages: readonly SessionMessageInfo[]
): Promise<SwitchDisplayNames> {
  const hasSwitch = messages.some(
    (message) => message.type === 'model-switched' || message.type === 'agent-switched'
  )
  if (!hasSwitch) {
    return { modelNames: new Map(), agentNames: new Map() }
  }
  const [models, agents] = await Promise.all([
    client.model !== undefined ? client.model.list().catch(() => null) : Promise.resolve(null),
    client.agent !== undefined ? client.agent.list().catch(() => null) : Promise.resolve(null)
  ])
  const modelNames = new Map<string, string>()
  if (models !== null) {
    for (const model of models.data) {
      modelNames.set(`${model.providerID}/${model.id}`, model.name)
    }
  }
  const agentNames = new Map<string, string>()
  if (agents !== null) {
    for (const agent of agents.data) {
      agentNames.set(agent.id, agent.name)
    }
  }
  return { modelNames, agentNames }
}

export function toMessageView(
  message: SessionMessageInfo,
  names?: SwitchDisplayNames
): MessageView {
  const createdAt = message.time.created
  switch (message.type) {
    case 'user':
      return { id: message.id, role: 'user', createdAt, parts: toUserParts(message) }
    case 'assistant':
      // 003：消息级用量快照（step 即时值由 overlay 提供，快照用于校正）
      return {
        id: message.id,
        role: 'assistant',
        createdAt,
        parts: toAssistantParts(message),
        ...(message.cost !== undefined ? { cost: message.cost } : {}),
        ...(message.tokens !== undefined ? { tokens: toTokenUsageView(message.tokens) } : {})
      }
    case 'idle':
      return {
        id: message.id,
        role: 'system',
        createdAt,
        parts: [],
        outcome: message.outcome
      }
    case 'system':
    case 'synthetic':
      return {
        id: message.id,
        role: 'system',
        createdAt,
        parts: [{ type: 'text', text: message.text }]
      }
    case 'skill':
      return {
        id: message.id,
        role: 'system',
        createdAt,
        parts: [{ type: 'text', text: message.text }]
      }
    case 'compaction': {
      if (message.status === 'failed') {
        return { id: message.id, role: 'system', createdAt, parts: [] }
      }
      return {
        id: message.id,
        role: 'system',
        createdAt,
        parts: [{ type: 'text', text: message.summary }]
      }
    }
    // 003：切换消息 → 系统细线提示语义（T044：优先展示名，缺失回退 id）
    case 'model-switched': {
      const displayName =
        names?.modelNames.get(`${message.model.providerID}/${message.model.id}`) ??
        message.model.id
      return {
        id: message.id,
        role: 'system',
        createdAt,
        parts: [{ type: 'text', text: `已切换模型至 ${displayName}` }]
      }
    }
    case 'agent-switched': {
      const displayName = names?.agentNames.get(message.agent) ?? message.agent
      return {
        id: message.id,
        role: 'system',
        createdAt,
        parts: [{ type: 'text', text: `已切换 Agent 至 ${displayName}` }]
      }
    }
    default:
      // shell/location-switched 等：系统样式占位（不臆造文案）
      return { id: message.id, role: 'system', createdAt, parts: [] }
  }
}

export function toPermissionRequestView(request: PermissionRequest): PermissionRequestView {
  return {
    id: request.id,
    sessionID: request.sessionID,
    action: request.action,
    resources: [...request.resources],
    ...(request.message !== undefined ? { message: request.message } : {}),
    ...(request.source !== undefined
      ? {
          source: {
            type: 'tool' as const,
            messageID: request.source.messageID,
            id: request.source.id
          }
        }
      : {}),
    // permission.request.list 快照无事件时间；列表顺序即到达顺序（事件路径由 permission.asked.created 提供）
    createdAt: 0
  }
}

export function toSavedPermissionView(saved: PermissionSavedInfo): SavedPermissionView {
  return {
    id: saved.id,
    projectID: saved.projectID,
    action: saved.action,
    resource: saved.resource,
    createdAt: saved.time.created,
    updatedAt: saved.time.updated
  }
}

/** 工作空间目录 → 引擎 projectID（project.list canonical 匹配；Windows 大小写不敏感）。 */
export function resolveProjectID(projects: readonly Project[], directory: string): string | null {
  const normalize = (value: string): string => {
    const resolved = resolve(value)
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved
  }
  const target = normalize(directory)
  const found = projects.find((project) => normalize(project.canonical) === target)
  return found?.id ?? null
}

/* ------------------------------------------------------------------ */
/* 网关                                                                */
/* ------------------------------------------------------------------ */

async function defaultCreateClient(connection: ChatConnectionInfo): Promise<ChatGatewayClient> {
  const { OpenCode } = await import('@opencode/client')
  return OpenCode.make({ baseUrl: connection.baseUrl, headers: connection.headers })
}

export function createChatGateway(options: ChatGatewayOptions): ChatGateway {
  const createClient = options.createClient ?? defaultCreateClient

  async function getClient(): Promise<ChatGatewayClient> {
    let connection: ChatConnectionInfo
    try {
      connection = await options.getConnection()
    } catch (error) {
      throw normalizeChatError(error, { fallbackMessage: '引擎连接不可用' })
    }
    try {
      return await createClient(connection)
    } catch (error) {
      throw normalizeChatError(error, { fallbackMessage: '引擎客户端初始化失败' })
    }
  }

  async function run<T>(
    notFoundCode: RErrorCode | undefined,
    fallbackMessage: string,
    task: (client: ChatGatewayClient) => Promise<T>
  ): Promise<T> {
    const client = await getClient()
    try {
      return await task(client)
    } catch (error) {
      throw normalizeChatError(error, {
        ...(notFoundCode !== undefined ? { notFoundCode } : {}),
        fallbackMessage
      })
    }
  }

  return {
    async listSessions(input) {
      const record = asRecord(input)
      const directory = requireNonEmptyString(record['directory'], 'directory')
      const search = optionalString(record['search'], 'search')
      // data-model §SessionView：归档由筛选器决定（默认 false → 仅未归档）
      const archived = optionalBoolean(record['archived'], 'archived') ?? false
      const cursor = optionalString(record['cursor'], 'cursor')
      const limit = optionalLimit(record['limit'], SESSION_PAGE_SIZE)
      const sdkInput: SessionListInput = {
        directory,
        order: 'desc',
        limit,
        archived,
        ...(search !== undefined ? { search } : {}),
        ...(cursor !== undefined ? { cursor } : {})
      }
      return await run(undefined, '获取会话列表失败', async (client) => {
        const [response, active] = await Promise.all([
          client.session.list(sdkInput),
          client.session.active().catch(() => ({}) as Record<string, { type: 'running' }>)
        ])
        const busy = new Set(Object.keys(active))
        // T049：未持久化 model 的会话（引擎默认回退路径）按执行期默认模型回显，
        // 保证刷新/重开后头部与 Composer 仍显示实际使用值（US2 AC3）。
        const engineDefault = response.data.some((info) => info.model === undefined)
          ? await resolveEngineDefaultModel(client, directory)
          : null
        return {
          items: response.data.map((info) => {
            const view = toSessionView(info, busy.has(info.id))
            return view.model === undefined && engineDefault !== null
              ? { ...view, model: engineDefault }
              : view
          }),
          cursor: response.cursor.next ?? null
        }
      })
    },

    async createSession(input) {
      const record = asRecord(input)
      const directory = requireNonEmptyString(record['directory'], 'directory')
      const title = optionalTitle(record['title'])
      const model = readModelRefInput(record['model'])
      const agent = optionalString(record['agent'], 'agent')
      const sdkInput: SessionCreateInput = {
        location: { directory },
        ...(title !== undefined ? { title } : {}),
        ...(model !== undefined ? { model } : {}),
        ...(agent !== undefined ? { agent } : {})
      }
      return await run(undefined, '创建会话失败', async (client) => {
        const view = toSessionView(await client.session.create(sdkInput), false)
        if (model !== undefined || view.model !== undefined) {
          return view
        }
        // T049（US2 AC3）：未传 model（未设默认或默认失效回退）→ 回显引擎实际默认；
        // model.default 为空时保持占位（不伪造）。
        const engineDefault = await resolveEngineDefaultModel(client, directory)
        return engineDefault === null ? view : { ...view, model: engineDefault }
      })
    },

    async switchModel(input) {
      const record = asRecord(input)
      const sessionID = requireNonEmptyString(record['sessionID'], 'sessionID')
      const model = readModelRefInput(record['model'])
      if (model === undefined) {
        throw invalidInput('model 必须为 {providerID,id} 对象')
      }
      return await run('CHAT_SESSION_NOT_FOUND', '切换模型失败', async (client) => {
        await client.session.switchModel({ sessionID, model })
        return toSessionView(await client.session.get({ sessionID }), false)
      })
    },

    async switchAgent(input) {
      const record = asRecord(input)
      const sessionID = requireNonEmptyString(record['sessionID'], 'sessionID')
      const agent = optionalString(record['agent'], 'agent')
      if (agent === undefined) {
        throw invalidInput('agent 必须为非空字符串')
      }
      return await run('CHAT_SESSION_NOT_FOUND', '切换 Agent 失败', async (client) => {
        await client.session.switchAgent({ sessionID, agent })
        return toSessionView(await client.session.get({ sessionID }), false)
      })
    },

    async getSession(input) {
      const record = asRecord(input)
      const sessionID = requireNonEmptyString(record['sessionID'], 'sessionID')
      return await run('CHAT_SESSION_NOT_FOUND', '获取会话失败', async (client) => {
        const [info, active] = await Promise.all([
          client.session.get({ sessionID }),
          client.session.active().catch(() => ({}) as Record<string, { type: 'running' }>)
        ])
        const view = toSessionView(info, Object.prototype.hasOwnProperty.call(active, sessionID))
        if (view.model !== undefined) {
          return view
        }
        // T049：单会话快照同样回显引擎默认（头部/Composer 不回落「—」，US2 AC3）。
        const engineDefault = await resolveEngineDefaultModel(client, info.location.directory)
        return engineDefault === null ? view : { ...view, model: engineDefault }
      })
    },

    async updateSession(input) {
      const record = asRecord(input)
      const sessionID = requireNonEmptyString(record['sessionID'], 'sessionID')
      const title = optionalTitle(record['title'])
      const archived = optionalBoolean(record['archived'], 'archived')
      if (title === undefined && archived === undefined) {
        throw invalidInput('至少需要提供 title 或 archived')
      }
      const sdkInput: SessionUpdateInput = {
        sessionID,
        ...(title !== undefined ? { title } : {}),
        ...(archived !== undefined ? { archived } : {})
      }
      return await run('CHAT_SESSION_NOT_FOUND', '更新会话失败', async (client) => {
        await client.session.update(sdkInput)
        return toSessionView(await client.session.get({ sessionID }), false)
      })
    },

    async deleteSession(input) {
      const record = asRecord(input)
      const sessionID = requireNonEmptyString(record['sessionID'], 'sessionID')
      return await run('CHAT_SESSION_NOT_FOUND', '删除会话失败', async (client) => {
        await client.session.remove({ sessionID })
        return { ok: true }
      })
    },

    async listMessages(input) {
      const record = asRecord(input)
      const sessionID = requireNonEmptyString(record['sessionID'], 'sessionID')
      const cursor = optionalString(record['cursor'], 'cursor')
      const limit = optionalLimit(record['limit'], MESSAGE_PAGE_SIZE)
      const sdkInput: MessageListInput = {
        sessionID,
        limit,
        // 2.4.3 实测：cursor 已编码排序方向，cursor + order 同时传入会被引擎拒绝
        // （"Cursor cannot be combined with order"）；cursor.next 即更早一页。
        ...(cursor !== undefined ? { cursor } : { order: 'desc' })
      }
      return await run('CHAT_SESSION_NOT_FOUND', '获取消息失败', async (client) => {
        const response = await client.message.list(sdkInput)
        const nextCursor = response.cursor.next ?? null
        const names = await resolveSwitchDisplayNames(client, response.data)
        return {
          items: response.data.map((message) => toMessageView(message, names)),
          cursor: nextCursor,
          hasMore: nextCursor !== null
        }
      })
    },

    async sendPrompt(input) {
      const record = asRecord(input)
      const sessionID = requireNonEmptyString(record['sessionID'], 'sessionID')
      if (typeof record['text'] !== 'string') {
        throw invalidInput('text 必须为字符串')
      }
      const files = readAttachments(record['files'])
      const delivery = readDelivery(record['delivery'])
      const sdkInput: SessionPromptInput = {
        sessionID,
        text: record['text'],
        ...(files.length > 0
          ? { files: files.map((file) => ({ uri: toFileUri(file.path), name: file.name })) }
          : {}),
        ...(delivery !== undefined ? { delivery } : {})
      }
      return await run('CHAT_SESSION_NOT_FOUND', '发送消息失败', async (client) => {
        await client.session.prompt(sdkInput)
        return { accepted: true }
      })
    },

    async interrupt(input) {
      const record = asRecord(input)
      const sessionID = requireNonEmptyString(record['sessionID'], 'sessionID')
      return await run('CHAT_SESSION_NOT_FOUND', '中断生成失败', async (client) => {
        const response = await client.session.interrupt({ sessionID })
        return { ok: response.interrupted === true }
      })
    },

    async listPendingPermissions(input) {
      const record = asRecord(input)
      const directory = requireNonEmptyString(record['directory'], 'directory')
      return await run(undefined, '获取待处理权限失败', async (client) => {
        const response = await client.permission.request.list({ location: { directory } })
        return response.data.map(toPermissionRequestView)
      })
    },

    async replyPermission(input) {
      const record = asRecord(input)
      const sessionID = requireNonEmptyString(record['sessionID'], 'sessionID')
      const requestID = requireNonEmptyString(record['requestID'], 'requestID')
      const decision = readDecision(record['decision'])
      const message = optionalString(record['message'], 'message')
      const sdkInput: PermissionReplyInput = {
        sessionID,
        requestID,
        decision,
        ...(message !== undefined ? { message } : {})
      }
      return await run('CHAT_PERMISSION_NOT_FOUND', '权限回复失败', async (client) => {
        await client.permission.reply(sdkInput)
        return { ok: true }
      })
    },

    async listSavedPermissions(input) {
      const record = asRecord(input)
      const directory = requireNonEmptyString(record['directory'], 'directory')
      return await run(undefined, '获取已保存权限规则失败', async (client) => {
        const projects = await client.project.list()
        const projectID = resolveProjectID(projects, directory)
        if (projectID === null) {
          return []
        }
        const saved = await client.permission.saved.list({ projectID })
        return saved.map(toSavedPermissionView)
      })
    },

    async removeSavedPermission(input) {
      const record = asRecord(input)
      const id = requireNonEmptyString(record['id'], 'id')
      return await run('CHAT_PERMISSION_NOT_FOUND', '撤销权限规则失败', async (client) => {
        await client.permission.saved.remove({ id })
        return { ok: true }
      })
    },

    async listProjects() {
      return await run(undefined, '获取项目列表失败', async (client) => {
        const projects = await client.project.list()
        return projects.map((project) => ({
          id: project.id,
          canonical: project.canonical,
          ...(project.name !== undefined ? { name: project.name } : {})
        }))
      })
    }
  }
}
