import { describe, expect, expectTypeOf, it } from 'vitest'
import type { WorkspaceRef } from '../engine'
import {
  EVENT_BATCH_INTERVAL_MS,
  EVENT_BATCH_MAX,
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS,
  MAX_SCRATCH_WORKSPACES,
  MAX_WORKSPACES,
  MESSAGE_PAGE_SIZE,
  SESSION_PAGE_SIZE,
  type AttachmentRef,
  type ChatConnectionState,
  type ChatEvent,
  type ChatEventBatch,
  type ChatSnapshotView,
  type CreateScratchWorkspaceResult,
  type MessagePageView,
  type MessagePart,
  type MessageView,
  type PermissionDecision,
  type PermissionRequestView,
  type SavedPermissionView,
  type ScratchWorkspaceRef,
  type SessionPageView,
  type SessionView,
  type WorkspaceStateView
} from '../chat'

/**
 * T003 共享领域类型与常量契约（data-model.md §实体 / §常量）。
 * 断言以「行为/可赋值性/往返序列化」为主，避免冻结与需求无关的内部细节。
 */

describe('chat constants (data-model §常量)', () => {
  it('exposes the contract limits', () => {
    expect(MAX_WORKSPACES).toBe(10)
    // 005：临时工作空间独立配额（data-model §1；不占 MAX_WORKSPACES）
    expect(MAX_SCRATCH_WORKSPACES).toBe(20)
    expect(MAX_ATTACHMENTS).toBe(10)
    // data-model §AttachmentRef：十进制 20,000,000 B（小于引擎 20MiB/项上限）
    expect(MAX_ATTACHMENT_BYTES).toBe(20_000_000)
    expect(SESSION_PAGE_SIZE).toBe(50)
    expect(MESSAGE_PAGE_SIZE).toBe(50)
    expect(EVENT_BATCH_INTERVAL_MS).toBe(16)
    expect(EVENT_BATCH_MAX).toBe(200)
  })
})

describe('chat domain types', () => {
  it('reuses WorkspaceRef inside WorkspaceStateView', () => {
    expectTypeOf<WorkspaceStateView['workspaces'][number]>().toEqualTypeOf<WorkspaceRef>()
    expectTypeOf<WorkspaceStateView['scratchWorkspaces'][number]>().toEqualTypeOf<ScratchWorkspaceRef>()

    const scratch: ScratchWorkspaceRef = {
      path: 'D:/userData/scratch/2026-12-02/3f0c1e4a-0000-4000-8000-000000000001',
      scratchId: '3f0c1e4a-0000-4000-8000-000000000001',
      createdAt: '2026-12-02T00:00:00.000Z',
      lastOpenedAt: '2026-12-02T00:00:01.000Z'
    }
    const view: WorkspaceStateView = {
      workspaces: [
        { path: 'D:/ws/a', name: 'a', lastOpenedAt: '2026-12-02T00:00:00.000Z' }
      ],
      scratchWorkspaces: [scratch],
      activeWorkspacePath: 'D:/ws/a',
      activeSessionByWorkspace: { 'D:/ws/a': 'ses_1' }
    }
    expect(JSON.parse(JSON.stringify(view))).toEqual(view)
    expect(view.scratchWorkspaces[0]?.scratchId).toBe(scratch.scratchId)
  })

  it('models the workspaces:createScratch response (data-model §2.1/§3.1)', () => {
    const workspace: ScratchWorkspaceRef = {
      path: 'D:/userData/scratch/2026-12-02/3f0c1e4a-0000-4000-8000-000000000002',
      scratchId: '3f0c1e4a-0000-4000-8000-000000000002',
      createdAt: '2026-12-02T00:00:00.000Z',
      lastOpenedAt: '2026-12-02T00:00:00.000Z'
    }
    const state: WorkspaceStateView = {
      workspaces: [],
      scratchWorkspaces: [workspace],
      activeWorkspacePath: workspace.path,
      activeSessionByWorkspace: {}
    }
    const result: CreateScratchWorkspaceResult = { state, workspace }

    expectTypeOf<CreateScratchWorkspaceResult['state']>().toEqualTypeOf<WorkspaceStateView>()
    expectTypeOf<CreateScratchWorkspaceResult['workspace']>().toEqualTypeOf<ScratchWorkspaceRef>()
    // createScratch 激活新空间（data-model §5.1）
    expect(result.state.activeWorkspacePath).toBe(result.workspace.path)
    expect(JSON.parse(JSON.stringify(result))).toEqual(result)
  })

  it('covers SessionView status/retry fields', () => {
    expectTypeOf<SessionView['status']>().toEqualTypeOf<'idle' | 'busy' | 'retry'>()

    const retrySession: SessionView = {
      id: 'ses_1',
      projectID: 'prj_1',
      directory: 'D:/ws/a',
      title: '会话',
      archived: false,
      createdAt: 1,
      updatedAt: 2,
      status: 'retry',
      retry: { attempt: 2, message: 'rate limited' }
    }
    expect(retrySession.retry?.attempt).toBe(2)
  })

  it('carries optional session usage snapshot (003 快照校正)', () => {
    const usageSession: SessionView = {
      id: 'ses_2',
      projectID: 'prj_1',
      directory: 'D:/ws/a',
      title: '用量会话',
      archived: false,
      createdAt: 1,
      updatedAt: 2,
      status: 'idle',
      cost: 1.2345,
      tokens: { input: 10, output: 5, reasoning: 2, cacheRead: 3, cacheWrite: 1 }
    }
    expect(usageSession.cost).toBe(1.2345)
    expect(usageSession.tokens?.cacheWrite).toBe(1)
    expect(JSON.parse(JSON.stringify(usageSession))).toEqual(usageSession)
  })

  it('supports all MessagePart variants and outcome/pending', () => {
    expectTypeOf<MessagePart['type']>().toEqualTypeOf<'text' | 'reasoning' | 'tool' | 'file'>()

    const message: MessageView = {
      id: 'msg_1',
      role: 'assistant',
      createdAt: 3,
      outcome: 'succeeded',
      parts: [
        { type: 'text', text: 'hello' },
        { type: 'reasoning', text: 'thinking', completed: true },
        {
          type: 'tool',
          id: 'tool_1',
          name: 'shell',
          status: 'completed',
          input: { command: 'echo hi' },
          output: 'hi',
          startedAt: 1,
          completedAt: 2
        },
        { type: 'file', uri: 'file:///D:/ws/a/note.txt', name: 'note.txt', size: 3 }
      ]
    }
    expect(message.parts).toHaveLength(4)

    const pendingUser: MessageView = {
      id: 'local_1',
      role: 'user',
      createdAt: 4,
      parts: [{ type: 'text', text: '排队中' }],
      pending: true
    }
    expect(pendingUser.pending).toBe(true)
  })

  it('models permission requests and saved rules', () => {
    expectTypeOf<PermissionDecision>().toEqualTypeOf<'once' | 'always' | 'reject'>()

    const request: PermissionRequestView = {
      id: 'per_1',
      sessionID: 'ses_1',
      action: 'shell',
      resources: ['echo hi'],
      message: '需要执行命令',
      source: { type: 'tool', messageID: 'msg_1', id: 'tool_1' },
      createdAt: 5
    }
    expect(request.resources).toEqual(['echo hi'])

    const saved: SavedPermissionView = {
      id: 'sav_1',
      projectID: 'prj_1',
      action: 'shell',
      resource: 'echo *',
      createdAt: 6,
      updatedAt: 7
    }
    expect(saved.projectID).toBe('prj_1')
  })

  it('models attachment references', () => {
    const attachment: AttachmentRef = {
      path: 'D:/ws/a/note.txt',
      name: 'note.txt',
      size: 12
    }
    expectTypeOf<AttachmentRef['size']>().toEqualTypeOf<number>()
    expect(attachment.size).toBeLessThanOrEqual(MAX_ATTACHMENT_BYTES)
  })

  it('models connection states', () => {
    expectTypeOf<ChatConnectionState['status']>().toEqualTypeOf<
      'disconnected' | 'connecting' | 'connected' | 'reconnecting' | 'failed'
    >()

    const reconnecting: ChatConnectionState = {
      status: 'reconnecting',
      attempt: 3,
      reconnected: false,
      error: { code: 'CHAT_ENGINE_UNAVAILABLE', message: '引擎不可用', action: 'retry' }
    }
    expect(reconnecting.attempt).toBe(3)

    const recovered: ChatConnectionState = { status: 'connected', reconnected: true }
    expect(recovered.reconnected).toBe(true)
  })

  it('covers every ChatEvent variant with runtime-safe shapes', () => {
    const events: ChatEvent[] = [
      { type: 'text.delta', sessionID: 's1', messageID: 'm1', ordinal: 1, delta: '你' },
      { type: 'reasoning.delta', sessionID: 's1', messageID: 'm1', ordinal: 2, delta: '想' },
      {
        type: 'tool',
        sessionID: 's1',
        messageID: 'm1',
        toolID: 't1',
        name: 'shell',
        phase: 'success',
        input: { command: 'echo hi' },
        output: 'hi'
      },
      { type: 'step', sessionID: 's1', messageID: 'm1', phase: 'started' },
      { type: 'session', sessionID: 's1', kind: 'renamed', title: '新标题' },
      { type: 'session', sessionID: 's1', kind: 'status', status: 'busy' },
      { type: 'session', sessionID: 's1', kind: 'execution', outcome: 'succeeded' },
      {
        type: 'permission',
        sessionID: 's1',
        directory: 'D:/ws/a',
        kind: 'asked',
        request: {
          id: 'p1',
          sessionID: 's1',
          action: 'shell',
          resources: ['echo hi'],
          createdAt: 1
        }
      },
      {
        type: 'permission',
        sessionID: 's1',
        directory: 'D:/ws/a',
        kind: 'replied',
        requestID: 'p1',
        decision: 'always'
      },
      { type: 'message.updated', sessionID: 's1', messageID: 'm1' }
    ]

    expect(new Set(events.map((event) => event.type))).toEqual(
      new Set([
        'text.delta',
        'reasoning.delta',
        'tool',
        'step',
        'session',
        'permission',
        'message.updated'
      ])
    )
    expect(JSON.parse(JSON.stringify(events))).toEqual(events)
  })

  it('models paged and snapshot views (contracts/ipc-contract.md)', () => {
    const sessionPage: SessionPageView = { items: [], cursor: null }
    const messagePage: MessagePageView = { items: [], cursor: null, hasMore: false }
    const batch: ChatEventBatch = { seq: 1, events: [] }
    const snapshot: ChatSnapshotView = {
      workspacePath: 'D:/ws/a',
      sessions: sessionPage,
      activeSession: null,
      pendingPermissionCounts: {},
      connection: { status: 'connected' }
    }

    expect(messagePage.hasMore).toBe(false)
    expect(batch.seq).toBe(1)
    expect(snapshot.connection.status).toBe('connected')
  })
})
