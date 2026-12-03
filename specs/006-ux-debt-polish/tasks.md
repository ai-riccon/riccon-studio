---
description: "Task list for 006-ux-debt-polish"
---

# Tasks: UX 收债专项（003/004 残余 backlog）

**Input**: Design documents from `/specs/006-ux-debt-polish/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/ui-contract.md, quickstart.md

**Tests**: 本特性要求 L1 测试与定向 E2E 断言（plan §Testing & Evidence Plan）；不跑全量 E2E（全套仅 converge 终局一次）。

**Organization**: 按 spec 用户故事分组；关闭项不生成任务。

## Format: `[ID] [P?] [Story] Description`

- **[P]**: 可并行（不同文件、无未完成依赖）
- **[Story]**: US1（切换提示/选择器）、US2（设置文案/提示）、US3（预览/证据）
- 所有任务含精确文件路径

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: 无工程初始化/新依赖；沿用现有 npm workspaces 与测试基座。

- 无任务（本特性不新增依赖、不改构建配置）。

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: 无跨故事共享的前置实现；测试基线由 spec-lead 在首批发前按 R-LEAD-06 建立（非 builder 任务）。

- 无任务。

**Checkpoint**: 直接进入用户故事批次。

---

## Phase 3: User Story 1 - 切换提示与模型选择器显示收口 (Priority: P1) 🎯 MVP

**Goal**: 切换提示细线居中（LOCAL-DEBT-001）；模型选择器加载期回退 id（LOCAL-DEBT-002）。

**Independent Test**: 真实 Electron 会话切换模型/Agent → 居中细线提示；L1 空目录态选择器显示 id 且不含 `::`。

- [ ] T001 [P] [US1] LOCAL-DEBT-001 切换提示样式：`apps/desktop/src/renderer/styles.css` 新增 `.ric-switch-notice`（flex 行、居中、gap）及 `__line`（`flex:1; height:1px; background:var(--ric-divider)`）、`__text`（`var(--ric-text-secondary)`、`var(--ric-font-size-meta)`、不换行）规则；不改既有消息间距；`apps/desktop/src/renderer/sessions/__tests__/switch-notice.test.tsx` 增结构/类名断言（非削弱）。契约 C1；data-model.md 视图状态 2（SwitchNotice.kind/target/视觉）
- [ ] T002 [P] [US1] LOCAL-DEBT-002 选择器回退：`apps/desktop/src/renderer/models/ModelSelect.tsx` 使用 AntD `labelRender`，目录未含当前引用时显示 `ref.id`（无 provider 前缀、无占位）；`value` 仍为 `providerID::id`；`apps/desktop/src/renderer/models/__tests__/model-select.test.tsx` 增「空目录回退 id / 已加载显示名」两态断言（非削弱）。契约 C2；data-model.md 视图状态 1（ModelSelectDisplay.loading/loaded）
- [ ] T003 [P] [US1] LOCAL-DEBT-001 E2E 断言：`apps/desktop/e2e/us8-models-usage.spec.ts` 在既有切换流程上增加提示 computed style 断言（`display:flex`、两侧线 1px/`--ric-divider`、文本 12px/次要色）与 WCAG 对比度 ≥4.5:1 断言（复用/新增测试内对比度计算，不新增产品逻辑）；保留既有切换断言（非削弱）。仅定向执行 `us8-models-usage`。契约 C1、LOCAL-DEBT-SC-001

**Checkpoint**: US1 可独立验收（L1 + us8 定向）。

---

## Phase 4: User Story 2 - 设置-模型页文案与凭证保存提示 (Priority: P2)

**Goal**: 过时文案下线（LOCAL-DEBT-003）；相同文案 toast 合并（LOCAL-DEBT-004）。

**Independent Test**: 设置-模型页说明无「后续提供」；L1 断言 `message.success` 参数含合并 key。

- [ ] T004 [P] [US2] LOCAL-DEBT-003 文案：`apps/desktop/src/renderer/i18n/zh-CN.ts` 模型页签说明删除「模型列表与默认模型在后续提供」，改为准确描述（Provider 凭证 + 模型列表 + 默认模型均在此页管理）；在 `apps/desktop/src/renderer/settings/__tests__/settings-modal.test.tsx` 的 ModelsSection describe 内断言文案不含「后续提供」且包含「模型列表」「默认模型」（非削弱）。契约 C3
- [ ] T005 [P] [US2] LOCAL-DEBT-004 提示合并：`apps/desktop/src/renderer/models/ModelsSection.tsx` 凭证保存提示改 `message.success({ content, key: 'ric-credentials-saved' })`（可导出纯函数如 `credentialSavedMessage()` 返回 `{content,key}` 以便测试）；确保 `setDefaultSuccess`/`savedExternal` 等不同文案不受影响；在 `apps/desktop/src/renderer/settings/__tests__/settings-modal.test.tsx` 的 ModelsSection describe 内断言 helper 返回固定 key 与既有文案（非削弱，不 mock AntD）。契约 C4；data-model.md 视图状态 4（CredentialToast.content/key）

**Checkpoint**: US2 可独立验收（L1 + 设置页截图由 T009 统一产出）。

---

## Phase 5: User Story 3 - 预览窄档信息可达与图片证据可辨识 (Priority: P3)

**Goal**: 预览头 title（LOCAL-DEBT-005）；32×32 fixture（LOCAL-DEBT-006）。

**Independent Test**: L1 断言 header title；1024 展开文件面板 E2E 可取 title；图片预览可辨识。

- [ ] T006 [P] [US3] LOCAL-DEBT-005 预览头提示：`apps/desktop/src/renderer/files/FilePreview.tsx` 给预览 header 增加 `title={meta.join(' · ') || undefined}`（体积 · 修改时间），保留 `@container (max-width:560px)` 隐藏策略与 ≥560px 显示；`apps/desktop/src/renderer/files/__tests__/file-preview.test.tsx` 增 title 有/无断言（非削弱）。契约 C5；data-model.md 视图状态 3（FilePreviewHeader.meta/title）
- [ ] T007 [P] [US3] LOCAL-DEBT-006 fixture：`apps/desktop/e2e/fixtures/files.ts` 将 1×1 PNG 替换为 32×32 不透明确定性彩色 PNG 常量（注释同步）；`apps/desktop/e2e/file-panel.spec.ts` 既有 `naturalWidth>0` 断言保持（不削弱，不新增易腐精确像素断言）。契约 C6；data-model.md 视图状态 5（fixture 尺寸/不透明/内容/既有断言）
- [ ] T008 [US3] 定向 E2E 断言：`apps/desktop/e2e/file-panel.spec.ts` 增加——1024×768 展开文件面板时预览 header `title` 含体积/修改时间；图片预览打开后图像可辨识（naturalWidth>0 保持，截图由 T009）；仅定向执行 `file-panel`，不跑全套。依赖 T006/T007。契约 C5/C6、LOCAL-DEBT-SC-004

**Checkpoint**: US3 可独立验收（L1 + file-panel 定向）。

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: 验收证据与跨切核验（不新增产品逻辑）。

- [ ] T009 [US1] 验收截图与证据（B2 收尾）：采集并落盘 `.sdd/features/006-ux-debt-polish/acceptance/`——1280/1024 切换提示（含 AA 结果）、设置-模型页文案、1024 预览头 hover 前证据（title 值记录）、32×32 图片预览；生成 `manifest.json`（尺寸/PII 声明）；以 B2 起始 HEAD（批次报告记录）为基准执行 `git diff --name-only <b2-start>..HEAD -- .sdd/features/003-model-and-usage .sdd/features/004-workspace-file-panel` 记录 0 改动。预算 ≤100 张/≤20MB、宽度 ≤1280。依赖 T003/T008

---

## Dependencies & Execution Order

### Story Dependencies

- B1（T001–T005）无前置；内部 T001/T002/T004/T005 可并行（[P]）。
- B2（T006–T009）在 B1 提交后执行：
  - T006/T007 可并行（不同文件）；
  - T008 依赖 T006/T007；
  - T009 依赖 T003/T008（及 B1 全部产品改动）。
- T003 依赖 T001/T002（同批提交后执行 E2E）。

### Batch Plan（spec-lead 派发，写入 batch-report）

| 批次 | 任务子集 | 说明 |
|---|---|---|
| B1 | T001、T002、T004、T005 | 展示层修复 + L1；L2 闭包=renderer models/files/sessions 相关单测（无集成空集，理由见 plan） |
| B2 | T003、T006–T009 | fixture + 定向 E2E（us8/file-panel）+ 验收截图/证据；**禁止全套 E2E** |

### Parallel Execution Example

- B1：[P] T001 / T002 / T004 / T005 并行，随后 T003（依赖 T001/T002）。
- B2：[P] T006 / T007 并行 → T008 → T009。

## Implementation Strategy

- **MVP**: US1（T001–T003）。
- 增量：US2（T004–T005）→ US3（T006–T008）→ 证据（T009）；每批 builder 重新调用 Skill 工具（speckit-implement）并落盘批次报告。
- **禁止**：跑 L3 全量、全套 E2E 或两轮全套；改写 003/004 历史证据；改动 checklists 勾选（评审者专属）。

## Data Model Coverage

| 视图状态/字段（data-model.md） | 实现任务 |
|---|---|
| 视图状态 1 · ModelSelectDisplay.loading/loaded（回退 ref.id；value 协议不变） | T002 |
| 视图状态 2 · SwitchNotice.kind/target/视觉（flex/1px/次要色） | T001、T003 |
| 视图状态 3 · FilePreviewHeader.meta/title（体积 · 修改时间；<560 隐藏） | T006、T008 |
| 视图状态 4 · CredentialToast.content/key（合并语义） | T005 |
| 视图状态 5 · 图片 fixture（32×32 不透明彩色） | T007、T008 |
