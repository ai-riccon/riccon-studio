import { stat } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import {
  createScenarioWorkspace,
  createTempWorkspace,
  probeProviderIds,
  waitForProviderReady
} from '../workspace'

/**
 * T002 基座自检：临时工作空间 + opencode.json（providers/model/permissions）
 * + provider 预热等待（research R6：注册异步，约 1s）。
 */

describe('temp workspace fixture', () => {
  it('writes opencode.json with mock provider, model and ask-permissions', async () => {
    const workspace = await createTempWorkspace({
      modelServer: { baseURL: 'http://127.0.0.1:4567' },
      providerID: 'riccon-mock',
      modelID: 'echo'
    })
    try {
      const config = JSON.parse(await workspace.readFile('opencode.json')) as {
        $schema: string
        model: string
        providers: Record<
          string,
          {
            name: string
            package: string
            settings: { baseURL: string }
            models: Record<string, unknown>
          }
        >
        permissions: Array<{ action: string; resource: string; effect: string }>
      }

      expect(config.$schema).toBe('https://opencode.ai/config.json')
      expect(config.model).toBe('riccon-mock/echo')
      expect(config.providers['riccon-mock']?.package).toBe(
        '@opencode/ai/providers/openai-compatible'
      )
      expect(config.providers['riccon-mock']?.settings.baseURL).toBe(
        'http://127.0.0.1:4567/v1'
      )
      expect(config.providers['riccon-mock']?.models).toHaveProperty('echo')
      expect(config.permissions).toEqual([
        { action: 'shell', resource: '*', effect: 'ask' }
      ])
    } finally {
      await workspace.cleanup()
    }
  })

  it('supports plain workspaces without a mock model server', async () => {
    const workspace = await createTempWorkspace()
    try {
      const config = JSON.parse(await workspace.readFile('opencode.json')) as {
        providers?: unknown
        model?: unknown
      }
      expect(config.providers).toBeUndefined()
      expect(config.model).toBeUndefined()
    } finally {
      await workspace.cleanup()
    }
  })

  it('supports scenario presets and config rewrites (T042)', async () => {
    const ask = await createScenarioWorkspace('permissions-ask')
    const allow = await createScenarioWorkspace('permissions-allow')
    const plain = await createScenarioWorkspace('plain')
    try {
      const askConfig = JSON.parse(await ask.readFile('opencode.json')) as {
        permissions: Array<{ effect: string }>
      }
      const allowConfig = JSON.parse(await allow.readFile('opencode.json')) as {
        permissions: Array<{ effect: string }>
      }
      expect(askConfig.permissions[0]?.effect).toBe('ask')
      expect(allowConfig.permissions[0]?.effect).toBe('allow')

      await plain.writeConfig({ $schema: 'https://opencode.ai/config.json', model: 'x/y' })
      const rewritten = JSON.parse(await plain.readFile('opencode.json')) as { model: string }
      expect(rewritten.model).toBe('x/y')
    } finally {
      await Promise.all([ask.cleanup(), allow.cleanup(), plain.cleanup()])
    }
  })

  it('writes nested files inside the workspace and cleans up idempotently', async () => {
    const workspace = await createTempWorkspace()
    const file = await workspace.writeFile('docs/notes/a.txt', 'hello')
    expect(file.startsWith(workspace.path)).toBe(true)
    expect(await workspace.readFile('docs/notes/a.txt')).toBe('hello')

    await workspace.cleanup()
    await workspace.cleanup()
    await expect(stat(workspace.path)).rejects.toThrow()
  })
})

describe('provider warm-up wait', () => {
  it('resolves with provider ids once the probe reports readiness', async () => {
    let calls = 0
    const ids = await waitForProviderReady({
      probe: async () => {
        calls += 1
        return calls < 3 ? [] : ['riccon-mock']
      },
      timeoutMs: 2_000,
      intervalMs: 10
    })
    expect(ids).toEqual(['riccon-mock'])
    expect(calls).toBe(3)
  })

  it('times out with a provider-specific error', async () => {
    await expect(
      waitForProviderReady({
        probe: async () => [],
        timeoutMs: 80,
        intervalMs: 10
      })
    ).rejects.toThrow(/provider/i)
  })

  it('adapts the SDK provider.list response shape', async () => {
    const ids = await probeProviderIds(
      {
        provider: {
          list: async () => ({ data: [{ id: 'riccon-mock' }, { id: 'anthropic' }] })
        }
      },
      '/tmp/workspace'
    )
    expect(ids).toEqual(['riccon-mock', 'anthropic'])
  })
})
