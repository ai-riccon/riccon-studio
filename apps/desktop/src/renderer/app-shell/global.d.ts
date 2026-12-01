import type { RicconBridge } from '../../preload/bridge'

declare global {
  interface Window {
    /** preload contextBridge 暴露的类型化 API（唯一通信入口，NFR-002）。 */
    riccon: RicconBridge
  }
}

export {}
