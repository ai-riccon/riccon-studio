import { Drawer, Modal, Tabs } from 'antd'
import { useCallback, useEffect, useState, type JSX } from 'react'
import { isRError, type RError, type SavedPermissionView, type SettingsTab } from '@riccon/shared'
import SavedPermissionsPanel from '../permissions/SavedPermissionsPanel'
import ModelsSection from '../models/ModelsSection'
import AboutSection from './AboutSection'
import EngineSection from './EngineSection'
import PrivacySection from './PrivacySection'
import UpdateSection from './UpdateSection'

/**
 * 设置面板（001 容器 + 002 权限规则页签）：
 * - 权限规则按当前工作空间查询（main 解析 projectID → engine permission.saved.list）
 * - 撤销二次确认；撤销后重新加载（撤销生效，再次触发重新询问）
 * - 内部扩展「权限规则」页签（IPC SettingsTab 契约不变；外部 activeTab 仅既有页签）
 */

type PanelTab = SettingsTab | 'permissions'

interface SettingsDrawerProps {
  open: boolean
  onClose: () => void
  activeTab: SettingsTab
  onTabChange: (tab: SettingsTab) => void
  /** 当前活动工作空间（权限规则作用域）；null 时页面提示无可选空间 */
  workspacePath?: string | null
}

export default function SettingsDrawer({
  open,
  onClose,
  activeTab,
  onTabChange,
  workspacePath = null
}: SettingsDrawerProps): JSX.Element {
  const [panelTab, setPanelTab] = useState<PanelTab>(activeTab)
  const [savedRules, setSavedRules] = useState<SavedPermissionView[]>([])
  const [savedLoading, setSavedLoading] = useState(false)
  const [savedError, setSavedError] = useState<RError | null>(null)

  const loadSaved = useCallback(async (): Promise<void> => {
    if (workspacePath === null) {
      setSavedRules([])
      return
    }
    setSavedLoading(true)
    setSavedError(null)
    try {
      const result = await window.riccon.chat.listSavedPermissions({ directory: workspacePath })
      if (isRError(result)) {
        setSavedError(result)
        setSavedRules([])
      } else {
        setSavedRules(result)
      }
    } catch (caught) {
      setSavedError(
        isRError(caught)
          ? caught
          : {
              code: 'INTERNAL',
              message: caught instanceof Error ? caught.message : '加载权限规则失败'
            }
      )
    } finally {
      setSavedLoading(false)
    }
  }, [workspacePath])

  useEffect(() => {
    setPanelTab(activeTab)
  }, [activeTab])

  useEffect(() => {
    if (open && panelTab === 'permissions') {
      void loadSaved()
    }
  }, [open, panelTab, loadSaved])

  const removeRule = (rule: SavedPermissionView): void => {
    Modal.confirm({
      title: '撤销权限规则？',
      content: `撤销后再次触发 ${rule.action}（${rule.resource}）将重新询问。`,
      okText: '撤销',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        try {
          const result = await window.riccon.chat.removeSavedPermission({ id: rule.id })
          if (isRError(result)) {
            setSavedError(result)
            return
          }
          await loadSaved()
        } catch (caught) {
          setSavedError(
            isRError(caught)
              ? caught
              : { code: 'INTERNAL', message: '撤销权限规则失败' }
          )
        }
      }
    })
  }

  return (
    <Drawer title="设置" width={640} open={open} onClose={onClose} className="ric-settings" rootClassName="ric-settings-root">
      <Tabs
        activeKey={panelTab}
        onChange={(key) => {
          const next = key as PanelTab
          setPanelTab(next)
          if (next !== 'permissions') {
            onTabChange(next)
          }
        }}
        items={[
          { key: 'engine', label: '引擎', children: <EngineSection /> },
          { key: 'update', label: '更新', children: <UpdateSection /> },
          // 003：模型页签（排序：引擎/更新/模型/隐私/权限规则/关于）
          { key: 'models', label: '模型', children: <ModelsSection /> },
          { key: 'privacy', label: '隐私', children: <PrivacySection /> },
          {
            key: 'permissions',
            label: '权限规则',
            children: (
              <SavedPermissionsPanel
                rules={savedRules}
                loading={savedLoading}
                error={savedError}
                disabled={workspacePath === null}
                onRefresh={() => {
                  void loadSaved()
                }}
                onRemove={removeRule}
              />
            )
          },
          { key: 'about', label: '关于', children: <AboutSection /> }
        ]}
      />
    </Drawer>
  )
}
