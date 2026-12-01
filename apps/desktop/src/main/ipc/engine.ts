import type { EngineRuntimeState, IpcEventChannel } from '@riccon/shared'
import type { IpcRegistry } from './registry'

/**
 * 引擎状态 IPC（contracts/ipc-contract.md T014）：
 * - engine:getState / engine:restart 经 registry 白名单注册（未知通道由 registry 拒绝）
 * - 状态转换经 engine:stateChanged 事件推送（renderer 订阅）
 * 依赖以结构接口注入，便于纯 Node 测试。
 */

export interface EngineStateSource {
  getState(): EngineRuntimeState
  restart(): Promise<EngineRuntimeState>
  subscribe(listener: (state: EngineRuntimeState) => void): () => void
}

export type IpcEventBroadcast = (channel: IpcEventChannel, payload: unknown) => void

/** 注册引擎 IPC 与事件广播；返回取消订阅函数（应用退出时释放）。 */
export function registerEngineIpc(
  registry: IpcRegistry,
  source: EngineStateSource,
  broadcast: IpcEventBroadcast
): () => void {
  registry.register('engine:getState', () => source.getState())
  registry.register('engine:restart', async () => await source.restart())
  return source.subscribe((state) => {
    broadcast('engine:stateChanged', state)
  })
}
