# Phase 0 Research — 006-ux-debt-polish

> 结论均以 HEAD 代码/依赖版本为证据；无 NEEDS CLARIFICATION 遗留。

## R1 · 模型选择器加载期标签回退

- **Decision**: 使用 AntD `Select.labelRender`：当 `models` 中找不到当前值时显示 `ref.id`（无 provider 前缀）。
- **Rationale**: `antd ^5.29.3` 支持 `labelRender`；`value` 仍为 `providerID::id` 不变，选项与切换协议零改动；仅在无匹配选项时改变显示文本。`models` 为空/未命中 → `modelDisplayName(models, ref)` 现有函数已回退 `ref.id`（`ModelSelect.tsx` 内已存在）。
- **Alternatives rejected**: 占位/骨架（丢失当前选择信息，spec Clarifications 已否决）；加载期不传 value（Select 显示空白，体验更差）。

## R2 · 切换提示样式令牌与对比度

- **Decision**: 使用既有 token：线 `var(--ric-divider)`（`#efeff1`）、文本 `var(--ric-text-secondary)`（`#5f6066`）、字号 `var(--ric-font-size-meta)`（12px）。
- **Rationale**: 与 005 中性极简基线一致；`--ric-text-secondary` 在既有浅底上的对比度满足 AA（005 全局 AA 扫描基线），E2E 以真实计算色值复验 ≥4.5:1。
- **Alternatives rejected**: 新增颜色 token（无必要，违反 YAGNI）；使用 `--ric-text-muted`（对比度可能不足 AA）。

## R3 · 凭证提示合并（AntD message key）

- **Decision**: `message.success({ content: zhCN.credentials.savedKey, key: 'ric-credentials-saved' })`。
- **Rationale**: AntD message 同 key 会更新/合并而非叠加；同文案跨 provider 合并符合 backlog 目标；其它提示（`setDefaultSuccess`/`savedExternal`）内容不同，保持各自独立。
- **Alternatives rejected**: 全局单 key（会吞掉不同文案提示）；手工去重队列（过度实现）。

## R4 · 32×32 fixture PNG 生成

- **Decision**: 以脚本生成确定性 32×32 不透明 PNG（纯色/简单双色块），嵌入 `fixtures/files.ts` 常量；保留 `naturalWidth>0` 断言。
- **Rationale**: 证据可辨识；文件体积小；确定性字节避免每次运行变化。仅 `file-panel.spec.ts` 消费该 fixture（`grep` 证据）。
- **Alternatives rejected**: 引入真实截图资产（体积/PII 风险）；保留 1×1（证据不可读）。

## R5 · 预览头原生提示

- **Decision**: `FilePreview` header 元素 `title={meta.join(' · ') || undefined}`，meta 即既有体积/修改时间列表。
- **Rationale**: 原生提示零布局影响；窄档隐藏策略（`@container max-width:560px`）保持；宽档显示不变。L1 可直接断言 `title` 属性，E2E 在 1024 展开态断言可取。
- **Alternatives rejected**: 紧凑单行 meta（与面包屑竞争宽度）；额外 info 图标（新增交互面）。

## R6 · E2E 定向与证据

- **Decision**: 定向 `us8-models-usage`（切换提示视觉/对比度、选择器回退）+ `file-panel`（预览 title、图片 fixture）；`neutral-ui` 仅在壳层视觉受影响时按需定向；全套仅 converge 终局一次。
- **Rationale**: testing-standards v1.7.0 映射与 E2E 预算；变更影响面集中于会话消息流与文件预览。
- **Alternatives rejected**: 过渡期全量（违反预算）；不跑 E2E（UI 变更必须真实环境验收）。
