/**
 * @riccon/shared —— 001 特性共享契约（类型与纯函数，零运行时依赖）。
 */
export const APP_NAME = 'riccon-studio' as const

export * from './engine'
export * from './chat'
export * from './chat-events'
export * from './files'
export * from './ipc-contract'
