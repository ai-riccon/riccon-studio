import { zhCN } from '../i18n/zh-CN'
import {
  CheckCircleFilled,
  ExclamationCircleFilled,
  KeyOutlined,
  LinkOutlined,
  MinusCircleOutlined,
  StopFilled
} from '@ant-design/icons'
import { Alert, Button, Space, Tag, Typography } from 'antd'
import React from 'react'
import type {
  AuthMethodView,
  CredentialView,
  ProviderView,
  RError
} from '@riccon/shared'
import EmptyState from '../sessions/EmptyState'

/**
 * 003 T015 Provider 行与列表（data-model.md §ProviderView.status/§CredentialView.label）：
 * - 四态徽标：图标 + 文案（不只靠颜色）；禁用只读
 * - 认证方式标签（AuthMethodView.label）与凭证脱敏列表（label + 激活态；无 secret）
 * - 操作入口：key/external 凭证新增、OAuth 登录、激活/删除
 */

export interface ProviderStatusMeta {
  label: string
  tagColor: string | undefined
  icon: React.JSX.Element
}

/** 四态展示元数据（组件与测试共用）。 */
export function providerStatusMeta(status: ProviderView['status']): ProviderStatusMeta {
  switch (status) {
    case 'connected':
      return {
        label: zhCN.provider.status.connected,
        tagColor: 'green',
        icon: <CheckCircleFilled aria-hidden="true" />
      }
    case 'needs-auth':
      return {
        label: zhCN.provider.status['needs-auth'],
        tagColor: 'gold',
        icon: <ExclamationCircleFilled aria-hidden="true" />
      }
    case 'disabled':
      return {
        label: zhCN.provider.status.disabled,
        tagColor: undefined,
        icon: <StopFilled aria-hidden="true" />
      }
    case 'no-auth':
      return {
        label: zhCN.provider.status['no-auth'],
        tagColor: 'blue',
        icon: <MinusCircleOutlined aria-hidden="true" />
      }
  }
}

export function hasMethod(provider: ProviderView, type: AuthMethodView['type']): boolean {
  return provider.methods.some((method) => method.type === type)
}

export function oauthMethods(provider: ProviderView): AuthMethodView[] {
  return provider.methods.filter((method) => method.type === 'oauth')
}

export interface ProviderRowProps {
  provider: ProviderView
  busy?: boolean
  onAddKey?: (provider: ProviderView) => void
  onAddExternal?: (provider: ProviderView) => void
  onOAuth?: (provider: ProviderView, method: AuthMethodView) => void
  onActivate?: (provider: ProviderView, credential: CredentialView) => void
  onRemove?: (provider: ProviderView, credential: CredentialView) => void
}

export default function ProviderRow(props: ProviderRowProps): React.JSX.Element {
  const { provider } = props
  const meta = providerStatusMeta(provider.status)
  const disabled = provider.status === 'disabled'
  const busy = props.busy === true
  const readOnly = disabled || busy

  return (
    <section
      className="ric-provider-row"
      data-testid="provider-row"
      data-provider-id={provider.id}
      data-status={provider.status}
      aria-label={zhCN.provider.itemAria(provider.name, meta.label)}
      aria-disabled={disabled}
      style={{
        border: '1px solid var(--ric-border)',
        borderRadius: 12,
        background: 'var(--ric-surface)',
        padding: 12,
        marginBottom: 8
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8
        }}
      >
        <Space size={8} wrap>
          <Typography.Text strong>{provider.name}</Typography.Text>
          <Tag
            data-testid="provider-status"
            data-status={provider.status}
            color={meta.tagColor}
            icon={meta.icon}
          >
            {meta.label}
          </Tag>
        </Space>
        {disabled ? (
          <Typography.Text type="secondary" data-testid="provider-disabled-hint">
            {zhCN.provider.disabledHint}
          </Typography.Text>
        ) : null}
      </div>

      <div style={{ marginTop: 8 }}>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {zhCN.provider.authMethods}
        </Typography.Text>
        {provider.methods.length === 0 ? (
          <Typography.Text type="secondary" data-testid="provider-no-methods">
            {zhCN.provider.noMethods}
          </Typography.Text>
        ) : (
          <Space size={4} wrap>
            {provider.methods.map((method, index) => (
              <Tag key={`${method.type}-${method.methodID ?? index}`} data-method-type={method.type}>
                {method.label}
              </Tag>
            ))}
          </Space>
        )}
      </div>

      <div style={{ marginTop: 8 }} data-testid="provider-credentials">
        {provider.credentials.length === 0 ? (
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {zhCN.provider.noCredentials}
          </Typography.Text>
        ) : (
          <Space direction="vertical" size={4} style={{ width: '100%' }}>
            {provider.credentials.map((credential) => (
              <div
                key={credential.id}
                data-testid="credential-item"
                data-credential-id={credential.id}
                data-active={credential.active}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8
                }}
              >
                <Space size={6} wrap>
                  <Typography.Text>{credential.label}</Typography.Text>
                  {credential.active ? (
                    <Tag color="green" data-testid="credential-active">
                      {zhCN.provider.active}
                    </Tag>
                  ) : null}
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    {zhCN.credentialTypes[credential.type] ?? credential.type}
                  </Typography.Text>
                </Space>
                {readOnly ? null : (
                  <Space size={4}>
                    <Button
                      size="small"
                      type="link"
                      disabled={credential.active}
                      aria-label={zhCN.provider.activateAria(credential.label)}
                      onClick={() => props.onActivate?.(provider, credential)}
                    >
                      {zhCN.provider.activate}
                    </Button>
                    <Button
                      size="small"
                      type="link"
                      danger
                      aria-label={zhCN.provider.deleteAria(credential.label)}
                      onClick={() => props.onRemove?.(provider, credential)}
                    >
                      {zhCN.provider.remove}
                    </Button>
                  </Space>
                )}
              </div>
            ))}
          </Space>
        )}
      </div>

      {!disabled && provider.status !== 'no-auth' ? (
        <Space size={8} wrap style={{ marginTop: 8 }}>
          {hasMethod(provider, 'key') ? (
            <Button
              size="small"
              icon={<KeyOutlined />}
              disabled={busy}
              aria-label={zhCN.provider.addKeyAria(provider.name)}
              onClick={() => props.onAddKey?.(provider)}
            >
              {zhCN.provider.addKey}
            </Button>
          ) : null}
          {hasMethod(provider, 'external') ? (
            <Button
              size="small"
              icon={<LinkOutlined />}
              disabled={busy}
              aria-label={zhCN.provider.addExternalAria(provider.name)}
              onClick={() => props.onAddExternal?.(provider)}
            >
              {zhCN.provider.addExternal}
            </Button>
          ) : null}
          {oauthMethods(provider).map((method) => (
            <Button
              key={method.methodID ?? method.label}
              size="small"
              disabled={busy}
              aria-label={zhCN.provider.oauthAria(provider.name, method.label)}
              onClick={() => props.onOAuth?.(provider, method)}
            >
              {method.label}
            </Button>
          ))}
        </Space>
      ) : null}

      {provider.status === 'no-auth' ? (
        <Typography.Text type="secondary" style={{ fontSize: 12 }} data-testid="provider-no-auth-hint">
          {zhCN.provider.noAuthHint}
        </Typography.Text>
      ) : null}
    </section>
  )
}

export interface ProviderListProps extends Omit<ProviderRowProps, 'provider'> {
  providers: ProviderView[]
  status: 'idle' | 'loading' | 'ready' | 'error'
  error: RError | null
  onRetry?: () => void
}

/** Provider 列表容器：加载/空/错误（保留旧数据时顶部提示）与行列表。 */
export function ProviderList(props: ProviderListProps): React.JSX.Element {
  const { providers, status, error } = props

  if (providers.length === 0) {
    if (status === 'loading' || status === 'idle') {
      return <EmptyState title={zhCN.provider.loading} tone="loading" />
    }
    if (status === 'error') {
      return (
        <EmptyState
          title={zhCN.provider.loadError}
          description={error?.message ?? zhCN.provider.loadErrorHint}
          tone="error"
          action={
            props.onRetry !== undefined ? (
              <Button size="small" onClick={props.onRetry}>
                {zhCN.common.retry}
              </Button>
            ) : undefined
          }
        />
      )
    }
    return <EmptyState title={zhCN.provider.empty} description={zhCN.provider.emptyHint} />
  }

  return (
    <div data-testid="provider-list">
      {status === 'error' && error !== null ? (
        <Alert
          type="error"
          showIcon
          message={zhCN.provider.staleRefresh}
          description={error.message}
          style={{ marginBottom: 8 }}
          action={
            props.onRetry !== undefined ? (
              <Button size="small" onClick={props.onRetry}>
                {zhCN.common.retry}
              </Button>
            ) : undefined
          }
        />
      ) : null}
      {providers.map((provider) => (
        <ProviderRow
          key={provider.id}
          provider={provider}
          {...(props.busy !== undefined ? { busy: props.busy } : {})}
          {...(props.onAddKey !== undefined ? { onAddKey: props.onAddKey } : {})}
          {...(props.onAddExternal !== undefined ? { onAddExternal: props.onAddExternal } : {})}
          {...(props.onOAuth !== undefined ? { onOAuth: props.onOAuth } : {})}
          {...(props.onActivate !== undefined ? { onActivate: props.onActivate } : {})}
          {...(props.onRemove !== undefined ? { onRemove: props.onRemove } : {})}
        />
      ))}
    </div>
  )
}
