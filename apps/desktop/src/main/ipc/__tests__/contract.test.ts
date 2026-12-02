import { describe, expect, it } from 'vitest'
import {
  APP_SETTINGS_SCHEMA_VERSION,
  IPC_EVENT_CHANNELS,
  IPC_INVOKE_CHANNELS,
  createDefaultAppSettings,
  isHttpUrl,
  isHttpsUrl,
  isIpcEventChannel,
  isIpcInvokeChannel,
  isRError
} from '@riccon/shared'

const CHANNEL_PATTERN = /^[a-z]+:[A-Za-z]+$/

describe('IPC contract channel lists', () => {
  it('has unique, well-formed invoke channels', () => {
    expect(new Set(IPC_INVOKE_CHANNELS).size).toBe(IPC_INVOKE_CHANNELS.length)
    for (const channel of IPC_INVOKE_CHANNELS) {
      expect(channel).toMatch(CHANNEL_PATTERN)
      expect(isIpcInvokeChannel(channel)).toBe(true)
    }
    expect(IPC_INVOKE_CHANNELS).toContain('settings:get')
    expect((IPC_INVOKE_CHANNELS as readonly string[]).includes('engine:stateChanged')).toBe(false)
  })

  it('has unique, well-formed event channels', () => {
    expect(new Set(IPC_EVENT_CHANNELS).size).toBe(IPC_EVENT_CHANNELS.length)
    for (const channel of IPC_EVENT_CHANNELS) {
      expect(channel).toMatch(CHANNEL_PATTERN)
      expect(isIpcEventChannel(channel)).toBe(true)
    }
    expect([...IPC_EVENT_CHANNELS]).toEqual([
      'engine:stateChanged',
      'update:progress',
      'app:error',
      'app:navigateSettings',
      'chat:events',
      'chat:connection',
      // 003：模型目录失效事件
      'models:invalidate',
      // 004：菜单导航到工作区文件视图
      'app:navigateFiles'
    ])
  })

  it('rejects channels outside the whitelist', () => {
    expect(isIpcInvokeChannel('evil:channel')).toBe(false)
    expect(isIpcInvokeChannel('settings:get ')).toBe(false)
    expect(isIpcEventChannel('settings:get')).toBe(false)
  })
})

describe('shared URL and error guards', () => {
  it('enforces HTTPS for update sources', () => {
    expect(isHttpsUrl('https://mirror.example.com/engine')).toBe(true)
    expect(isHttpsUrl('http://mirror.example.com')).toBe(false)
    expect(isHttpsUrl('ftp://mirror.example.com')).toBe(false)
    expect(isHttpsUrl('not-a-url')).toBe(false)
    expect(isHttpsUrl('https://')).toBe(false)
  })

  it('accepts http(s) only for external server URLs', () => {
    expect(isHttpUrl('http://127.0.0.1:4096')).toBe(true)
    expect(isHttpUrl('https://host.example.com')).toBe(true)
    expect(isHttpUrl('ws://127.0.0.1:4096')).toBe(false)
    expect(isHttpUrl('127.0.0.1:4096')).toBe(false)
  })

  it('recognizes RError shapes', () => {
    expect(isRError({ code: 'INTERNAL', message: 'x' })).toBe(true)
    expect(isRError({ code: 'INTERNAL' })).toBe(false)
    expect(isRError(new Error('x'))).toBe(false)
    expect(isRError(null)).toBe(false)
  })
})

describe('AppSettings defaults (data-model.md single source)', () => {
  it('matches documented defaults', () => {
    const settings = createDefaultAppSettings()
    expect(settings.schemaVersion).toBe(APP_SETTINGS_SCHEMA_VERSION)
    expect(settings.update.channel).toBe('official')
    expect(settings.update.sourceUrl).toBeNull()
    expect(settings.update.autoCheck).toBe(true)
    expect(settings.privacy.telemetryOptIn).toBe(false)
    expect(settings.privacy.crashReportingOptIn).toBe(false)
    expect(settings.engine.mode).toBe('bundled')
    expect(settings.engine.activeVersion).toBeNull()
    expect(settings.engine.previousVersion).toBeNull()
    expect(settings.externalServer.enabled).toBe(false)
    expect(settings.externalServer.url).toBeNull()
    expect(settings.externalServer.authType).toBe('basic')
    expect(settings.externalServer.username).toBe('opencode')
    expect(settings.externalServer.headerName).toBeNull()
    expect(settings.externalServer.secretRef).toBeNull()
  })
})
