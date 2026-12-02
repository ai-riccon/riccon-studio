import { isRError, type RError, type SessionView } from '@riccon/shared'

/**
 * 003 T025/T028 会话切换编排（data-model.md §会话切换（状态机）、§校验规则）：
 * - 生成中（busy）不发请求（UI 已禁用；此处防御性拒绝）
 * - 失败（RError/异常）→ 返回 rollback 原值 + error；渲染层不写本地状态（回滚即原值）
 * - 成功 → 返回会话快照；最终以 session.model.selected/agent.selected 事件收敛
 */

export interface SessionSwitchApi {
  switchModel(input: {
    sessionID: string
    model: { providerID: string; id: string }
  }): Promise<SessionView | RError>
  switchAgent(input: { sessionID: string; agent: string }): Promise<SessionView | RError>
}

export interface SwitchTargets {
  model?: { providerID: string; id: string }
  agent?: string
}

export type SwitchOutcome =
  | { ok: true; session: SessionView }
  | { ok: false; error: RError; rollback: SwitchTargets }

function toRError(error: unknown): RError {
  if (isRError(error)) {
    return error
  }
  return {
    code: 'INTERNAL',
    message: '切换失败，请稍后重试',
    detail: error instanceof Error ? error.message : String(error)
  }
}

function busyError(kind: '模型' | 'Agent'): RError {
  return {
    code: 'CHAT_INVALID_INPUT',
    message: `生成中不可切换${kind}，请等待本轮完成`
  }
}

export async function requestModelSwitch(
  api: SessionSwitchApi,
  input: {
    sessionID: string
    model: { providerID: string; id: string }
    busy: boolean
    current: SwitchTargets
  }
): Promise<SwitchOutcome> {
  if (input.busy) {
    return { ok: false, error: busyError('模型'), rollback: input.current }
  }
  try {
    const result = await api.switchModel({
      sessionID: input.sessionID,
      model: input.model
    })
    if (isRError(result)) {
      return { ok: false, error: result, rollback: input.current }
    }
    return { ok: true, session: result }
  } catch (error) {
    return { ok: false, error: toRError(error), rollback: input.current }
  }
}

export async function requestAgentSwitch(
  api: SessionSwitchApi,
  input: { sessionID: string; agent: string; busy: boolean; current: SwitchTargets }
): Promise<SwitchOutcome> {
  if (input.busy) {
    return { ok: false, error: busyError('Agent'), rollback: input.current }
  }
  try {
    const result = await api.switchAgent({ sessionID: input.sessionID, agent: input.agent })
    if (isRError(result)) {
      return { ok: false, error: result, rollback: input.current }
    }
    return { ok: true, session: result }
  } catch (error) {
    return { ok: false, error: toRError(error), rollback: input.current }
  }
}
