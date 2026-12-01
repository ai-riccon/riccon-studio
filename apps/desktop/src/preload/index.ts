import { contextBridge } from 'electron'

/**
 * B1 骨架：占位桥。T008 将替换为类型化的 window.riccon（contextBridge 白名单通道）。
 * 保持 contextIsolation + sandbox 下可用的最小信息面。
 */
const bridge = {
  product: 'riccon-studio',
  platform: process.platform
} as const

contextBridge.exposeInMainWorld('riccon', bridge)

export type RicconBridge = typeof bridge
