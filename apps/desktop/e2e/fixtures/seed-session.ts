import { readFile } from 'node:fs/promises'
import path from 'node:path'

/**
 * 1000 条消息种子（T043，SC-013 / data-model §SessionMessagesWindow）：
 * - 优先 `experimental.session.import`（2.4.3 实测：1000 条一次性导入 <100ms 且落盘）
 * - import 不可用/失败 → 回退 `session.synthetic` 批量（spike 实测 2.4.3 synthetic 不落盘，
 *   仅尽力而为；结果行 notes 记录，调用方须按 method/实际计数决定断言）
 * - 直接访问本测试临时 XDG 注册的真实引擎（Basic auth 来自 service.json，禁止外泄到产品路径）
 * - 仅供 E2E 使用，不进入产品运行时
 */

export interface SeedLongSessionOptions {
  /** Playwright fixture 的临时 XDG_STATE_HOME（含 opencode/service.json）。 */
  stateDir: string
  /** 已加入工作空间的临时目录（引擎 location.directory）。 */
  workspacePath: string
  /** 默认 1000 */
  messageCount?: number
  /** 默认「长会话种子」 */
  title?: string
  /** 单次 HTTP 超时（默认 30s） */
  timeoutMs?: number
}

export interface SeedLongSessionResult {
  sessionID: string
  title: string
  /** 导入/合成请求的消息条数。 */
  messageCount: number
  method: 'import' | 'synthetic'
  /** 实际能读到的消息数（import 应等于 messageCount；synthetic 可能为 0）。 */
  persistedCount: number
  durationMs: number
  notes: string[]
}

interface EngineEndpoint {
  baseUrl: string
  headers: Record<string, string>
}

interface SessionInfoLike {
  id: string
  projectID?: string
  agent?: string
  model?: { id: string; providerID: string }
  time?: { created?: number; updated?: number }
  [key: string]: unknown
}

interface MessageCursorResponse {
  data?: unknown[]
  cursor?: { next?: string | null }
}

async function readEngineEndpoint(stateDir: string): Promise<EngineEndpoint> {
  const file = path.join(stateDir, 'opencode', 'service.json')
  const raw = JSON.parse(await readFile(file, 'utf8')) as {
    url?: unknown
    password?: unknown
  }
  if (typeof raw.url !== 'string' || raw.url.length === 0) {
    throw new Error(`引擎 service.json 缺少 url: ${file}`)
  }
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (typeof raw.password === 'string' && raw.password.length > 0) {
    headers['authorization'] = `Basic ${Buffer.from(`opencode:${raw.password}`, 'utf8').toString(
      'base64'
    )}`
  }
  return { baseUrl: raw.url.replace(/\/+$/, ''), headers }
}

async function jsonRequest<T>(
  endpoint: EngineEndpoint,
  method: 'GET' | 'POST' | 'DELETE',
  pathname: string,
  options: { body?: unknown; timeoutMs: number; unwrapData?: boolean }
): Promise<T> {
  const response = await fetch(`${endpoint.baseUrl}${pathname}`, {
    method,
    headers: endpoint.headers,
    signal: AbortSignal.timeout(options.timeoutMs),
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {})
  })
  const text = await response.text()
  if (!response.ok) {
    throw new Error(`${method} ${pathname} → HTTP ${response.status}: ${text.slice(0, 500)}`)
  }
  if (text.length === 0) {
    return undefined as T
  }
  const parsed = JSON.parse(text) as unknown
  if (
    options.unwrapData !== false &&
    typeof parsed === 'object' &&
    parsed !== null &&
    'data' in parsed
  ) {
    return (parsed as { data: T }).data
  }
  return parsed as T
}

function seedText(index: number, role: 'user' | 'assistant'): string {
  return role === 'user'
    ? `种子用户消息 #${index} · 长会话样本`
    : `种子助手回复 #${index} · 用于 1000 条消息性能与分页验证`
}

function buildSeedMessages(
  info: SessionInfoLike,
  count: number,
  runToken: string
): Array<Record<string, unknown>> {
  const now = Date.now()
  const messages: Array<Record<string, unknown>> = []
  for (let index = 0; index < count; index += 1) {
    const id = `msg_seed_${runToken}_${String(index).padStart(6, '0')}`
    const created = now - (count - index) * 1000
    if (index % 2 === 0) {
      messages.push({
        id,
        type: 'user',
        time: { created },
        text: seedText(index, 'user')
      })
    } else {
      messages.push({
        id,
        type: 'assistant',
        time: { created, completed: created + 50 },
        agent: info.agent ?? 'build',
        model: info.model ?? { id: 'echo', providerID: 'riccon-mock' },
        content: [{ type: 'text', text: seedText(index, 'assistant') }],
        finish: 'stop'
      })
    }
  }
  return messages
}

/** 读取会话消息总数（跟随 cursor.next；用于 E2E 断言种子完整性）。 */
export async function countSessionMessages(
  options: Pick<SeedLongSessionOptions, 'stateDir' | 'timeoutMs'>,
  sessionID: string
): Promise<number> {
  const endpoint = await readEngineEndpoint(options.stateDir)
  const timeoutMs = options.timeoutMs ?? 30_000
  let cursor: string | null = null
  let total = 0
  for (let page = 0; page < 100; page += 1) {
    const query = new URLSearchParams({ limit: '200' })
    if (cursor !== null) {
      query.set('cursor', cursor)
    }
    const result = await jsonRequest<MessageCursorResponse>(
      endpoint,
      'GET',
      `/api/session/${encodeURIComponent(sessionID)}/message?${query.toString()}`,
      { timeoutMs, unwrapData: false }
    )
    const items = Array.isArray(result.data) ? result.data : []
    total += items.length
    const next = result.cursor?.next ?? null
    if (next === null || items.length === 0) {
      return total
    }
    cursor = next
  }
  throw new Error(`消息分页超过 100 页（session ${sessionID}），疑似游标未推进`)
}

async function removeSession(
  endpoint: EngineEndpoint,
  sessionID: string,
  timeoutMs: number
): Promise<void> {
  try {
    await jsonRequest(endpoint, 'DELETE', `/api/session/${encodeURIComponent(sessionID)}`, {
      timeoutMs
    })
  } catch {
    // 清理失败不阻塞种子主流程
  }
}

/** 删除种子会话（E2E 收尾；引擎库为跨用例共享，需避免累积）。 */
export async function deleteSeedSession(
  options: Pick<SeedLongSessionOptions, 'stateDir' | 'timeoutMs'>,
  sessionID: string
): Promise<void> {
  const endpoint = await readEngineEndpoint(options.stateDir)
  await removeSession(endpoint, sessionID, options.timeoutMs ?? 30_000)
}

async function seedViaSynthetic(
  endpoint: EngineEndpoint,
  base: SessionInfoLike,
  count: number,
  runToken: string,
  timeoutMs: number,
  notes: string[]
): Promise<void> {
  notes.push('回退 synthetic：2.4.3 实测 synthetic 不落盘（仅尽力而为，E2E 需按 persistedCount 判定）')
  const limit = 8
  let index = 0
  const workers = Array.from({ length: limit }, async () => {
    for (;;) {
      const current = index
      index += 1
      if (current >= count) {
        return
      }
      try {
        await jsonRequest(
          endpoint,
          'POST',
          `/api/session/${encodeURIComponent(base.id)}/synthetic`,
          {
            timeoutMs,
            body: {
              id: `msg_seed_${runToken}_${String(current).padStart(6, '0')}`,
              text: seedText(current, current % 2 === 0 ? 'user' : 'assistant'),
              description: 'long-session seed'
            }
          }
        )
      } catch (error) {
        notes.push(`synthetic 第 ${current} 条失败：${String(error).slice(0, 200)}`)
        return
      }
    }
  })
  await Promise.all(workers)
}

/**
 * 创建并填充长会话。返回实际方法/计数/备注，供 E2E 与批次报告记录选择原因。
 */
export async function seedLongSession(
  options: SeedLongSessionOptions
): Promise<SeedLongSessionResult> {
  const startedAt = Date.now()
  const timeoutMs = options.timeoutMs ?? 30_000
  const count = options.messageCount ?? 1000
  const title = options.title ?? '长会话种子（1000 条）'
  const notes: string[] = []
  const runToken = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
  const endpoint = await readEngineEndpoint(options.stateDir)

  const created = await jsonRequest<SessionInfoLike>(endpoint, 'POST', '/api/session', {
    timeoutMs,
    body: { title: `${title} · 基座`, location: { directory: options.workspacePath } }
  })
  if (typeof created?.id !== 'string') {
    throw new Error('engine 创建会话响应缺少 id')
  }

  const messages = buildSeedMessages(created, count, runToken)
  const sessionID = `ses_seed_${runToken}`
  const now = Date.now()
  try {
    await jsonRequest(endpoint, 'POST', '/api/experimental/session/import', {
      timeoutMs,
      body: {
        info: {
          ...created,
          id: sessionID,
          title,
          time: { ...created.time, created: now - count * 1000, updated: now }
        },
        messages,
        location: { directory: options.workspacePath }
      }
    })
    notes.push('使用 experimental.session.import 一次性导入（2.4.3 实测可用）')
  } catch (error) {
    notes.push(`import 失败：${String(error).slice(0, 300)}`)
    await seedViaSynthetic(endpoint, created, count, runToken, timeoutMs, notes)
    const persistedCount = await countSessionMessages(
      { stateDir: options.stateDir, timeoutMs },
      created.id
    )
    return {
      sessionID: created.id,
      title: `${title} · 基座`,
      messageCount: count,
      method: 'synthetic',
      persistedCount,
      durationMs: Date.now() - startedAt,
      notes
    }
  }

  await removeSession(endpoint, created.id, timeoutMs)
  let persistedCount = 0
  try {
    persistedCount = await countSessionMessages(
      { stateDir: options.stateDir, timeoutMs },
      sessionID
    )
  } catch (error) {
    notes.push(`导入后计数失败：${String(error).slice(0, 200)}`)
  }
  if (persistedCount !== count) {
    notes.push(`导入计数不一致：期望 ${count}，实际 ${persistedCount}`)
  }
  return {
    sessionID,
    title,
    messageCount: count,
    method: 'import',
    persistedCount,
    durationMs: Date.now() - startedAt,
    notes
  }
}
