import { describe, expect, it, vi } from 'vitest'
import type { RError, SessionView } from '@riccon/shared'
import {
  requestAgentSwitch,
  requestModelSwitch,
  type SessionSwitchApi
} from '../switch-actions'

/**
 * 003 T028 切换失败与竞态（data-model.md §会话切换（状态机）、§校验规则）：
 * 生成中 → 不发请求（防御性拒绝）；引擎错误 → rollback 原值 + RError；
 * 成功 → 返回会话快照（最终以事件收敛，不写本地）。
 */

const SESSION: SessionView = {
  id: 'ses_1',
  projectID: 'prj_1',
  directory: 'D:/ws/a',
  title: '会话',
  archived: false,
  createdAt: 1,
  updatedAt: 2,
  status: 'idle',
  model: { providerID: 'riccon-mock', id: 'echo' },
  agent: 'build'
}

const CURRENT = { model: SESSION.model, agent: SESSION.agent }

function makeApi(overrides: Partial<SessionSwitchApi> = {}): SessionSwitchApi {
  return {
    switchModel: vi.fn(async () => SESSION),
    switchAgent: vi.fn(async () => SESSION),
    ...overrides
  }
}

describe('requestModelSwitch', () => {
  it('refuses during generation without IPC (UI disabled + defense)', async () => {
    const api = makeApi()
    const outcome = await requestModelSwitch(api, {
      sessionID: 'ses_1',
      model: { providerID: 'riccon-mock-b', id: 'echo-b' },
      busy: true,
      current: CURRENT
    })
    expect(outcome.ok).toBe(false)
    if (!outcome.ok) {
      expect(outcome.error.message).toContain('生成中不可切换模型')
      expect(outcome.rollback).toEqual(CURRENT)
    }
    expect(api.switchModel).not.toHaveBeenCalled()
  })

  it('rolls back to previous values when the engine returns RError', async () => {
    const failure: RError = {
      code: 'MODEL_NOT_AVAILABLE',
      message: '目标模型不可用或未启用'
    }
    const api = makeApi({ switchModel: vi.fn(async () => failure) })
    const outcome = await requestModelSwitch(api, {
      sessionID: 'ses_1',
      model: { providerID: 'ghost', id: 'missing' },
      busy: false,
      current: CURRENT
    })
    expect(outcome.ok).toBe(false)
    if (!outcome.ok) {
      expect(outcome.error).toEqual(failure)
      expect(outcome.rollback).toEqual(CURRENT)
    }
  })

  it('normalizes thrown errors and returns the updated session on success', async () => {
    const thrown = makeApi({
      switchModel: vi.fn(async () => {
        throw new Error('boom')
      })
    })
    const failed = await requestModelSwitch(thrown, {
      sessionID: 'ses_1',
      model: { providerID: 'p', id: 'm' },
      busy: false,
      current: CURRENT
    })
    expect(failed.ok).toBe(false)
    if (!failed.ok) {
      expect(failed.error.code).toBe('INTERNAL')
      expect(failed.rollback).toEqual(CURRENT)
    }

    const ok = await requestModelSwitch(makeApi(), {
      sessionID: 'ses_1',
      model: { providerID: 'riccon-mock-b', id: 'echo-b' },
      busy: false,
      current: CURRENT
    })
    expect(ok.ok).toBe(true)
    if (ok.ok) {
      expect(ok.session.id).toBe('ses_1')
    }
  })
})

describe('requestAgentSwitch', () => {
  it('refuses during generation and rolls back on RError', async () => {
    const busy = await requestAgentSwitch(makeApi(), {
      sessionID: 'ses_1',
      agent: 'plan',
      busy: true,
      current: CURRENT
    })
    expect(busy.ok).toBe(false)
    if (!busy.ok) {
      expect(busy.error.message).toContain('生成中不可切换Agent')
    }

    const failure: RError = { code: 'MODEL_NOT_AVAILABLE', message: '目标 Agent 不可用' }
    const api = makeApi({ switchAgent: vi.fn(async () => failure) })
    const outcome = await requestAgentSwitch(api, {
      sessionID: 'ses_1',
      agent: 'ghost',
      busy: false,
      current: CURRENT
    })
    expect(outcome.ok).toBe(false)
    if (!outcome.ok) {
      expect(outcome.error).toEqual(failure)
      expect(outcome.rollback).toEqual(CURRENT)
    }
  })
})
