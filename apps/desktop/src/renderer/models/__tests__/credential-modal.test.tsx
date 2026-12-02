import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { ProviderView, RError } from '@riccon/shared'
import {
  CredentialCreateForm,
  buildExternalCredentialInput,
  buildKeyCredentialInput,
  getExternalMethods,
  getKeyFormFields,
  primaryKeyFieldName,
  validateKeyForm,
  validateLabel
} from '../CredentialCreateModal'

/**
 * 003 T016 凭证新增表单：
 * FormFieldView 渲染（text/password/select）、required 校验、external method 选择、
 * 提交输入构造（CreateCredentialInput）、错误态。
 */

function provider(overrides: Partial<ProviderView> = {}): ProviderView {
  return {
    id: 'p1',
    name: 'Provider One',
    activation: 'auto',
    status: 'needs-auth',
    integrationID: 'int_1',
    methods: [
      {
        type: 'key',
        label: 'API Key',
        fields: [
          { name: 'key', type: 'password', label: 'API Key', required: true },
          { name: 'region', type: 'select', label: '区域', required: false, options: ['cn', 'global'] }
        ]
      },
      { type: 'external', methodID: 'm_ext', label: 'External Login' }
    ],
    credentials: [],
    ...overrides
  }
}

function renderForm(
  overrides: Partial<React.ComponentProps<typeof CredentialCreateForm>> = {}
): string {
  return renderToStaticMarkup(
    React.createElement(CredentialCreateForm, {
      mode: 'key',
      provider: provider(),
      onCancel: vi.fn(),
      onSubmitKey: vi.fn(),
      onSubmitExternal: vi.fn(),
      ...overrides
    })
  )
}

describe('credential form helpers', () => {
  it('uses engine key fields and falls back to a single password field', () => {
    expect(getKeyFormFields(provider()).map((field) => field.name)).toEqual(['key', 'region'])
    expect(getKeyFormFields(provider({ methods: [] }))).toEqual([
      { name: 'key', type: 'password', label: 'API Key', required: true }
    ])
    expect(primaryKeyFieldName([{ name: 'apiKey', type: 'password' }])).toBe('apiKey')
    expect(primaryKeyFieldName([])).toBe('key')
  })

  it('validates required fields and key length; trims the key', () => {
    const fields = getKeyFormFields(provider())
    expect(validateKeyForm(fields, {}).fieldErrors['key']).toContain('必填')
    expect(validateKeyForm(fields, { key: 'short' }).ok).toBe(false)
    expect(validateKeyForm(fields, { key: 'short' }).fieldErrors['key']).toContain('至少 8')
    const ok = validateKeyForm(fields, { key: '  sk-test-riccon-0123456789  ' })
    expect(ok.ok).toBe(true)
    expect(ok.key).toBe('sk-test-riccon-0123456789')
    expect(validateKeyForm(fields, { key: 'x'.repeat(4097) }).ok).toBe(false)
  })

  it('validates optional label length and external methods', () => {
    expect(validateLabel('x'.repeat(64))).toBeUndefined()
    expect(validateLabel('x'.repeat(65))).toContain('64')
    expect(getExternalMethods(provider()).map((method) => method.methodID)).toEqual(['m_ext'])
  })

  it('builds CreateCredentialInput variants', () => {
    expect(buildKeyCredentialInput('p1', { key: 'sk-test-riccon-0123456789' })).toEqual({
      providerID: 'p1',
      type: 'key',
      key: 'sk-test-riccon-0123456789',
      activate: true
    })
    expect(
      buildExternalCredentialInput('p1', { methodID: 'm_ext', label: '外部' })
    ).toEqual({
      providerID: 'p1',
      type: 'external',
      methodID: 'm_ext',
      label: '外部',
      activate: true
    })
  })
})

describe('CredentialCreateForm rendering', () => {
  it('renders key fields by FormFieldView type with required marks and actions', () => {
    const html = renderForm()
    expect(html).toContain('data-testid="credential-create-form"')
    expect(html).toContain('data-mode="key"')
    expect(html).toContain('aria-label="API Key"')
    expect(html).toContain('type="password"')
    expect(html).toContain('aria-label="区域"')
    expect(html).toContain('ant-form-item-required')
    expect(html).toContain('aria-label="凭证名称"')
    expect(html).toContain('aria-label="保存 Key 凭证"')
    expect(html).toMatch(/取\s*消/)
  })

  it('renders external method selection and save action', () => {
    const html = renderForm({ mode: 'external' })
    expect(html).toContain('data-mode="external"')
    expect(html).toContain('aria-label="外部认证方式"')
    expect(html).toContain('aria-label="保存外部凭证"')
    expect(html).not.toContain('aria-label="API Key"')
  })

  it('shows submission errors and disables actions while submitting', () => {
    const error: RError = { code: 'MODEL_CREDENTIAL_INVALID', message: '凭证无效' }
    const html = renderForm({ error, submitting: true })
    expect(html).toContain('data-testid="credential-error"')
    expect(html).toContain('凭证无效')
    expect(html).toContain('ant-btn-loading')
  })
})
