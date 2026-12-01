import { Alert, Badge, Button, Empty, Space, Spin, Tag, Tooltip, Typography } from 'antd'
import { useEffect, useState, type JSX } from 'react'
import type { EngineRuntimeState, RError, SettingsTab } from '@riccon/shared'
import SettingsDrawer from '../settings/SettingsDrawer'
import { useEngine } from './useEngine'

/**
 * 应用壳（T015）：布局 + 引擎三态指示（loading/就绪/失败）+ 失败卡（RError.action）
 * + 空态工作空间入口（空态能力属 002，入口占位并如实标注）。
 */

type BadgeStatus = 'success' | 'processing' | 'error' | 'default'

function describeBadge(state: EngineRuntimeState | null, loading: boolean): {
  status: BadgeStatus
  text: string
} {
  if (loading) {
    return { status: 'processing', text: '正在获取引擎状态' }
  }
  if (state === null) {
    return { status: 'default', text: '引擎状态未知' }
  }
  switch (state.status) {
    case 'ready':
      return {
        status: 'success',
        text: state.version !== undefined ? `引擎就绪（v${state.version}）` : '引擎就绪'
      }
    case 'starting':
      return { status: 'processing', text: '引擎启动中…' }
    case 'failed':
      return { status: 'error', text: '引擎启动失败' }
    default:
      return { status: 'default', text: '引擎未运行' }
  }
}

function actionLabel(action: RError['action']): { label: string; supported: boolean } {
  switch (action) {
    case 'openSettings':
      return { label: '打开设置', supported: false }
    case 'openLogs':
      return { label: '打开日志目录', supported: false }
    case 'rollback':
      return { label: '回滚引擎', supported: false }
    default:
      return { label: '重试', supported: true }
  }
}

interface FailureCardProps {
  error: RError | null
  restarting: boolean
  onRetry: () => void
}

function EngineFailureCard({ error, restarting, onRetry }: FailureCardProps): JSX.Element {
  const action = actionLabel(error?.action)
  return (
    <Alert
      className="app-shell__card"
      type="error"
      showIcon
      message={error?.message ?? '引擎启动失败'}
      description={
        <Space direction="vertical" size={4}>
          {error?.detail !== undefined ? <span>{error.detail}</span> : null}
          <span>请确认安装完整性或调整引擎设置后重试；若问题持续，可查看诊断日志。</span>
        </Space>
      }
      action={
        <Tooltip title={action.supported ? '' : '该操作将在后续版本提供'}>
          <Button
            danger
            type="primary"
            loading={restarting}
            disabled={!action.supported}
            onClick={onRetry}
          >
            {action.label}
          </Button>
        </Tooltip>
      }
    />
  )
}

function WorkspaceEmpty(): JSX.Element {
  return (
    <div className="app-shell__home">
      <Empty
        image={Empty.PRESENTED_IMAGE_SIMPLE}
        description={<span className="app-shell__empty-title">尚无工作空间</span>}
      >
        <Tooltip title="工作空间与会话能力将在后续版本开放">
          <Button type="primary" disabled>
            打开工作空间
          </Button>
        </Tooltip>
      </Empty>
      <Typography.Paragraph type="secondary" className="app-shell__hint">
        引擎已就绪，可以开始使用本地能力。
      </Typography.Paragraph>
    </div>
  )
}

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

  const badge = describeBadge(state, loading)
  const showFailure = !loading && (state?.status === 'failed' || (state === null && error !== null))

  return (
    <main className="app-shell">
      <header className="app-shell__header">
        <div className="app-shell__brand">
          <span className="app-shell__title">Riccon Studio</span>
          <span className="app-shell__subtitle">企业 Agent 客户端</span>
        </div>
        <div className="app-shell__actions">
          <Badge status={badge.status} text={badge.text} />
          <Button size="small" onClick={() => setSettingsOpen(true)}>
            设置
          </Button>
        </div>
      </header>

      <section className="app-shell__body">
        {loading ? (
          <div className="app-shell__center">
            <Spin tip="正在获取引擎状态…">
              <div className="app-shell__spin-anchor" />
            </Spin>
          </div>
        ) : showFailure ? (
          <div className="app-shell__center">
            <EngineFailureCard
              error={error ?? state?.error ?? null}
              restarting={restarting}
              onRetry={() => {
                void restart()
              }}
            />
          </div>
        ) : state?.status === 'starting' ? (
          <div className="app-shell__center">
            <Spin tip="引擎启动中，首次启动通常需要数秒…">
              <div className="app-shell__spin-anchor" />
            </Spin>
          </div>
        ) : state?.status === 'ready' ? (
          <WorkspaceEmpty />
        ) : (
          <div className="app-shell__center">
            <Space direction="vertical" align="center" size={12}>
              <Typography.Text type="secondary">引擎当前未运行。</Typography.Text>
              <Button type="primary" loading={restarting} onClick={() => void restart()}>
                启动引擎
              </Button>
            </Space>
          </div>
        )}
      </section>

      <footer className="app-shell__footer">
        <Space size={8} wrap>
          {state?.status === 'ready' && state.url !== undefined ? (
            <Tag color="green">引擎 {state.url}</Tag>
          ) : null}
          {state?.restarts !== undefined && state.restarts > 0 ? (
            <Tag>重启计数 {state.restarts}</Tag>
          ) : null}
        </Space>
      </footer>

      <SettingsDrawer
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        activeTab={settingsTab}
        onTabChange={setSettingsTab}
      />
    </main>
  )
}
