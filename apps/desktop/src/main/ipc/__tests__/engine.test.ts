import { describe, expect, it } from 'vitest'
import type { EngineRuntimeState } from '@riccon/shared'
import { IpcRegistry, type IpcTransport } from '../registry'
import { registerEngineIpc, type EngineStateSource } from '../engine'

interface FakeSource extends EngineStateSource {
  emit: (state: EngineRuntimeState) => void
  restartCalls: number
}

function makeSource(initial: EngineRuntimeState): FakeSource {
  const listeners = new Set<(state: EngineRuntimeState) => void>()
  const source: FakeSource = {
    restartCalls: 0,
    getState: () => initial,
    restart: async () => {
      source.restartCalls += 1
      return { ...initial, status: 'ready', url: 'http://127.0.0.1:4096' }
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    emit: (state) => {
      for (const listener of listeners) {
        listener(state)
      }
    }
  }
  return source
}

function makeRegistry(): IpcRegistry {
  const transport: IpcTransport = { handle: () => undefined }
  return new IpcRegistry(transport)
}

const STARTING: EngineRuntimeState = { status: 'starting', mode: 'bundled', restarts: 0 }

describe('registerEngineIpc', () => {
  it('registers exactly the engine state/restart channels and serves them', async () => {
    const registry = makeRegistry()
    const source = makeSource(STARTING)
    registerEngineIpc(registry, source, () => undefined)

    expect(registry.registeredChannels().sort()).toEqual(['engine:getState', 'engine:restart'])
    expect(await registry.dispatch('engine:getState', undefined)).toEqual(STARTING)
    const restarted = await registry.dispatch('engine:restart', undefined)
    expect(restarted).toMatchObject({ status: 'ready', url: 'http://127.0.0.1:4096' })
    expect(source.restartCalls).toBe(1)
  })

  it('broadcasts engine:stateChanged on every state transition', () => {
    const registry = makeRegistry()
    const source = makeSource(STARTING)
    const broadcasted: Array<{ channel: string; payload: unknown }> = []
    registerEngineIpc(registry, source, (channel, payload) => {
      broadcasted.push({ channel, payload })
    })

    const ready: EngineRuntimeState = {
      status: 'ready',
      mode: 'bundled',
      url: 'http://127.0.0.1:4096',
      version: '2.4.3',
      restarts: 0
    }
    source.emit(ready)
    expect(broadcasted).toEqual([{ channel: 'engine:stateChanged', payload: ready }])
  })

  it('returns an unsubscribe that stops broadcasting', () => {
    const registry = makeRegistry()
    const source = makeSource(STARTING)
    let count = 0
    const unsubscribe = registerEngineIpc(registry, source, () => {
      count += 1
    })
    source.emit(STARTING)
    expect(count).toBe(1)
    unsubscribe()
    source.emit(STARTING)
    expect(count).toBe(1)
  })
})
