import { Alert, Button, Descriptions, Space, Typography } from 'antd'
import { useCallback, useEffect, useState, type JSX } from 'react'
import { isRError, type AppInfo } from '@riccon/shared'

/**
 * 设置页 · 关于与诊断（T032）：
 * - app:getInfo：应用版本/平台/架构/引擎版本与地址
 * - 打开日志目录（app:openLogs，main 使用 shell.openPath）
 * - 许可说明：opencode 引擎随包分发（MIT，NOTICE-opencode.md）
 */

function openLogsErrorText(error: { message: string; detail?: string }): string {
  return error.detail !== undefined ? `${error.message}（${error.detail}）` : error.message
}

export default function AboutSection(): JSX.Element {
  const [info, setInfo] = useState<AppInfo | null>(null)
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const result = await window.riccon.app.getInfo()
    if (isRError(result)) {
      setFeedback({ type: 'error', text: result.message })
      return
    }
    setInfo(result)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const handleOpenLogs = (): void => {
    const run = async (): Promise<void> => {
      setBusy(true)
      setFeedback(null)
      try {
        const result = await window.riccon.app.openLogs()
        if (isRError(result)) {
          setFeedback({ type: 'error', text: openLogsErrorText(result) })
          return
        }
        setFeedback({ type: 'success', text: '已打开日志目录（userData/logs）' })
      } finally {
        setBusy(false)
      }
    }
    void run()
  }

  return (
    <Space direction="vertical" size={16} className="settings-section">
      <Descriptions
        size="small"
        column={1}
        title="关于"
        items={[
          { key: 'app', label: '应用版本', children: info?.appVersion ?? '—' },
          { key: 'platform', label: '平台', children: info?.platform ?? '—' },
          { key: 'arch', label: '架构', children: info?.arch ?? '—' },
          { key: 'engineVersion', label: '引擎版本', children: info?.engine?.version ?? '—' },
          { key: 'engineUrl', label: '引擎地址', children: info?.engine?.url ?? '—' }
        ]}
      />
      <Space>
        <Button onClick={handleOpenLogs} loading={busy}>
          打开日志目录
        </Button>
      </Space>
      <Typography.Text type="secondary">
        本客户端内置 opencode 引擎二进制随安装包分发（MIT 许可，版权与许可声明见安装目录
        NOTICE-opencode.md）。诊断日志仅保存在本机 userData/logs，默认不上传。
      </Typography.Text>
      {feedback !== null ? (
        <Alert
          type={feedback.type}
          message={feedback.text}
          showIcon
          closable
          onClose={() => setFeedback(null)}
        />
      ) : null}
    </Space>
  )
}
