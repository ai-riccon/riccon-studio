import type { RicconBridge } from './bridge'

declare global {
  interface Window {
    /** preload contextBridge 暴露的类型化 API（NFR-002：renderer 唯一通信入口）。 */
    riccon: RicconBridge
  }
}

export {}
