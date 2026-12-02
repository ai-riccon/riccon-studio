import { describe, expect, it, vi } from 'vitest'
import type { PermissionRequestView, SavedPermissionView } from '@riccon/shared'
import {
  countPendingBySession,
  createPermissionService,
  type PermissionGatewayPort
} from '../permissions'

/**
 * T029 权限服务：目录作用域、待处理聚合、三决策校验/透传、已保存规则查看/撤销。
 */

const REQUESTS: PermissionRequestView[] = [
  { id: 'per_1', sessionID: 'ses_1', action: 'shell', resources: ['echo hi'], createdAt: 0 },
  { id: 'per_2', sessionID: 'ses_1', action: 'edit', resources: ['a.txt'], createdAt: 0 },
  { id: 'per_3', sessionID: 'ses_2', action: 'shell', resources: ['echo bye'], createdAt: 0 }
]

const SAVED: SavedPermissionView = {
  id: 'sav_1',
  projectID: 'prj_1',
  action: 'shell',
  resource: '*',
  createdAt: 1,
  updatedAt: 2
}

function makeGateway(): PermissionGatewayPort & Record<string, ReturnType<typeof vi.fn>> {
  return {
    listPendingPermissions: vi.fn(async () => REQUESTS),
    replyPermission: vi.fn(async () => ({ ok: true })),
    listSavedPermissions: vi.fn(async () => [SAVED]),
    removeSavedPermission: vi.fn(async () => ({ ok: true }))
  }
}

describe('permission service', () => {
  it('lists pending requests for a directory and counts per session', async () => {
    const gateway = makeGateway()
    const service = createPermissionService({ gateway })

    const summary = await service.summarize('  D:/ws/a  ')
    expect(gateway.listPendingPermissions).toHaveBeenCalledWith({ directory: 'D:/ws/a' })
    expect(summary.requests).toHaveLength(3)
    expect(summary.countsBySession).toEqual({ ses_1: 2, ses_2: 1 })

    const list = await service.listPending('D:/ws/a')
    expect(list.map((request) => request.id)).toEqual(['per_1', 'per_2', 'per_3'])
  })

  it('replies with validated decisions and passes optional message', async () => {
    const gateway = makeGateway()
    const service = createPermissionService({ gateway })

    await expect(
      service.reply({
        sessionID: 'ses_1',
        requestID: 'per_1',
        decision: 'always',
        message: '允许'
      })
    ).resolves.toEqual({ ok: true })
    expect(gateway.replyPermission).toHaveBeenCalledWith({
      sessionID: 'ses_1',
      requestID: 'per_1',
      decision: 'always',
      message: '允许'
    })
  })

  it('rejects invalid decisions and missing identifiers before calling the engine', async () => {
    const gateway = makeGateway()
    const service = createPermissionService({ gateway })

    await expect(
      service.reply({
        sessionID: 'ses_1',
        requestID: 'per_1',
        decision: 'maybe' as never
      })
    ).rejects.toMatchObject({ code: 'CHAT_INVALID_INPUT' })
    await expect(
      service.reply({ sessionID: '', requestID: 'per_1', decision: 'once' })
    ).rejects.toMatchObject({ code: 'CHAT_INVALID_INPUT' })
    expect(gateway.replyPermission).not.toHaveBeenCalled()
  })

  it('lists saved rules for the workspace directory and removes by id', async () => {
    const gateway = makeGateway()
    const service = createPermissionService({ gateway })

    await expect(service.listSaved('D:/ws/a')).resolves.toEqual([SAVED])
    expect(gateway.listSavedPermissions).toHaveBeenCalledWith({ directory: 'D:/ws/a' })

    await expect(service.removeSaved('sav_1')).resolves.toEqual({ ok: true })
    expect(gateway.removeSavedPermission).toHaveBeenCalledWith({ id: 'sav_1' })

    await expect(service.removeSaved('   ')).rejects.toMatchObject({
      code: 'CHAT_INVALID_INPUT'
    })
  })

  it('counts pending requests by session (snapshot created=0 not used)', () => {
    expect(countPendingBySession(REQUESTS)).toEqual({ ses_1: 2, ses_2: 1 })
    expect(countPendingBySession([])).toEqual({})
  })
})
