import { Drawer, Tabs } from 'antd'
import type { JSX } from 'react'
import AboutSection from './AboutSection'
import EngineSection from './EngineSection'
import PrivacySection from './PrivacySection'
import UpdateSection from './UpdateSection'

interface SettingsDrawerProps {
  open: boolean
  onClose: () => void
}

/** 设置面板入口：引擎 / 更新 / 隐私三个区块。 */
export default function SettingsDrawer({ open, onClose }: SettingsDrawerProps): JSX.Element {
  return (
    <Drawer title="设置" width={640} open={open} onClose={onClose}>
      <Tabs
        defaultActiveKey="engine"
        items={[
          { key: 'engine', label: '引擎', children: <EngineSection /> },
          { key: 'update', label: '更新', children: <UpdateSection /> },
          { key: 'privacy', label: '隐私', children: <PrivacySection /> },
          { key: 'about', label: '关于', children: <AboutSection /> }
        ]}
      />
    </Drawer>
  )
}
