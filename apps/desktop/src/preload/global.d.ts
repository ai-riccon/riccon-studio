import type { RicconBridge } from './bridge'

declare global {
  interface Window {
    /**
     * preload contextBridge 暴露的类型化 API（NFR-002：renderer 唯一通信入口）。
     * 002 chat/workspaces、003 models/chat.switchModel/switchAgent、004 files 表面随
     * RicconBridge 接口自动扩展，无独立通道清单。
     */
    riccon: RicconBridge
  }
}

export {}
