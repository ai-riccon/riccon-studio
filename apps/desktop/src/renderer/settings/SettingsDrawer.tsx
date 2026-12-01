import { Drawer } from 'antd'
import type { JSX } from 'react'
import EngineSection from './EngineSection'

interface SettingsDrawerProps {
  open: boolean
  onClose: () => void
}

/** 设置面板入口（T023）：Drawer 承载；US3 将追加 更新/隐私 区块。 */
export default function SettingsDrawer({ open, onClose }: SettingsDrawerProps): JSX.Element {
  return (
    <Drawer title="设置" width={620} open={open} onClose={onClose}>
      <EngineSection />
    </Drawer>
  )
}
