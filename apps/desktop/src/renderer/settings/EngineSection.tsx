import {
  Alert,
  Button,
  Descriptions,
  Divider,
  Input,
  Progress,
  Radio,
  Select,
  Space,
  Tag,
  Typography
} from 'antd'
import { useCallback, useEffect, useState, type JSX } from 'react'
import {
  isRError,
  type AppInfo,
  type AppSettingsView,
  type EngineCompatResult,
  type EngineMode,
  type EngineRuntimeState,
  type ExternalAuthType,
  type ExternalServerInput,
  type RError,
  type UpdateCheckResult,
  type UpdateProgress
} from '@riccon/shared'

/**
 * 设置页 · 引擎区块（T023）：
 * - 引擎模式切换（builtin ⇄ external；先测后停由 main 保证）
 * - 外部 server 表单（Basic/Bearer/Header；secret 仅提交不回显）
 * - 版本信息/兼容状态、检查更新/安装/回滚、update:progress 展示
 */

interface Feedback {
  type: 'success' | 'error' | 'info'
  text: string
}

const PHASE_TEXT: Record<UpdateProgress['phase'], string> = {
  checking: '检查中',
  downloading: '下载中',
  verifying: '校验中',
  installing: '安装中',
  done: '完成',
  failed: '失败'
}

function errorText(error: RError): string {
  return error.detail !== undefined ? `${error.message}（${error.detail}）` : error.message
}

function statusTag(state: EngineRuntimeState | null): JSX.Element {
  if (state === null) {
    return <Tag>未知</Tag>
  }
  switch (state.status) {
    case 'ready':
      return <Tag color="green">就绪</Tag>
    case 'starting':
      return <Tag color="blue">启动中</Tag>
    case 'failed':
      return <Tag color="red">失败</Tag>
    default:
      return <Tag>未运行</Tag>
  }
}

export default function EngineSection(): JSX.Element {
  const [settings, setSettings] = useState<AppSettingsView | null>(null)
  const [engineState, setEngineState] = useState<EngineRuntimeState | null>(null)
  const [info, setInfo] = useState<AppInfo | null>(null)
  const [compat, setCompat] = useState<EngineCompatResult | null>(null)
  const [check, setCheck] = useState<UpdateCheckResult | null>(null)
  const [progress, setProgress] = useState<UpdateProgress | null>(null)
  const [feedback, setFeedback] = useState<Feedback | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const [mode, setMode] = useState<EngineMode>('bundled')
  const [url, setUrl] = useState('')
  const [authType, setAuthType] = useState<ExternalAuthType>('basic')
  const [username, setUsername] = useState('opencode')
  const [headerName, setHeaderName] = useState('')
  const [secret, setSecret] = useState('')

  const syncForm = useCallback((view: AppSettingsView) => {
    setMode(view.engine.mode)
    setUrl(view.externalServer.url ?? '')
    setAuthType(view.externalServer.authType)
    setUsername(view.externalServer.username ?? 'opencode')
    setHeaderName(view.externalServer.headerName ?? '')
    setSecret('')
  }, [])

  const refresh = useCallback(async () => {
    const [settingsResult, stateResult, infoResult, compatResult] = await Promise.all([
      window.riccon.settings.get(),
      window.riccon.engine.getState(),
      window.riccon.app.getInfo(),
      window.riccon.engine.checkCompat({})
    ])
    if (!isRError(settingsResult)) {
      setSettings(settingsResult)
      syncForm(settingsResult)
    }
    if (!isRError(stateResult)) {
      setEngineState(stateResult)
    }
    if (!isRError(infoResult)) {
      setInfo(infoResult)
    }
    if (!isRError(compatResult)) {
      setCompat(compatResult)
    }
  }, [syncForm])

  useEffect(() => {
    let active = true
    void refresh()
    const offState = window.riccon.onEngineStateChanged((state) => {
      if (active) {
        setEngineState(state)
      }
    })
    const offProgress = window.riccon.onUpdateProgress((item) => {
      if (active) {
        setProgress(item)
      }
    })
    return () => {
      active = false
      offState()
      offProgress()
    }
  }, [refresh])

  const run = async (key: string, task: () => Promise<void>): Promise<void> => {
    setBusy(key)
    setFeedback(null)
    try {
      await task()
    } finally {
      setBusy(null)
    }
  }

  const buildExternalInput = (): ExternalServerInput => ({
    url,
    authType,
    ...(authType === 'basic' ? { username } : {}),
    ...(authType === 'header' ? { headerName } : {}),
    secret
  })

  const handleTestConnection = (): void => {
    void run('test', async () => {
      const result = await window.riccon.engine.testConnection(buildExternalInput())
      if (isRError(result)) {
        setFeedback({ type: 'error', text: errorText(result) })
      } else if (result.ok) {
        setFeedback({
          type: 'success',
          text: result.version !== undefined ? `连接成功（引擎 ${result.version}）` : '连接成功'
        })
      } else {
        setFeedback({ type: 'error', text: errorText(result.error ?? { code: 'INTERNAL', message: '连接失败' }) })
      }
    })
  }

  const handleSetMode = (nextMode: EngineMode): void => {
    void run('mode', async () => {
      const result =
        nextMode === 'external'
          ? await window.riccon.engine.setMode({ mode: 'external', external: buildExternalInput() })
          : await window.riccon.engine.setMode({ mode: 'bundled' })
      if (isRError(result)) {
        setFeedback({ type: 'error', text: errorText(result) })
        return
      }
      if (!result.ok) {
        setFeedback({
          type: 'error',
          text: errorText(result.error ?? { code: 'INTERNAL', message: '切换失败' })
        })
        return
      }
      setEngineState(result.state)
      setFeedback({
        type: 'success',
        text: nextMode === 'external' ? '已切换到外部 server 模式' : '已切回内置引擎模式'
      })
      await refresh()
    })
  }

  const handleCheckUpdate = (): void => {
    void run('check', async () => {
      const result = await window.riccon.update.check({ target: 'engine' })
      if (isRError(result)) {
        setFeedback({ type: 'error', text: errorText(result) })
        setCheck(null)
        return
      }
      setCheck(result)
      if (result.notes !== undefined) {
        setFeedback({ type: 'info', text: result.notes })
      }
    })
  }

  const handleInstall = (): void => {
    if (check?.latestVersion == null) {
      return
    }
    void run('install', async () => {
      setProgress(null)
      const result = await window.riccon.update.install({
        target: 'engine',
        version: check.latestVersion as string
      })
      if (isRError(result)) {
        setFeedback({ type: 'error', text: errorText(result) })
        return
      }
      if (!result.accepted) {
        setFeedback({ type: 'error', text: '安装未被接受（详见进度/错误信息）' })
        return
      }
      setFeedback({ type: 'info', text: '已开始下载安装，进度见下方' })
    })
  }

  const handleRollback = (): void => {
    void run('rollback', async () => {
      const result = await window.riccon.update.rollback()
      if (isRError(result)) {
        setFeedback({ type: 'error', text: errorText(result) })
        return
      }
      setEngineState(result.state)
      setFeedback({ type: 'success', text: result.ok ? '已回滚到上一版本' : '回滚未执行' })
      await refresh()
    })
  }

  useEffect(() => {
    if (progress?.phase === 'done') {
      void refresh()
    }
    if (progress?.phase === 'failed' && progress.error !== undefined) {
      setFeedback({ type: 'error', text: errorText(progress.error) })
    }
  }, [progress, refresh])

  const externalMode = settings?.engine.mode === 'external'

  return (
    <Space direction="vertical" size={16} className="settings-section">
      <Descriptions
        size="small"
        column={2}
        title="引擎"
        items={[
          {
            key: 'status',
            label: '运行状态',
            children: (
              <Space size={4}>
                {statusTag(engineState)}
                <Tag>{settings?.engine.mode === 'external' ? '外部 server' : '内置引擎'}</Tag>
              </Space>
            )
          },
          {
            key: 'version',
            label: '运行版本',
            children: engineState?.version ?? '—'
          },
          {
            key: 'active',
            label: '已安装版本',
            children: settings?.engine.activeVersion ?? '内置（随客户端）'
          },
          {
            key: 'previous',
            label: '回滚目标',
            children: settings?.engine.previousVersion ?? '—'
          },
          {
            key: 'compat',
            label: 'SDK 兼容',
            children:
              compat === null ? (
                '—'
              ) : compat.compatible ? (
                <Tag color="green">兼容</Tag>
              ) : (
                <Tag color="red">不兼容</Tag>
              )
          },
          {
            key: 'url',
            label: '地址',
            children: engineState?.url ?? '—'
          },
          {
            key: 'app',
            label: '客户端版本',
            children: info !== null ? info.appVersion : '—'
          }
        ]}
      />

      <Divider orientation="left" plain>
        引擎更新
      </Divider>
      <Space wrap>
        <Button onClick={handleCheckUpdate} loading={busy === 'check'} disabled={externalMode}>
          检查更新
        </Button>
        <Button
          type="primary"
          disabled={externalMode || check?.available !== true}
          onClick={handleInstall}
          loading={busy === 'install'}
        >
          安装更新
        </Button>
        <Button
          danger
          disabled={externalMode || settings?.engine.previousVersion == null}
          onClick={handleRollback}
          loading={busy === 'rollback'}
        >
          回滚到上一版本
        </Button>
      </Space>
      {externalMode ? (
        <Alert
          type="info"
          showIcon
          message="外部 server 模式下已禁用引擎更新与回滚；切回内置引擎后可恢复。"
        />
      ) : null}
      {check !== null ? (
        <Space direction="vertical" size={2}>
          <Space size={8} wrap>
            <span>
              最新版本：<Typography.Text strong>{check.latestVersion ?? '—'}</Typography.Text>
            </span>
            {check.latestVersion !== null ? (
              check.compatible === false ? (
                <Tag color="red">不可安装</Tag>
              ) : check.available ? (
                <Tag color="green">可安装</Tag>
              ) : (
                <Tag>已是最新</Tag>
              )
            ) : null}
            {check.min !== undefined || check.max !== undefined ? (
              <Typography.Text type="secondary">
                兼容窗口 {check.min ?? '*' } ～ {check.max ?? '*'}
              </Typography.Text>
            ) : null}
          </Space>
          {check.notes !== undefined ? (
            <Typography.Text type="secondary">{check.notes}</Typography.Text>
          ) : null}
        </Space>
      ) : null}
      {progress !== null ? (
        <Space direction="vertical" size={2} className="settings-progress">
          <Typography.Text>
            更新进度：{PHASE_TEXT[progress.phase]}
            {progress.percent !== undefined ? `（${Math.round(progress.percent)}%）` : ''}
          </Typography.Text>
          <Progress
            percent={progress.phase === 'done' ? 100 : (progress.percent ?? 0)}
            status={progress.phase === 'failed' ? 'exception' : progress.phase === 'done' ? 'success' : 'active'}
            showInfo={progress.phase === 'done' || progress.phase === 'failed'}
          />
        </Space>
      ) : null}

      <Divider orientation="left" plain>
        引擎模式
      </Divider>
      <Radio.Group
        value={mode}
        onChange={(event) => {
          const next = event.target.value as EngineMode
          setMode(next)
          if (next === 'bundled' && settings?.engine.mode === 'external') {
            handleSetMode('bundled')
          }
        }}
      >
        <Radio.Button value="bundled" disabled={busy === 'mode'}>
          内置引擎
        </Radio.Button>
        <Radio.Button value="external" disabled={busy === 'mode'}>
          外部 server
        </Radio.Button>
      </Radio.Group>

      {mode === 'external' ? (
        <Space direction="vertical" size={8} className="settings-form">
          <Input
            placeholder="外部 server URL（如 http://127.0.0.1:4096）"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            aria-label="外部 server URL"
          />
          <Space wrap>
            <Select
              value={authType}
              onChange={(value: ExternalAuthType) => setAuthType(value)}
              style={{ width: 160 }}
              options={[
                { value: 'basic', label: 'Basic' },
                { value: 'bearer', label: 'Bearer' },
                { value: 'header', label: '自定义 Header' }
              ]}
              aria-label="凭证类型"
            />
            {authType === 'basic' ? (
              <Input
                placeholder="用户名"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                style={{ width: 180 }}
                aria-label="用户名"
              />
            ) : null}
            {authType === 'header' ? (
              <Input
                placeholder="Header 名称（如 X-Api-Key）"
                value={headerName}
                onChange={(event) => setHeaderName(event.target.value)}
                style={{ width: 220 }}
                aria-label="Header 名称"
              />
            ) : null}
          </Space>
          <Input.Password
            placeholder={
              settings?.externalServer.hasSecret === true ? '已保存凭证（重新输入以更新）' : '凭证 / 口令'
            }
            value={secret}
            onChange={(event) => setSecret(event.target.value)}
            aria-label="凭证"
          />
          <Space>
            <Button onClick={handleTestConnection} loading={busy === 'test'} disabled={secret.length === 0}>
              测试连接
            </Button>
            <Button
              type="primary"
              onClick={() => handleSetMode('external')}
              loading={busy === 'mode'}
              disabled={secret.length === 0 || url.length === 0}
            >
              保存并切换
            </Button>
            {settings?.engine.mode === 'external' ? (
              <Button onClick={() => handleSetMode('bundled')} loading={busy === 'mode'}>
                切回内置引擎
              </Button>
            ) : null}
          </Space>
        </Space>
      ) : null}

      {feedback !== null ? (
        <Alert
          type={feedback.type === 'info' ? 'info' : feedback.type}
          message={feedback.text}
          showIcon
          closable
          onClose={() => setFeedback(null)}
        />
      ) : null}
    </Space>
  )
}
