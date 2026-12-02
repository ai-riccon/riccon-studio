import { Alert, Button, Input, Modal, Result, Space, Typography } from 'antd'
import React from 'react'
import {
  OAUTH_ATTEMPT_MAX_MS,
  OAUTH_POLL_INTERVAL_MS,
  isRError,
  type OAuthAttemptView,
  type OAuthCompleteInput,
  type OAuthConnectInput,
  type OAuthStatusInput,
  type OAuthStatusView,
  type RError
} from '@riccon/shared'
import { zhCN } from '../i18n/zh-CN'
import { openExternalUrl } from './bridge'

/**
 * 003 T017 OAuth 引导向导（data-model.md §OAuthAttemptView、research R2/B2 R3）：
 * - 单并发 attempt：说明/打开浏览器/轮询（500ms 退避至 2s）/code 提交/取消/超时/重试
 * - 本地兜底：min(引擎 expiresAt, now + OAUTH_ATTEMPT_MAX_MS)
 * - status/complete 的 MODEL_OAUTH_FAILED 视为可重试：保留 attempt 与向导，可重试提交/轮询
 * - 控制器无框架依赖（可注入定时器/时钟/IPC，便于单测）；组件为受控展示体
 */

export type OAuthWizardPhase =
  | 'idle'
  | 'connecting'
  | 'pending'
  | 'complete'
  | 'failed'
  | 'expired'
  | 'cancelled'

export interface OAuthWizardState {
  phase: OAuthWizardPhase
  attempt: OAuthAttemptView | null
  error: RError | null
  submitting: boolean
}

export interface OAuthWizardApi {
  oauthConnect(input: OAuthConnectInput): Promise<OAuthAttemptView | RError>
  oauthStatus(input: OAuthStatusInput): Promise<OAuthStatusView | RError>
  oauthComplete(input: OAuthCompleteInput): Promise<OAuthStatusView | RError>
  oauthCancel(input: OAuthStatusInput): Promise<{ ok: true } | RError>
}

export interface OAuthWizardControllerOptions {
  api: OAuthWizardApi
  /** 默认 window.open(url, '_blank', 'noopener,noreferrer')。 */
  openUrl?: (url: string) => void
  now?: () => number
  setTimeoutFn?: (handler: () => void, ms: number) => ReturnType<typeof setTimeout>
  clearTimeoutFn?: (handle: ReturnType<typeof setTimeout>) => void
  pollIntervalMs?: number
  maxPollIntervalMs?: number
  attemptMaxMs?: number
}

export interface OAuthWizardController {
  getState(): OAuthWizardState
  subscribe(listener: (state: OAuthWizardState) => void): () => void
  start(input: OAuthConnectInput): Promise<void>
  submitCode(code?: string): Promise<void>
  cancel(): Promise<void>
  retry(): Promise<void>
  dispose(): void
}

function toRError(error: unknown): RError {
  if (isRError(error)) {
    return error
  }
  return {
    code: 'INTERNAL',
    message: 'OAuth 操作失败，请重试',
    detail: error instanceof Error ? error.message : String(error)
  }
}

function readInputValue(event: { target: unknown }): string {
  const target = event.target as { value?: unknown }
  return typeof target.value === 'string' ? target.value : ''
}

const INITIAL_STATE: OAuthWizardState = {
  phase: 'idle',
  attempt: null,
  error: null,
  submitting: false
}

export function createOAuthWizardController(
  options: OAuthWizardControllerOptions
): OAuthWizardController {
  const now = options.now ?? Date.now
  const setTimeoutFn =
    options.setTimeoutFn ??
    ((handler: () => void, ms: number): ReturnType<typeof setTimeout> =>
      setTimeout(handler, ms))
  const clearTimeoutFn =
    options.clearTimeoutFn ??
    ((handle: ReturnType<typeof setTimeout>): void => clearTimeout(handle))
  const openUrl =
    options.openUrl ??
    ((url: string): void => {
      openExternalUrl(url)
    })
  const pollStart = options.pollIntervalMs ?? OAUTH_POLL_INTERVAL_MS
  const pollMax = options.maxPollIntervalMs ?? 2000
  const attemptMax = options.attemptMaxMs ?? OAUTH_ATTEMPT_MAX_MS

  let state: OAuthWizardState = INITIAL_STATE
  const listeners = new Set<(state: OAuthWizardState) => void>()
  let timer: ReturnType<typeof setTimeout> | null = null
  let interval = pollStart
  let deadline = 0
  let lastInput: OAuthConnectInput | null = null

  function setState(patch: Partial<OAuthWizardState>): void {
    state = { ...state, ...patch }
    for (const listener of [...listeners]) {
      listener(state)
    }
  }

  function clearTimer(): void {
    if (timer !== null) {
      clearTimeoutFn(timer)
      timer = null
    }
  }

  function schedule(): void {
    clearTimer()
    timer = setTimeoutFn(() => {
      timer = null
      void poll()
    }, interval)
  }

  function isExpired(): boolean {
    return now() >= deadline
  }

  async function poll(): Promise<void> {
    const attempt = state.attempt
    if (attempt === null || state.phase !== 'pending' || state.submitting) {
      return
    }
    if (isExpired()) {
      clearTimer()
      setState({ phase: 'expired', error: null })
      void options.api.oauthCancel({ attemptID: attempt.attemptID }).catch(() => undefined)
      return
    }
    let result: OAuthStatusView | RError
    try {
      result = await options.api.oauthStatus({ attemptID: attempt.attemptID })
    } catch (error) {
      result = toRError(error)
    }
    if (isRError(result)) {
      // B2 R3：MODEL_OAUTH_FAILED 可重试；保留 attempt 与向导
      clearTimer()
      setState({ phase: 'failed', error: result })
      return
    }
    switch (result.status) {
      case 'pending':
        interval = Math.min(interval * 2, pollMax)
        schedule()
        return
      case 'complete':
        clearTimer()
        setState({ phase: 'complete', error: null })
        return
      case 'failed':
        clearTimer()
        setState({ phase: 'failed', error: null })
        return
      case 'expired':
        clearTimer()
        setState({ phase: 'expired', error: null })
        return
    }
  }

  async function start(input: OAuthConnectInput): Promise<void> {
    lastInput = input
    clearTimer()
    interval = pollStart
    setState({ phase: 'connecting', attempt: null, error: null, submitting: false })
    let attempt: OAuthAttemptView | RError
    try {
      attempt = await options.api.oauthConnect(input)
    } catch (error) {
      attempt = toRError(error)
    }
    if (isRError(attempt)) {
      setState({ phase: 'failed', error: attempt })
      return
    }
    deadline = Math.min(attempt.expiresAt, now() + attemptMax)
    setState({ phase: 'pending', attempt, error: null })
    try {
      openUrl(attempt.url)
    } catch {
      // 浏览器打开失败不阻断向导（用户可复制/再次点击打开）
    }
    schedule()
  }

  async function submitCode(code?: string): Promise<void> {
    const attempt = state.attempt
    if (attempt === null || state.submitting) {
      return
    }
    clearTimer()
    setState({ submitting: true, error: null })
    const trimmed = code?.trim()
    let result: OAuthStatusView | RError
    try {
      result = await options.api.oauthComplete({
        attemptID: attempt.attemptID,
        ...(trimmed !== undefined && trimmed.length > 0 ? { code: trimmed } : {})
      })
    } catch (error) {
      result = toRError(error)
    }
    if (isRError(result)) {
      // 保留 attempt；继续轮询以便引擎侧最终完成（错误供 UI 提示/重试）
      setState({ submitting: false, error: result })
      if (!isExpired()) {
        schedule()
      }
      return
    }
    switch (result.status) {
      case 'complete':
        setState({ submitting: false, phase: 'complete' })
        return
      case 'failed':
        setState({ submitting: false, phase: 'failed' })
        return
      case 'expired':
        setState({ submitting: false, phase: 'expired' })
        return
      case 'pending':
        setState({ submitting: false, phase: 'pending' })
        schedule()
        return
    }
  }

  async function cancel(): Promise<void> {
    const attempt = state.attempt
    clearTimer()
    if (attempt !== null) {
      try {
        void options.api.oauthCancel({ attemptID: attempt.attemptID }).catch(() => undefined)
      } catch {
        // 引擎不可达时本地仍终止向导
      }
    }
    setState({ phase: 'cancelled', submitting: false })
  }

  async function retry(): Promise<void> {
    if (state.attempt === null) {
      if (lastInput !== null) {
        await start(lastInput)
      }
      return
    }
    if (isExpired()) {
      setState({ phase: 'expired', error: null })
      return
    }
    interval = pollStart
    setState({ phase: 'pending', error: null })
    await poll()
  }

  return {
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    start,
    submitCode,
    cancel,
    retry,
    dispose: () => {
      clearTimer()
      listeners.clear()
    }
  }
}

export function oauthWizardPhaseText(phase: OAuthWizardPhase): string {
  switch (phase) {
    case 'idle':
      return zhCN.oauth.phase.idle
    case 'connecting':
      return zhCN.oauth.phase.connecting
    case 'pending':
      return zhCN.oauth.phase.pending
    case 'complete':
      return zhCN.oauth.phase.complete
    case 'failed':
      return zhCN.oauth.phase.failed
    case 'expired':
      return zhCN.oauth.phase.expired
    case 'cancelled':
      return zhCN.oauth.phase.cancelled
  }
}

export interface OAuthWizardBodyProps {
  state: OAuthWizardState
  code: string
  onCodeChange(code: string): void
  onOpenBrowser(): void
  onSubmit(): void
  onCancel(): void
  onRetry(): void
  onClose(): void
}

/** 向导内容（独立可测；Modal 包装见 OAuthWizard）。 */
export function OAuthWizardBody(props: OAuthWizardBodyProps): React.JSX.Element {
  const { state, code } = props
  const attempt = state.attempt

  if (state.phase === 'complete') {
    return (
      <div data-testid="oauth-wizard-body" data-phase="complete">
        <Result
          status="success"
          title={zhCN.oauth.successTitle}
          subTitle={zhCN.oauth.successHint}
          extra={
            <Button type="primary" onClick={props.onClose}>
              {zhCN.common.close}
            </Button>
          }
        />
      </div>
    )
  }

  return (
    <div data-testid="oauth-wizard-body" data-phase={state.phase}>
      <Typography.Paragraph type="secondary">
        {attempt?.instructions ?? zhCN.oauth.preparing}
      </Typography.Paragraph>

      {attempt !== null ? (
        <div style={{ marginBottom: 12 }} data-testid="oauth-attempt">
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {zhCN.oauth.authUrl}
          </Typography.Text>
          <Typography.Paragraph
            copyable
            style={{
              fontSize: 12,
              wordBreak: 'break-all',
              background: 'var(--ric-surface-subtle)',
              border: '1px solid var(--ric-border)',
              borderRadius: 8,
              padding: 8,
              marginBottom: 8
            }}
          >
            {attempt.url}
          </Typography.Paragraph>
          <Typography.Text type="secondary" style={{ fontSize: 12 }} data-testid="oauth-phase">
            {oauthWizardPhaseText(state.phase)}
            {` · ${zhCN.oauth.modeLabel} ${attempt.mode === 'code' ? zhCN.oauth.modeCode : zhCN.oauth.modeAuto}`}
          </Typography.Text>
        </div>
      ) : null}

      {state.error !== null ? (
        <Alert
          type={state.error.code === 'MODEL_OAUTH_FAILED' ? 'warning' : 'error'}
          showIcon
          message={state.error.message}
          {...(state.error.detail !== undefined ? { description: state.error.detail } : {})}
          style={{ marginBottom: 12 }}
          data-testid="oauth-error"
        />
      ) : null}

      {state.phase === 'failed' || state.phase === 'expired' ? (
        <Alert
          type={state.phase === 'expired' ? 'warning' : 'error'}
          showIcon
          message={state.phase === 'expired' ? zhCN.oauth.expiredHint : zhCN.oauth.failedHint}
          style={{ marginBottom: 12 }}
          data-testid="oauth-terminal-error"
        />
      ) : null}

      {state.phase === 'pending' && attempt?.mode === 'code' ? (
        <Space.Compact style={{ width: '100%', marginBottom: 12 }}>
          <Input
            aria-label={zhCN.oauth.codeAria}
            placeholder={zhCN.oauth.codePlaceholder}
            value={code}
            onChange={(event) => props.onCodeChange(readInputValue(event))}
            disabled={state.submitting}
          />
          <Button
            type="primary"
            loading={state.submitting}
            disabled={code.trim().length === 0}
            onClick={props.onSubmit}
            aria-label={zhCN.oauth.submitAria}
          >
            {zhCN.oauth.submit}
          </Button>
        </Space.Compact>
      ) : null}

      <Space wrap>
        <Button
          onClick={props.onOpenBrowser}
          disabled={attempt === null}
          aria-label={zhCN.oauth.openBrowserAria}
        >
          {zhCN.oauth.openBrowser}
        </Button>
        {state.phase === 'pending' && attempt?.mode !== 'code' ? (
          <Button
            type="primary"
            loading={state.submitting}
            onClick={props.onSubmit}
            aria-label={zhCN.oauth.autoCompleteAria}
          >
            {zhCN.oauth.autoComplete}
          </Button>
        ) : null}
        {state.phase === 'failed' || state.phase === 'expired' ? (
          <Button type="primary" onClick={props.onRetry} aria-label={zhCN.oauth.retryAria}>
            {zhCN.oauth.retry}
          </Button>
        ) : null}
        <Button
          onClick={props.onCancel}
          aria-label={zhCN.oauth.cancelAria}
        >
          {zhCN.common.cancel}
        </Button>
      </Space>
    </div>
  )
}

export interface OAuthWizardProps {
  open: boolean
  state: OAuthWizardState
  code: string
  onCodeChange(code: string): void
  onOpenBrowser(): void
  onSubmit(): void
  onCancel(): void
  onRetry(): void
  onClose(): void
}

export default function OAuthWizard(props: OAuthWizardProps): React.JSX.Element {
  return (
    <Modal
      open={props.open}
      title={zhCN.oauth.title}
      footer={null}
      onCancel={props.onCancel}
      maskClosable={false}
      destroyOnHidden
    >
      <OAuthWizardBody
        state={props.state}
        code={props.code}
        onCodeChange={props.onCodeChange}
        onOpenBrowser={props.onOpenBrowser}
        onSubmit={props.onSubmit}
        onCancel={props.onCancel}
        onRetry={props.onRetry}
        onClose={props.onClose}
      />
    </Modal>
  )
}
