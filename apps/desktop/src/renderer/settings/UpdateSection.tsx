import { Alert, Button, Input, Progress, Select, Space, Switch, Tag, Typography } from 'antd'
import { useCallback, useEffect, useState, type JSX } from 'react'
import {
  isRError,
  type RError,
  type UpdateCheckResult,
  type UpdateChannel,
  type UpdateProgress
} from '@riccon/shared'

/**
 * 设置页 · 客户端更新区块（T029）：
 * - update.channel / update.sourceUrl / update.autoCheck 配置
 * - 检查更新 / 下载更新（dev/未打包显示降级提示；disabled 显示「更新已禁用」）
 * - 进度经 update:progress（target=app）
 */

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

interface Feedback {
  type: 'success' | 'error' | 'info'
  text: string
}

export default function UpdateSection(): JSX.Element {
  const [channel, setChannel] = useState<UpdateChannel>('official')
  const [sourceUrl, setSourceUrl] = useState('')
  const [autoCheck, setAutoCheck] = useState(true)
  const [check, setCheck] = useState<UpdateCheckResult | null>(null)
  const [progress, setProgress] = useState<UpdateProgress | null>(null)
  const [feedback, setFeedback] = useState<Feedback | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [downloaded, setDownloaded] = useState(false)

  const loadSettings = useCallback(async () => {
    const result = await window.riccon.settings.get()
    if (isRError(result)) {
      setFeedback({ type: 'error', text: errorText(result) })
      return
    }
    setChannel(result.update.channel)
    setSourceUrl(result.update.sourceUrl ?? '')
    setAutoCheck(result.update.autoCheck)
  }, [])

  useEffect(() => {
    let active = true
    void loadSettings()
    const off = window.riccon.onUpdateProgress((item) => {
      if (active && item.target === 'app') {
        setProgress(item)
      }
    })
    return () => {
      active = false
      off()
    }
  }, [loadSettings])

  useEffect(() => {
    if (progress?.phase === 'done') {
      setDownloaded(true)
      setFeedback({ type: 'info', text: '客户端更新已下载完成，可点击「立即重启并安装」完成安装' })
      void loadSettings()
    }
    if (progress?.phase === 'failed' && progress.error !== undefined) {
      setFeedback({ type: 'error', text: errorText(progress.error) })
    }
  }, [progress, loadSettings])

  const run = async (key: string, task: () => Promise<void>): Promise<void> => {
    setBusy(key)
    setFeedback(null)
    try {
      await task()
    } finally {
      setBusy(null)
    }
  }

  const handleSave = (): void => {
    void run('save', async () => {
      const result = await window.riccon.settings.update({
        update: {
          channel,
          sourceUrl: channel === 'mirror' ? (sourceUrl.trim().length > 0 ? sourceUrl.trim() : null) : null,
          autoCheck
        }
      })
      if (isRError(result)) {
        setFeedback({ type: 'error', text: errorText(result) })
        return
      }
      setFeedback({ type: 'success', text: '更新设置已保存' })
    })
  }

  const handleCheck = (): void => {
    void run('check', async () => {
      const result = await window.riccon.update.check({ target: 'app' })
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
    void run('install', async () => {
      setProgress(null)
      setDownloaded(false)
      const result = await window.riccon.update.install({
        target: 'app',
        version: check?.latestVersion ?? ''
      })
      if (isRError(result)) {
        setFeedback({ type: 'error', text: errorText(result) })
        return
      }
      if (!result.accepted) {
        setFeedback({ type: 'error', text: '下载未被接受（详见进度/错误信息）' })
        return
      }
      setFeedback({ type: 'info', text: '已开始下载客户端更新' })
    })
  }

  // T039：用户确认安装已下载的更新（quitAndInstall，应用将重启）
  const handleApply = (): void => {
    void run('apply', async () => {
      const result = await window.riccon.update.apply()
      if (isRError(result)) {
        setFeedback({ type: 'error', text: errorText(result) })
        return
      }
      setFeedback({ type: 'success', text: '正在重启并安装更新…' })
    })
  }

  return (
    <Space direction="vertical" size={16} className="settings-section">
      <Typography.Title level={5} style={{ margin: 0 }}>
        客户端更新
      </Typography.Title>
      <Space direction="vertical" size={8} className="settings-form">
        <Space size={8} wrap>
          <span>更新通道</span>
          <Select
            value={channel}
            onChange={(value: UpdateChannel) => setChannel(value)}
            style={{ width: 180 }}
            aria-label="更新通道"
            options={[
              { value: 'official', label: '官方' },
              { value: 'mirror', label: '企业镜像' },
              { value: 'disabled', label: '已禁用' }
            ]}
          />
        </Space>
        {channel === 'mirror' ? (
          <Input
            placeholder="镜像源基础 URL（https://…，localhost 例外仅用于测试）"
            value={sourceUrl}
            onChange={(event) => setSourceUrl(event.target.value)}
            aria-label="更新源 URL"
          />
        ) : null}
        <Space size={8}>
          <Switch checked={autoCheck} onChange={setAutoCheck} aria-label="自动检查更新" />
          <span>启动时静默检查更新</span>
        </Space>
        <Space>
          <Button type="primary" onClick={handleSave} loading={busy === 'save'}>
            保存设置
          </Button>
          <Button onClick={handleCheck} loading={busy === 'check'}>
            检查更新
          </Button>
          <Button
            disabled={check?.available !== true}
            onClick={handleInstall}
            loading={busy === 'install'}
          >
            下载更新
          </Button>
        </Space>
      </Space>

      {check !== null ? (
        <Space direction="vertical" size={2}>
          <Space size={8} wrap>
            <span>
              最新版本：<Typography.Text strong>{check.latestVersion ?? '—'}</Typography.Text>
            </span>
            {check.available ? <Tag color="green">可下载</Tag> : null}
            <Typography.Text type="secondary">当前版本 {check.currentVersion ?? '—'}</Typography.Text>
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
            status={
              progress.phase === 'failed'
                ? 'exception'
                : progress.phase === 'done'
                  ? 'success'
                  : 'active'
            }
            showInfo={progress.phase === 'done' || progress.phase === 'failed'}
          />
        </Space>
      ) : null}

      {downloaded ? (
        <Space>
          <Button type="primary" danger onClick={handleApply} loading={busy === 'apply'}>
            立即重启并安装
          </Button>
          <Typography.Text type="secondary">应用将退出并安装已下载的更新</Typography.Text>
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
