import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ChatSnapshotView, MessagePageView, SessionPageView, SessionView } from '@riccon/shared'
import { createChatGateway } from '../../src/main/chat/gateway'
import { EngineLifecycle } from '../../src/main/engine/lifecycle'
import { locateEngine } from '../../src/main/engine/locate'
import { registerChatIpc } from '../../src/main/ipc/chat'
import { IpcRegistry } from '../../src/main/ipc/registry'
import { allocateFreePort } from '../../e2e/fixtures/engine'
import {
  createMockModelServer,
  type MockModelServer
} from '../../e2e/fixtures/mock-model-server'
import {
  createTempWorkspace,
  probeProviderIds,
  waitForProviderReady,
  type TempWorkspace
} from '../../e2e/fixtures/workspace'

/**
 * T020 US2 集成（真实 2.4.3 引擎 + mock provider）：
 * - message.list desc 分页：验证 cursor.next 指向更早一页（否则网关映射需调整）
 * - sendPrompt → 助手文本消息落盘（MessageView.parts/role）
 * - interrupt → 会话回到 idle 且中断终态可见（session.execution.interrupted）
 * 隔离：临时 XDG/端口 + 临时工作空间；模型经本地 mock provider（被测对象仍为真实引擎）。
 */

const desktopRoot = path.resolve(__dirname, '../..')
const resourcesEngineDir = path.join(desktopRoot, 'resources', 'engine')
const engineBinary =
  process.platform === 'win32'
    ? path.join(resourcesEngineDir, 'win32-x64', 'opencode.exe')
    : path.join(resourcesEngineDir, `${process.platform}-x64`, 'opencode')
const hasEngineBinary = process.platform === 'win32' && existsSync(engineBinary)

async function waitForEvent(
  client: { event: { subscribe(options: { signal: AbortSignal }): AsyncIterable<{ type: string; data?: { sessionID?: string } }> } },
  predicate: (event: { type: string; data?: { sessionID?: string } }) => boolean,
  timeoutMs = 15_000
): Promise<void> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    for await (const event of client.event.subscribe({ signal: controller.signal })) {
      if (predicate(event)) {
        return
      }
    }
  } finally {
    clearTimeout(timer)
    controller.abort()
  }
}

async function removeWithRetry(dir: string): Promise<void> {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    try {
      await rm(dir, { recursive: true, force: true })
      return
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 300))
    }
  }
}


describe.skipIf(!hasEngineBinary)('messages/prompt/interrupt integration (real opencode)', () => {
  let stateDir: string
  let userDataDir: string
  let lifecycle: EngineLifecycle
  let mock: MockModelServer
  let workspace: TempWorkspace
  let registry: IpcRegistry
  let sessionID: string
  let sdkClient: {
    event: {
      subscribe(options: { signal: AbortSignal }): AsyncIterable<{
        type: string
        data?: { sessionID?: string }
      }>
    }
  }
  const previousXdgStateHome = process.env['XDG_STATE_HOME']
  const previousEnginePort = process.env['RICCON_ENGINE_PORT']

  beforeAll(async () => {
    stateDir = await mkdtemp(path.join(tmpdir(), 'riccon-it-msgstate-'))
    userDataDir = await mkdtemp(path.join(tmpdir(), 'riccon-it-msguser-'))
    const enginePort = await allocateFreePort()
    process.env['XDG_STATE_HOME'] = stateDir
    process.env['RICCON_ENGINE_PORT'] = String(enginePort)

    mock = await createMockModelServer()
    workspace = await createTempWorkspace({
      modelServer: { baseURL: mock.baseURL },
      permissions: [
        { action: 'read', resource: '*', effect: 'allow' },
        { action: 'shell', resource: '*', effect: 'allow' }
      ]
    })

    lifecycle = new EngineLifecycle({
      locate: () => locateEngine({ resourcesEngineDir }),
      monitorIntervalMs: 5000,
      monitorProbeTimeoutMs: 1000,
      startupTimeoutMs: 20_000
    })
    const started = await lifecycle.start()
    if (started.status !== 'ready') {
      throw new Error(`引擎未就绪：${JSON.stringify(started.error ?? started.status)}`)
    }

    const endpoint = lifecycle.getEndpoint()
    if (endpoint === null) {
      throw new Error('引擎端点缺失')
    }
    const headers: Record<string, string> =
      endpoint.auth === undefined
        ? {}
        : {
            authorization: `Basic ${Buffer.from(
              `${endpoint.auth.username}:${endpoint.auth.password}`
            ).toString('base64')}`
          }
    const { OpenCode } = await import('@opencode/client')
    const client = OpenCode.make({ baseUrl: endpoint.url, headers })
    sdkClient = client as unknown as typeof sdkClient

    // provider 注册异步：等待 project provider 就绪后再创建会话/发送
    await waitForProviderReady({
      probe: () => probeProviderIds(client, workspace.path),
      timeoutMs: 15_000
    })

    const gateway = createChatGateway({
      getConnection: async () => ({ baseUrl: endpoint.url, headers })
    })
    registry = new IpcRegistry({ handle: () => undefined })
    registerChatIpc(registry, {
      gateway,
      attachments: { pick: async () => [], validatePaths: async () => [] },
      eventBridge: { getState: () => ({ status: 'connected' }) }
    })

    const session = (await registry.dispatch('chat:createSession', {
      directory: workspace.path,
      title: 'US2 集成会话'
    })) as SessionView
    sessionID = session.id
  })

  afterAll(async () => {
    await lifecycle?.stop()
    await mock?.close()
    // Windows 下引擎退出后可能短暂占用工作空间目录（EBUSY）→ 重试清理
    for (let attempt = 0; attempt < 10; attempt += 1) {
      try {
        await workspace?.cleanup()
        break
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 300))
      }
    }
    if (previousXdgStateHome === undefined) {
      delete process.env['XDG_STATE_HOME']
    } else {
      process.env['XDG_STATE_HOME'] = previousXdgStateHome
    }
    if (previousEnginePort === undefined) {
      delete process.env['RICCON_ENGINE_PORT']
    } else {
      process.env['RICCON_ENGINE_PORT'] = previousEnginePort
    }
    for (const dir of [stateDir, userDataDir]) {
      if (dir !== undefined) {
        await removeWithRetry(dir)
      }
    }
  })

  it(
    'pages messages (desc) with cursor.next pointing to older messages',
    async () => {
      // 6 轮脚本化对话产生足量消息（每轮 user+assistant(+idle)）；
      // 逐轮等待完成，避免 inbox 队列与状态 idle 瞬时切换造成竞态
      for (let index = 0; index < 6; index += 1) {
        const before = (await registry.dispatch('chat:listMessages', {
          sessionID,
          limit: 100
        })) as MessagePageView
        mock.enqueue({ kind: 'text', text: `seed-${index}` })
        await registry.dispatch('chat:sendPrompt', { sessionID, text: `seed-${index}` })
        await expect
          .poll(
            async () => {
              const messages = (await registry.dispatch('chat:listMessages', {
                sessionID,
                limit: 100
              })) as MessagePageView
              return messages.items.length
            },
            { timeout: 15_000, interval: 150 }
          )
          .toBeGreaterThanOrEqual(before.items.length + 2)
      }

      const all = (await registry.dispatch('chat:listMessages', {
        sessionID,
        limit: 100
      })) as MessagePageView
      expect(all.items.length).toBeGreaterThanOrEqual(12)

      const page1 = (await registry.dispatch('chat:listMessages', {
        sessionID,
        limit: 5
      })) as MessagePageView
      expect(page1.items.length).toBe(5)
      expect(page1.hasMore).toBe(true)
      expect(page1.cursor).not.toBeNull()

      const page2 = (await registry.dispatch('chat:listMessages', {
        sessionID,
        limit: 5,
        cursor: page1.cursor ?? undefined
      })) as MessagePageView
      // 关键验证（T021）：desc 的 cursor.next 必须指向更早一页
      const oldestOfPage1 = page1.items.at(-1)?.createdAt ?? 0
      const newestOfPage2 = page2.items[0]?.createdAt ?? 0
      expect(newestOfPage2).toBeLessThanOrEqual(oldestOfPage1)

      const collected = new Map<string, number>()
      for (const item of page1.items) {
        collected.set(item.id, (collected.get(item.id) ?? 0) + 1)
      }
      let cursor = page1.cursor
      let guard = 0
      while (cursor !== null && guard < 20) {
        guard += 1
        const page = (await registry.dispatch('chat:listMessages', {
          sessionID,
          limit: 5,
          cursor
        })) as MessagePageView
        for (const item of page.items) {
          collected.set(item.id, (collected.get(item.id) ?? 0) + 1)
        }
        cursor = page.cursor
      }

      expect([...collected.values()].every((count) => count === 1)).toBe(true)
      expect(collected.size).toBe(all.items.length)
    },
    45_000
  )

  it(
    'sends a prompt and persists the assistant text message',
    async () => {
      mock.enqueue({ kind: 'text', text: '流式回复 OK', chunkSize: 2, chunkDelayMs: 5 })

      const result = (await registry.dispatch('chat:sendPrompt', {
        sessionID,
        text: '你好'
      })) as { accepted: boolean }
      expect(result.accepted).toBe(true)

      await expect
        .poll(
          async () => {
            const page = (await registry.dispatch('chat:listMessages', {
              sessionID,
              limit: 30
            })) as MessagePageView
            const texts = page.items.flatMap((message) =>
              message.parts.filter((part) => part.type === 'text').map((part) => part.text)
            )
            return {
              hasUser: texts.includes('你好'),
              hasAssistant: texts.join('').includes('流式回复 OK')
            }
          },
          { timeout: 20_000, interval: 250 }
        )
        .toEqual({ hasUser: true, hasAssistant: true })
    },
    45_000
  )

  it(
    'interrupts generation and converges the session back to idle',
    async () => {
      mock.enqueue({
        kind: 'text',
        text: 'X'.repeat(240),
        chunkSize: 1,
        chunkDelayMs: 60
      })

      const streamStarted = waitForEvent(
        sdkClient,
        (event) =>
          (event.type === 'session.step.started' || event.type === 'session.text.delta') &&
          event.data?.sessionID === sessionID
      )
      await registry.dispatch('chat:sendPrompt', { sessionID, text: '开始长回复' })
      await streamStarted

      // 中断（个别时刻引擎返回 interrupted=false：在 busy 期间重试至多 5 次）
      let interrupted = false
      for (let attempt = 0; attempt < 5 && !interrupted; attempt += 1) {
        const result = (await registry.dispatch('chat:interrupt', {
          sessionID
        })) as { ok: boolean }
        interrupted = result.ok
        if (!interrupted) {
          await new Promise((resolve) => setTimeout(resolve, 300))
        }
      }
      expect(interrupted).toBe(true)

      await expect
        .poll(
          async () => {
            const page = (await registry.dispatch('chat:listSessions', {
              directory: workspace.path
            })) as SessionPageView
            return page.items.find((item) => item.id === sessionID)?.status
          },
          { timeout: 20_000, interval: 250 }
        )
        .toBe('idle')

      // 中断终态可见：消息列表中 idle 消息 outcome=interrupted（2.4.3 execution.interrupted 落盘）
      const page = (await registry.dispatch('chat:listMessages', {
        sessionID,
        limit: 20
      })) as MessagePageView
      expect(page.items.some((message) => message.outcome === 'interrupted')).toBe(true)
    },
    45_000
  )

  it('returns null activeSession for a deleted session during refresh', async () => {
    const snapshot = (await registry.dispatch('chat:refresh', {
      directory: workspace.path,
      sessionID: 'ses_missing_for_refresh'
    })) as ChatSnapshotView
    expect(snapshot.activeSession).toBeNull()
  })
})
