import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { APP_NAME } from '@riccon/shared'

/**
 * 冒烟单测（T004）：验证 B1 脚手架的关键装配事实。
 * 断言对行为/结构契约，不锁死易腐化数字。
 */
describe('desktop shell scaffolding smoke', () => {
  const desktopRoot = resolve(__dirname, '../../../..')

  it('resolves @riccon/shared through workspaces and exposes its identity', () => {
    expect(APP_NAME).toBe('riccon-studio')
  })

  it('declares the electron-vite main entry (out/main/index.js)', () => {
    const pkg = JSON.parse(readFileSync(resolve(desktopRoot, 'package.json'), 'utf8')) as {
      main?: string
    }
    expect(pkg.main).toBe('./out/main/index.js')
  })

  it('routes L4 build through electron-vite', () => {
    const pkg = JSON.parse(readFileSync(resolve(desktopRoot, 'package.json'), 'utf8')) as {
      scripts?: Record<string, string>
    }
    expect(pkg.scripts?.['build']).toContain('electron-vite build')
  })
})
