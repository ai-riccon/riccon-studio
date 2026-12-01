import { contextBridge, ipcRenderer } from 'electron'
import type { IpcEventChannel, IpcInvokeChannel } from '@riccon/shared'
import { createRicconBridge, type RicconBridge } from './bridge'

/**
 * preload 入口：contextBridge 暴露类型化 window.riccon。
 * 仅桥接 shared 契约通道（白名单）；不向 renderer 暴露 ipcRenderer / Node 能力。
 */
const bridge: RicconBridge = createRicconBridge(
  (channel: IpcInvokeChannel, payload?: unknown) => ipcRenderer.invoke(channel, payload),
  (channel: IpcEventChannel, listener: (payload: unknown) => void) => {
    const wrapped = (_event: unknown, payload: unknown): void => {
      listener(payload)
    }
    ipcRenderer.on(channel, wrapped)
    return () => {
      ipcRenderer.removeListener(channel, wrapped)
    }
  }
)

contextBridge.exposeInMainWorld('riccon', bridge)

export type { RicconBridge }
