import { Alert, Divider, Space, Switch, Typography } from 'antd'
import { useCallback, useEffect, useState, type JSX } from 'react'
import { isRError } from '@riccon/shared'

/**
 * 设置页 · 隐私区块（T029/T028）：
 * - 遥测 / 崩溃上报默认关闭（全新建配置均 false）
 * - 开关变更经 privacy:setConsent 实时持久化
 * - 说明：崩溃日志仅本地留存（100MB / 7 天滚动），默认不上传
 */

export default function PrivacySection(): JSX.Element {
  const [telemetry, setTelemetry] = useState(false)
  const [crashReporting, setCrashReporting] = useState(false)
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    const result = await window.riccon.settings.get()
    if (isRError(result)) {
      setFeedback({ type: 'error', text: result.message })
      return
    }
    setTelemetry(result.privacy.telemetryOptIn)
    setCrashReporting(result.privacy.crashReportingOptIn)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const updateConsent = (key: 'telemetry' | 'crashReporting', value: boolean): void => {
    const apply = async (): Promise<void> => {
      setBusy(key)
      setFeedback(null)
      try {
        const result = await window.riccon.privacy.setConsent({ [key]: value })
        if (isRError(result)) {
          setFeedback({ type: 'error', text: result.message })
          await load()
          return
        }
        setTelemetry(result.privacy.telemetryOptIn)
        setCrashReporting(result.privacy.crashReportingOptIn)
        setFeedback({ type: 'success', text: '隐私设置已保存' })
      } finally {
        setBusy(null)
      }
    }
    void apply()
  }

  return (
    <Space direction="vertical" size={12} className="settings-section">
      <Typography.Title level={5} style={{ margin: 0 }}>
        隐私
      </Typography.Title>
      <Space size={12} align="center">
        <Switch
          checked={telemetry}
          loading={busy === 'telemetry'}
          onChange={(checked) => updateConsent('telemetry', checked)}
          aria-label="匿名使用统计"
        />
        <Space direction="vertical" size={0}>
          <Typography.Text strong>匿名使用统计（遥测）</Typography.Text>
          <Typography.Text type="secondary">默认关闭；开启后才会收集匿名使用数据。</Typography.Text>
        </Space>
      </Space>
      <Space size={12} align="center">
        <Switch
          checked={crashReporting}
          loading={busy === 'crashReporting'}
          onChange={(checked) => updateConsent('crashReporting', checked)}
          aria-label="崩溃诊断采集"
        />
        <Space direction="vertical" size={0}>
          <Typography.Text strong>崩溃诊断采集</Typography.Text>
          <Typography.Text type="secondary">
            默认关闭；开启后仅本地记录诊断信息，不会自动上传。
          </Typography.Text>
        </Space>
      </Space>
      <Divider style={{ margin: '4px 0' }} />
      <Typography.Text type="secondary">
        崩溃日志仅保存在本机 userData/logs/（上限 100MB，保留 7 天滚动清理），默认不上传。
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
