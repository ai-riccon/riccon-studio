# Phase 1 Data Model — 006-ux-debt-polish

> 本特性无持久化实体、无 IPC 数据结构变更。以下为受影响**视图状态**（供 tasks 与验收引用，无实现绑定）。

## 视图状态 1 · ModelSelect 显示态（LOCAL-DEBT-002）

| 状态 | 触发 | 显示 | 交互 |
|---|---|---|---|
| loading/unresolved | `models=[]` 或未命中当前 `{providerID,id}` | `ref.id`（无 `providerID::` 前缀） | 选择器仍可打开；不改变 value 协议 |
| loaded | 目录含当前引用 | 模型展示名 | 正常切换 |
| busy/switching | 生成中/切换中 | 既有禁用与提示文案 | 不变 |

**约束**：`value` 编码始终为 `providerID::id`；仅显示层回退。目录加载完成后自动切换为展示名，无布局跳动。

## 视图状态 2 · SwitchNotice（LOCAL-DEBT-001）

| 字段 | 取值 | 说明 |
|---|---|---|
| kind | `model` \| `agent` | 决定前缀文案（既有） |
| target | string | 展示名或 id（003#6 允许回退，保持） |
| 视觉 | 居中行 + 两侧 1px 线 | 线色 `--ric-divider`；文本 `--ric-text-secondary` / 12px；AA ≥4.5:1 |

## 视图状态 3 · FilePreview header（LOCAL-DEBT-005）

| 字段 | 来源 | 行为 |
|---|---|---|
| meta[] | 体积、修改时间（既有 `previewMeta`） | >560px 显示；≤560px（含边界）隐藏 |
| title | `meta.join(' · ')`；meta 空则无 | 窄档悬停可取完整信息 |

## 视图状态 4 · 凭证保存提示（LOCAL-DEBT-004）

| 字段 | 取值 | 说明 |
|---|---|---|
| content | `凭证已保存并激活` | 既有文案 |
| key | `ric-credentials-saved` | 同文案合并；不同文案不受影响 |

## 视图状态 5 · E2E 图片 fixture（LOCAL-DEBT-006）

| 字段 | 取值 | 说明 |
|---|---|---|
| 尺寸 | 32×32 | 非 1×1；像素可辨识 |
| 不透明度 | 不透明 | 背景可见 |
| 内容 | 确定性彩色（简单双色块） | 字节稳定，可入库 |
| 既有断言 | `naturalWidth>0` 保持 | 不削弱 |
