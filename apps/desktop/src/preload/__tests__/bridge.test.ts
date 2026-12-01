import { describe, expect, it, vi } from 'vitest'
import {
  IPC_INVOKE_CHANNELS,
  type AppSettingsPatch,
  type RError
} from '@riccon/shared'
import { createRicconBridge, type IpcInvoke, type IpcSubscribe } from '../bridge'

interface RecordedCall {
  channel: string
  payload: unknown
}

function makeInvoke(recorded: RecordedCall[], result: unknown = { ok: true }): IpcInvoke {
  return async (channel, payload) => {
    recorded.push({ channel, payload })
    return result
  }
}

describe('createRicconBridge surface (contract-only exposure)', () => {
  it('maps every bridge method to exactly one contract channel', async () => {
    const recorded: RecordedCall[] = []
    const bridge = createRicconBridge(makeInvoke(recorded), () => () => undefined)

    await bridge.settings.get()
    await bridge.settings.update({ update: { autoCheck: false } } satisfies AppSettingsPatch)
    await bridge.privacy.setConsent({ telemetry: true })
    await bridge.engine.getState()
    await bridge.engine.restart()
    await bridge.engine.setMode({ mode: 'bundled' })
    await bridge.engine.testConnection({ url: 'http://127.0.0.1:4096', authType: 'basic', secret: 's' })
    await bridge.engine.checkCompat({ version: '1.2.3' })
    await bridge.update.check({ target: 'engine' })
    await bridge.update.install({ target: 'engine', version: '1.2.3' })
    await bridge.update.rollback()
    await bridge.update.apply()
    await bridge.app.getInfo()
    await bridge.app.openLogs()
    await bridge.workspaces.list()

    const channels = recorded.map((call) => call.channel)
    expect([...channels].sort()).toEqual([...IPC_INVOKE_CHANNELS].sort())
    expect(new Set(channels).size).toBe(IPC_INVOKE_CHANNELS.length)

    const updateCall = recorded.find((call) => call.channel === 'settings:update')
    expect(updateCall?.payload).toEqual({ update: { autoCheck: false } })
  })

  it('subscribes to exactly the contract event channels and returns unsubscribe', () => {
    const subscriptions: Array<{
      channel: string
      unsubscribe: () => void
      listener: (payload: unknown) => void
    }> = []
    const unsubscribed: string[] = []
    const subscribe: IpcSubscribe = (channel, listener) => {
      const unsubscribe = (): void => {
        unsubscribed.push(channel)
      }
      subscriptions.push({ channel, unsubscribe, listener })
      return unsubscribe
    }
    const bridge = createRicconBridge(makeInvoke([]), subscribe)

    const listeners = {
      state: vi.fn(),
      progress: vi.fn(),
      error: vi.fn(),
      navigate: vi.fn()
    }
    const offState = bridge.onEngineStateChanged(listeners.state)
    bridge.onUpdateProgress(listeners.progress)
    bridge.onAppError(listeners.error)
    bridge.onNavigateSettings(listeners.navigate)

    expect(subscriptions.map((item) => item.channel)).toEqual([
      'engine:stateChanged',
      'update:progress',
      'app:error',
      'app:navigateSettings'
    ])

    subscriptions[3]?.listener({ tab: 'about' })
    expect(listeners.navigate).toHaveBeenCalledWith({ tab: 'about' })

    offState()
    subscriptions[0]?.unsubscribe()
    expect(unsubscribed).toContain('engine:stateChanged')
  })

  it('passes through RError results unchanged', async () => {
    const rerror: RError = { code: 'ENGINE_START_FAILED', message: '引擎启动失败', action: 'retry' }
    const bridge = createRicconBridge(makeInvoke([], rerror), () => () => undefined)
    expect(await bridge.engine.getState()).toBe(rerror)
  })
})
