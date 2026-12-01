import type { AppInfo } from '@riccon/shared'
import type { IpcRegistry } from './registry'

/**
 * 应用信息/诊断 IPC（T032）：
 * - app:getInfo：应用版本/平台/架构/引擎就绪信息（About 页）
 * - app:openLogs：打开本地日志目录（userData/logs；不存在则创建）
 * 依赖注入以便纯 Node 单测（openLogs 抛错 → registry 归一化为 RError）。
 */

export interface AppIpcDeps {
  getAppInfo: () => AppInfo
  /** 打开日志目录（实现应确保目录存在；失败抛错） */
  openLogs: () => Promise<void>
}

export function registerAppIpc(registry: IpcRegistry, deps: AppIpcDeps): void {
  registry.register('app:getInfo', () => deps.getAppInfo())
  registry.register('app:openLogs', async () => {
    await deps.openLogs()
    return { ok: true }
  })
}
