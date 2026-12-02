import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isRError, type OAuthAttemptView, type RError } from '@riccon/shared'
import {
  OAuthWizardBody,
  createOAuthWizardController,
  oauthWizardPhaseText,
  type OAuthWizardApi,
  type OAuthWizardState
} from '../OAuthWizard'

/**
 * 003 T017 OAuth 向导：
 * 控制器（fake timers + fake IPC）：connect → 轮询 500ms 退避至 2s → complete/failed/expired；
 * 本地兜底超时；MODEL_OAUTH_FAILED 可重试并保留 attempt；code 提交；取消。
 * 展示体（SSR）：pending(auto/code)/failed/expired/complete 状态。
 */

const ATTEMPT: OAuthAttemptView = {
  attemptID: 'att_1',
  integrationID: 'int_1',
  url: 'https://auth.example.com/device',
  instructions: '打开浏览器完成授权后返回',
  mode: 'auto',
  expiresAt: 1_000_000
}

function makeApi(overrides: Partial<OAuthWizardApi> = {}): OAuthWizardApi {
  return {
    oauthConnect: vi.fn(async () => ATTEMPT),
    oauthStatus: vi.fn(async () => ({ status: 'pending' as const })),
    oauthComplete: vi.fn(async () => ({ status: 'complete' as const })),
    oauthCancel: vi.fn(async () => ({ ok: true as const })),
    ...overrides
  }
}

function state(overrides: Partial<OAuthWizardState> = {}): OAuthWizardState {
  return { phase: 'pending', attempt: ATTEMPT, error: null, submitting: false, ...overrides }
}

function renderBody(overrides: Partial<React.ComponentProps<typeof OAuthWizardBody>> = {}): string {
  return renderToStaticMarkup(
    React.createElement(OAuthWizardBody, {
      state: state(),
      code: '',
      onCodeChange: vi.fn(),
      onOpenBrowser: vi.fn(),
      onSubmit: vi.fn(),
      onCancel: vi.fn(),
      onRetry: vi.fn(),
      onClose: vi.fn(),
      ...overrides
    })
  )
}

describe('OAuth wizard controller', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('connects, opens the browser and polls with 500→1000ms backoff until complete', async () => {
    const clock = { value: 0 }
    const openUrl = vi.fn()
    const status = vi
      .fn()
      .mockResolvedValueOnce({ status: 'pending' })
      .mockResolvedValueOnce({ status: 'complete' })
    const api = makeApi({ oauthStatus: status })
    const controller = createOAuthWizardController({ api, openUrl, now: () => clock.value })

    await controller.start({ providerID: 'p', methodID: 'm_oauth' })
    expect(openUrl).toHaveBeenCalledWith(ATTEMPT.url)
    expect(controller.getState().phase).toBe('pending')
    expect(status).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(500)
    expect(status).toHaveBeenCalledTimes(1)
    expect(status).toHaveBeenCalledWith({ attemptID: 'att_1' })
    expect(controller.getState().phase).toBe('pending')

    // 退避：下一次 1000ms
    await vi.advanceTimersByTimeAsync(999)
    expect(status).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(status).toHaveBeenCalledTimes(2)
    expect(controller.getState().phase).toBe('complete')
    controller.dispose()
  })

  it('maps engine failed/expired statuses and stops polling', async () => {
    const failedApi = makeApi({ oauthStatus: vi.fn(async () => ({ status: 'failed' as const })) })
    const failed = createOAuthWizardController({ api: failedApi, openUrl: vi.fn(), now: () => 0 })
    await failed.start({ providerID: 'p', methodID: 'm' })
    await vi.advanceTimersByTimeAsync(500)
    expect(failed.getState().phase).toBe('failed')

    const expiredApi = makeApi({ oauthStatus: vi.fn(async () => ({ status: 'expired' as const })) })
    const expired = createOAuthWizardController({ api: expiredApi, openUrl: vi.fn(), now: () => 0 })
    await expired.start({ providerID: 'p', methodID: 'm' })
    await vi.advanceTimersByTimeAsync(500)
    expect(expired.getState().phase).toBe('expired')
    failed.dispose()
    expired.dispose()
  })

  it('enforces the local attempt timeout without completing', async () => {
    const clock = { value: 0 }
    const api = makeApi()
    const controller = createOAuthWizardController({
      api,
      openUrl: vi.fn(),
      now: () => clock.value,
      attemptMaxMs: 1000
    })
    await controller.start({ providerID: 'p', methodID: 'm' })
    clock.value = 2000
    await vi.advanceTimersByTimeAsync(500)
    expect(controller.getState().phase).toBe('expired')
    expect(api.oauthStatus).not.toHaveBeenCalled()
    expect(api.oauthCancel).toHaveBeenCalledWith({ attemptID: 'att_1' })
    controller.dispose()
  })

  it('treats MODEL_OAUTH_FAILED as retryable and keeps the attempt', async () => {
    const failure: RError = { code: 'MODEL_OAUTH_FAILED', message: '授权失败，请重试' }
    const status = vi
      .fn()
      .mockRejectedValueOnce(failure)
      .mockResolvedValueOnce({ status: 'complete' })
    const api = makeApi({ oauthStatus: status })
    const controller = createOAuthWizardController({ api, openUrl: vi.fn(), now: () => 0 })
    await controller.start({ providerID: 'p', methodID: 'm' })
    await vi.advanceTimersByTimeAsync(500)
    expect(controller.getState().phase).toBe('failed')
    expect(controller.getState().error).toEqual(failure)
    expect(controller.getState().attempt?.attemptID).toBe('att_1')

    await controller.retry()
    expect(controller.getState().phase).toBe('complete')
    controller.dispose()
  })

  it('retains the wizard when complete fails, then succeeds on retry', async () => {
    const failure: RError = { code: 'MODEL_OAUTH_FAILED', message: '完成失败' }
    const complete = vi
      .fn()
      .mockRejectedValueOnce(failure)
      .mockResolvedValueOnce({ status: 'complete' })
    const api = makeApi({ oauthComplete: complete })
    const controller = createOAuthWizardController({ api, openUrl: vi.fn(), now: () => 0 })
    await controller.start({ providerID: 'p', methodID: 'm' })

    await controller.submitCode()
    expect(controller.getState().error).toEqual(failure)
    expect(controller.getState().submitting).toBe(false)
    expect(controller.getState().attempt?.attemptID).toBe('att_1')

    await controller.submitCode()
    expect(controller.getState().phase).toBe('complete')
    controller.dispose()
  })

  it('submits trimmed codes and cancels the attempt', async () => {
    const complete = vi.fn(async () => ({ status: 'complete' as const }))
    const cancel = vi.fn(async () => ({ ok: true as const }))
    const api = makeApi({ oauthComplete: complete, oauthCancel: cancel })
    const controller = createOAuthWizardController({ api, openUrl: vi.fn(), now: () => 0 })
    await controller.start({ providerID: 'p', methodID: 'm' })
    await controller.submitCode('  abc-123  ')
    expect(complete).toHaveBeenCalledWith({ attemptID: 'att_1', code: 'abc-123' })
    expect(controller.getState().phase).toBe('complete')

    const second = createOAuthWizardController({ api, openUrl: vi.fn(), now: () => 0 })
    await second.start({ providerID: 'p', methodID: 'm' })
    await second.cancel()
    expect(cancel).toHaveBeenCalledWith({ attemptID: 'att_1' })
    expect(second.getState().phase).toBe('cancelled')
    controller.dispose()
    second.dispose()
  })

  it('reports connect failures as retryable failed state', async () => {
    const failure: RError = { code: 'MODEL_OAUTH_FAILED', message: '发起失败' }
    const api = makeApi({ oauthConnect: vi.fn(async () => failure) })
    const controller = createOAuthWizardController({ api, openUrl: vi.fn(), now: () => 0 })
    await controller.start({ providerID: 'p', methodID: 'm' })
    expect(controller.getState().phase).toBe('failed')
    expect(isRError(controller.getState().error)).toBe(true)
    controller.dispose()
  })
})

describe('OAuthWizardBody rendering', () => {
  it('renders instructions/url and code input in code mode', () => {
    const html = renderBody({ state: state({ attempt: { ...ATTEMPT, mode: 'code' } }) })
    expect(html).toContain('data-testid="oauth-wizard-body"')
    expect(html).toContain('打开浏览器完成授权后返回')
    expect(html).toContain('https://auth.example.com/device')
    expect(html).toContain('aria-label="授权码"')
    expect(html).toContain('aria-label="提交授权码"')
    expect(html).toContain('aria-label="打开浏览器授权"')
    expect(html).toContain('aria-label="取消授权"')
    expect(html).not.toContain('我已完成授权')
  })

  it('renders the auto-complete action for auto mode', () => {
    const html = renderBody()
    expect(html).toContain('aria-label="我已完成授权"')
    expect(html).not.toContain('aria-label="授权码"')
  })

  it('renders retry actions for failed/expired with error alert', () => {
    const failure: RError = { code: 'MODEL_OAUTH_FAILED', message: '授权失败，请重试' }
    const failed = renderBody({ state: state({ phase: 'failed', error: failure }) })
    expect(failed).toContain('data-testid="oauth-error"')
    expect(failed).toContain('授权失败，请重试')
    expect(failed).toContain('aria-label="重试授权"')

    const expired = renderBody({ state: state({ phase: 'expired' }) })
    expect(expired).toContain('授权已过期，请重试')
    expect(expired).toContain('aria-label="重试授权"')
  })

  it('renders completion state with close action', () => {
    const html = renderBody({ state: state({ phase: 'complete' }) })
    expect(html).toContain('data-phase="complete"')
    expect(html).toContain('授权完成')
    expect(html).toContain('关闭')
  })

  it('maps phase text for assistive display', () => {
    expect(oauthWizardPhaseText('pending')).toBe('等待浏览器授权')
    expect(oauthWizardPhaseText('expired')).toBe('授权已过期')
  })
})
