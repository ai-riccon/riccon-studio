import { useEffect, useState, type JSX } from 'react'
import type { SettingsTab } from '@riccon/shared'
import AppShell from './app-shell/AppShell'
import { useEngine } from './app-shell/useEngine'
import SettingsDrawer from './settings/SettingsDrawer'

/**
 * 002 应用入口（T015）：引擎状态（001 能力）+ 设置抽屉（001 能力）+ 三栏工作台骨架。
 * 会话/权限/Composer 等能力在后续批次接入（本批仅骨架与占位）。
 */
export default function App(): JSX.Element {
  const { state, loading, error, restarting, restart } = useEngine()
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('engine')

  useEffect(() => {
    const off = window.riccon.onNavigateSettings((payload) => {
      setSettingsTab(payload.tab)
      setSettingsOpen(true)
    })
    return off
  }, [])

  return (
    <>
      <AppShell
        engineState={state}
        engineLoading={loading}
        engineError={error}
        restarting={restarting}
        onRestart={() => {
          void restart()
        }}
        onOpenSettings={() => setSettingsOpen(true)}
      />
      <SettingsDrawer
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        activeTab={settingsTab}
        onTabChange={setSettingsTab}
      />
    </>
  )
}
