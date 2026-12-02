import { zhCN } from '../i18n/zh-CN'
import { Alert, Button, Form, Input, Modal, Select, Space, Typography } from 'antd'
import React, { useEffect, useState } from 'react'
import type {
  AuthMethodView,
  CreateCredentialInput,
  FormFieldView,
  ProviderView,
  RError
} from '@riccon/shared'

/**
 * 003 T016 凭证新增（data-model.md §CreateCredentialInput.key/external、§FormFieldView.required）：
 * - key：按 provider 的 AuthMethodView.fields（FormFieldView）渲染 text/password/select，required 校验
 * - external：选择 external method（methodID）登记
 * - 提交/校验/错误态；密钥仅内存输入，一次提交后即弃（零回显）
 * 注：CreateCredentialInput 契约仅承载单个 key 字段；多字段 key 表单取主字段（名为 key 或首个）提交。
 */

export const FALLBACK_KEY_FIELD: FormFieldView = {
  name: 'key',
  type: 'password',
  label: zhCN.credentials.apiKey,
  required: true
}

/** key 表单字段：优先 provider 引擎表单；缺省回退单 Key 密码框。 */
export function getKeyFormFields(provider: ProviderView | null): FormFieldView[] {
  const keyMethod = provider?.methods.find((method) => method.type === 'key')
  if (keyMethod?.fields !== undefined && keyMethod.fields.length > 0) {
    return keyMethod.fields
  }
  return [FALLBACK_KEY_FIELD]
}

export function getExternalMethods(provider: ProviderView | null): AuthMethodView[] {
  return provider?.methods.filter((method) => method.type === 'external') ?? []
}

/** 输入事件取值（避免在无 DOM lib 的测试 tsconfig 下直接访问 target.value）。 */
function readInputValue(event: { target: unknown }): string {
  const target = event.target as { value?: unknown }
  return typeof target.value === 'string' ? target.value : ''
}

/** 主 key 字段：名为 key（大小写不敏感）优先，否则第一个字段。 */
export function primaryKeyFieldName(fields: readonly FormFieldView[]): string {
  const named = fields.find((field) => field.name.toLowerCase() === 'key')
  return named?.name ?? fields[0]?.name ?? 'key'
}

export interface KeyFormValidation {
  ok: boolean
  key?: string
  fieldErrors: Record<string, string>
}

/** key 表单校验：required 非空；主字段 trim 后 8–4096（与 main 网关一致）。 */
export function validateKeyForm(
  fields: readonly FormFieldView[],
  values: Record<string, string>
): KeyFormValidation {
  const fieldErrors: Record<string, string> = {}
  for (const field of fields) {
    if (field.required === true && (values[field.name] ?? '').trim().length === 0) {
      fieldErrors[field.name] = zhCN.credentials.required(field.label ?? field.name)
    }
  }
  const primary = primaryKeyFieldName(fields)
  const key = (values[primary] ?? '').trim()
  if (fieldErrors[primary] === undefined) {
    if (key.length < 8) {
      fieldErrors[primary] = zhCN.credentials.keyMin
    } else if (key.length > 4096) {
      fieldErrors[primary] = zhCN.credentials.keyMax
    }
  }
  const ok = Object.keys(fieldErrors).length === 0
  return { ok, ...(ok ? { key } : {}), fieldErrors }
}

/** 凭证名称（可选，≤64）。 */
export function validateLabel(label: string): string | undefined {
  const trimmed = label.trim()
  if (trimmed.length > 64) {
    return zhCN.credentials.labelMax
  }
  return undefined
}

export interface CredentialCreateFormProps {
  mode: 'key' | 'external'
  provider: ProviderView
  submitting?: boolean
  error?: RError | null
  onCancel(): void
  onSubmitKey(values: { key: string; label?: string }): void
  onSubmitExternal(values: { methodID: string; label?: string }): void
}

/** 模态内容（独立可测；Modal 包装见 CredentialCreateModal）。 */
export function CredentialCreateForm(props: CredentialCreateFormProps): React.JSX.Element {
  const { mode, provider, submitting = false, error = null } = props
  const fields = getKeyFormFields(provider)
  const externalMethods = getExternalMethods(provider)
  const [values, setValues] = useState<Record<string, string>>({})
  const [label, setLabel] = useState('')
  const [labelError, setLabelError] = useState<string | undefined>(undefined)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [methodID, setMethodID] = useState<string>(externalMethods[0]?.methodID ?? '')

  useEffect(() => {
    setValues({})
    setLabel('')
    setFieldErrors({})
    setLabelError(undefined)
    setMethodID(externalMethods[0]?.methodID ?? '')
  }, [mode, provider.id])

  const submitKey = (): void => {
    const labelProblem = validateLabel(label)
    setLabelError(labelProblem)
    const validation = validateKeyForm(fields, values)
    setFieldErrors(validation.fieldErrors)
    if (labelProblem !== undefined || !validation.ok || validation.key === undefined) {
      return
    }
    props.onSubmitKey({
      key: validation.key,
      ...(label.trim().length > 0 ? { label: label.trim() } : {})
    })
  }

  const submitExternal = (): void => {
    const labelProblem = validateLabel(label)
    setLabelError(labelProblem)
    if (labelProblem !== undefined) {
      return
    }
    if (methodID.trim().length === 0) {
      setFieldErrors({ methodID: zhCN.credentials.selectExternal })
      return
    }
    setFieldErrors({})
    props.onSubmitExternal({
      methodID,
      ...(label.trim().length > 0 ? { label: label.trim() } : {})
    })
  }

  return (
    <div data-testid="credential-create-form" data-mode={mode}>
      <Typography.Paragraph type="secondary" style={{ marginBottom: 12 }}>
        {mode === 'key'
          ? zhCN.credentials.keyIntro(provider.name)
          : zhCN.credentials.externalIntro(provider.name)}
      </Typography.Paragraph>

      {error !== null ? (
        <Alert
          type="error"
          showIcon
          message={error.message}
          {...(error.detail !== undefined ? { description: error.detail } : {})}
          style={{ marginBottom: 12 }}
          data-testid="credential-error"
        />
      ) : null}

      <Form layout="vertical" disabled={submitting}>
        {mode === 'key'
          ? fields.map((field) => (
              <Form.Item
                key={field.name}
                label={field.label ?? field.name}
                required={field.required === true}
                validateStatus={fieldErrors[field.name] !== undefined ? 'error' : undefined}
                help={fieldErrors[field.name]}
              >
                {field.type === 'select' ? (
                  <Select
                    aria-label={field.label ?? field.name}
                    value={values[field.name]}
                    options={(field.options ?? []).map((option) => ({
                      value: option,
                      label: option
                    }))}
                    onChange={(next) =>
                      setValues((current) => ({ ...current, [field.name]: next }))
                    }
                  />
                ) : (
                  <Input
                    aria-label={field.label ?? field.name}
                    type={field.type === 'password' ? 'password' : 'text'}
                    autoComplete="off"
                    value={values[field.name] ?? ''}
                    onChange={(event) =>
                      setValues((current) => ({
                        ...current,
                        [field.name]: readInputValue(event)
                      }))
                    }
                  />
                )}
              </Form.Item>
            ))
          : (
              <Form.Item
                label={zhCN.credentials.externalMethod}
                required
                validateStatus={fieldErrors['methodID'] !== undefined ? 'error' : undefined}
                help={fieldErrors['methodID']}
              >
                <Select
                  aria-label={zhCN.credentials.externalMethod}
                  value={methodID}
                  placeholder={zhCN.credentials.externalMethodPlaceholder}
                  options={externalMethods.map((method) => ({
                    value: method.methodID ?? '',
                    label: method.label
                  }))}
                  onChange={setMethodID}
                />
              </Form.Item>
            )}

        <Form.Item
          label={zhCN.credentials.credentialName}
          validateStatus={labelError !== undefined ? 'error' : undefined}
          help={labelError}
        >
          <Input
            aria-label={zhCN.credentials.credentialNameAria}
            maxLength={64}
            placeholder={zhCN.credentials.credentialNamePlaceholder}
            value={label}
            onChange={(event) => setLabel(readInputValue(event))}
          />
        </Form.Item>
      </Form>

      <Space style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <Button onClick={props.onCancel} disabled={submitting}>
          {zhCN.common.cancel}
        </Button>
        <Button
          type="primary"
          loading={submitting}
          onClick={mode === 'key' ? submitKey : submitExternal}
          aria-label={mode === 'key' ? zhCN.credentials.saveKey : zhCN.credentials.saveExternal}
        >
          {zhCN.common.save}
        </Button>
      </Space>
    </div>
  )
}

export interface CredentialCreateModalProps extends CredentialCreateFormProps {
  open: boolean
}

export default function CredentialCreateModal(
  props: CredentialCreateModalProps
): React.JSX.Element {
  return (
    <Modal
      open={props.open}
      title={props.mode === 'key' ? zhCN.credentials.keyTitle : zhCN.credentials.externalTitle}
      footer={null}
      onCancel={props.onCancel}
      destroyOnHidden
      maskClosable={!props.submitting}
    >
      <CredentialCreateForm {...props} />
    </Modal>
  )
}

/** 便捷构造（Modal 提交→IPC 输入）；与契约 CreateCredentialInput 对齐。 */
export function buildKeyCredentialInput(
  providerID: string,
  values: { key: string; label?: string }
): CreateCredentialInput {
  return {
    providerID,
    type: 'key',
    key: values.key,
    ...(values.label !== undefined ? { label: values.label } : {}),
    activate: true
  }
}

export function buildExternalCredentialInput(
  providerID: string,
  values: { methodID: string; label?: string }
): CreateCredentialInput {
  return {
    providerID,
    type: 'external',
    methodID: values.methodID,
    ...(values.label !== undefined ? { label: values.label } : {}),
    activate: true
  }
}
