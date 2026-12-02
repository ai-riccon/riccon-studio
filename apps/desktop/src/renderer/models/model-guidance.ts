import type { RError } from '@riccon/shared'
import { zhCN } from '../i18n/zh-CN'

/**
 * 003 T042：无可用模型/凭证失效的可操作引导文案。
 * 仅对 MODEL_NOT_AVAILABLE 返回引导（main 已映射 action=openSettings）；其余错误走常规提示。
 */
export function modelUnavailableGuidance(error: RError | null | undefined): string | null {
  return error?.code === 'MODEL_NOT_AVAILABLE' ? zhCN.models.guidance : null
}
