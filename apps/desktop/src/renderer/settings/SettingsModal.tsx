import {
  ControlOutlined,
  InfoCircleOutlined,
  KeyOutlined,
  SafetyCertificateOutlined,
  SyncOutlined,
  ThunderboltOutlined
} from '@ant-design/icons'
import { Modal } from 'antd'
import { useCallback, useEffect, useRef, useState, type JSX, type ReactNode } from 'react'
import {
  isRError,
  type RError,
  type SavedPermissionView,
  type SettingsTab
} from '@riccon/shared'
import SavedPermissionsPanel from '../permissions/SavedPermissionsPanel'
import ModelsSection from '../models/ModelsSection'
import { zhCN } from '../i18n/zh-CN'
import AboutSection from './AboutSection'
import EngineSection from './EngineSection'
import PrivacySection from './PrivacySection'
import UpdateSection from './UpdateSection'
import { planSettingsFocusOnClose, planSettingsFocusOnOpen } from './focus'

/**
 * 005 T031 统一设置模态（FR-038；research R5；data-model §4.3）：
 * - 居中模态约 1024×640（max-width/max-height calc(… - 96px)）；左导航 216px 六项
 *   （引擎/更新/模型/隐私/权限规则/关于，含线性装饰图标）+ 右侧单列内容（内部滚动）
 * - 导航底部显示应用版本「Riccon Studio v<version>」（app:getInfo；读取失败隐藏）
 * - Esc/关闭由 AntD Modal 处理并释放焦点；`SettingsTab`/`app:navigateSettings` 契约不变
 * - 权限规则按当前工作空间查询/撤销（逻辑自 SettingsDrawer 迁移）；IPC 不变
 *
 * 005 T044（converge R1 发现 1）：打开后把焦点移入对话框（导航首项或容器），
 * 否则焦点停留触发按钮时 rc-dialog 收不到 Esc；关闭后焦点回打开前元素。
 */

type PanelTab = SettingsTab | 'permissions'

export interface SettingsModalProps {
  open: boolean
  onClose: () => void
  activeTab: SettingsTab
  onTabChange: (tab: SettingsTab) => void
  /** 当前活动工作空间（权限规则作用域）；null 时页面提示无可选空间 */
  workspacePath?: string | null
}

const NAV_ITEMS: Array<{ key: PanelTab; label: string; icon: ReactNode }> = [
  { key: 'engine', label: zhCN.settings.tabs.engine, icon: <ControlOutlined /> },
  { key: 'update', label: zhCN.settings.tabs.update, icon: <SyncOutlined /> },
  { key: 'models', label: zhCN.settings.tabs.models, icon: <ThunderboltOutlined /> },
  { key: 'privacy', label: zhCN.settings.tabs.privacy, icon: <SafetyCertificateOutlined /> },
  { key: 'permissions', label: zhCN.settings.tabs.permissions, icon: <KeyOutlined /> },
  { key: 'about', label: zhCN.settings.tabs.about, icon: <InfoCircleOutlined /> }
]

/** 005 T059：导航底部版本文案（读取失败/空值 → null，隐藏 footer 且不影响导航）。 */
export function settingsVersionLabel(appVersion: string | null): string | null {
  if (appVersion === null || appVersion.trim().length === 0) {
    return null
  }
  return `Riccon Studio v${appVersion}`
}

export default function SettingsModal({
  open,
  onClose,
  activeTab,
  onTabChange,
  workspacePath = null
}: SettingsModalProps): JSX.Element {
  const [panelTab, setPanelTab] = useState<PanelTab>(activeTab)
  const [savedRules, setSavedRules] = useState<SavedPermissionView[]>([])
  const [savedLoading, setSavedLoading] = useState(false)
  const [savedError, setSavedError] = useState<RError | null>(null)
  const [appVersion, setAppVersion] = useState<string | null>(null)
  const dialogRef = useRef<HTMLDivElement | null>(null)
  const restoreFocusRef = useRef<HTMLElement | null>(null)

  // 005 T044：打开 → 焦点进入对话框（导航首项/容器），保证 rc-dialog 能收到 Esc；
  // 关闭 → 焦点回到打开前的元素（齿轮/先前焦点）。等待一帧让 Modal 完成挂载。
  useEffect(() => {
    if (!open || typeof document === 'undefined') {
      return
    }
    const active = document.activeElement
    restoreFocusRef.current = active instanceof HTMLElement ? active : null
    const timer = setTimeout(() => {
      const target = planSettingsFocusOnOpen(dialogRef.current, document.activeElement)
      target?.focus?.({ preventScroll: true })
    }, 0)
    return () => {
      clearTimeout(timer)
      const restore = planSettingsFocusOnClose(restoreFocusRef.current)
      restoreFocusRef.current = null
      restore?.focus?.({ preventScroll: true })
    }
  }, [open])

  // 005 T059：导航底部版本号（复用 app:getInfo；失败/无值保持隐藏，不影响设置功能）
  useEffect(() => {
    if (typeof window === 'undefined') {
      return
    }
    let cancelled = false
    void (async () => {
      try {
        const result = await window.riccon.app.getInfo()
        if (!cancelled && !isRError(result)) {
          setAppVersion(result.appVersion)
        }
      } catch {
        // 版本读取失败：footer 保持隐藏
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const versionLabel = settingsVersionLabel(appVersion)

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

  const selectTab = (key: PanelTab): void => {
    setPanelTab(key)
    if (key !== 'permissions') {
      onTabChange(key)
    }
  }

  const sections: Record<PanelTab, ReactNode> = {
    engine: <EngineSection />,
    update: <UpdateSection />,
    models: <ModelsSection />,
    privacy: <PrivacySection />,
    permissions: (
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
    ),
    about: <AboutSection />
  }

  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      centered
      width={1024}
      title={<span className="ric-visually-hidden">{zhCN.settings.title}</span>}
      className="ric-settings-shell"
      rootClassName="ric-settings-root"
      styles={{ body: { padding: 0 } }}
    >
      <div
        className="ric-settings-modal"
        data-testid="settings-modal"
        ref={dialogRef}
        tabIndex={-1}
      >
        <nav className="ric-settings__nav" data-testid="settings-nav" aria-label={zhCN.settings.navAria}>
          <div className="ric-settings__nav-title">{zhCN.settings.title}</div>
          {NAV_ITEMS.map((item) => (
            <button
              key={item.key}
              type="button"
              data-settings-nav-item="true"
              className={`ric-settings__nav-item${panelTab === item.key ? ' is-active' : ''}`}
              aria-current={panelTab === item.key ? 'page' : undefined}
              onClick={() => selectTab(item.key)}
            >
              {/* 005 T059：线性图标为装饰（可访问名来自按钮文本） */}
              <span className="ric-settings__nav-icon" aria-hidden="true">
                {item.icon}
              </span>
              {item.label}
            </button>
          ))}
          {versionLabel !== null ? (
            <div className="ric-settings__nav-foot" data-testid="settings-version">
              {versionLabel}
            </div>
          ) : null}
        </nav>
        <div className="ric-settings__content">{sections[panelTab]}</div>
      </div>
    </Modal>
  )
}
