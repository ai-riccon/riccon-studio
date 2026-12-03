# Feature Specification: UX 收债专项（003/004 残余 backlog）

**Feature Branch**: `006-ux-debt-polish`

**Created**: 2026-12-03

**Status**: Draft

**Input**: User description: "UX 收债专项（003/004 残余 backlog）：修复 003 的切换提示细线居中/目录加载期原值/模型页签过时文案/凭证 toast 去重 + 004 的窄档预览 meta title/1×1 fixture 可辨识图；关闭 6 项（005 已解决或设计允许）；不新增全局 FR/SC，验收 LOCAL-DEBT-*"

**事实源引用**: `.sdd/requirements.md` FR-014、FR-015、FR-016、FR-017、FR-037（均为已交付，状态不变）；`003-model-and-usage` 与 `004-workspace-file-panel` 验收 ux-review（backlog 来源）；受影响设计决策见 `.sdd/features/006-ux-debt-polish/design-decisions.md`。本特性验收使用 `LOCAL-DEBT-*`（spec-local，不占全局编号）。

## Clarifications

### Session 2026-12-03

- Q: 目录未加载时选择器回退应显示什么？ → A: 模型 id（无 provider 前缀），不用占位/骨架；加载完成后显示展示名。
- Q: 凭证提示合并的键作用域？ → A: 固定命名空间 + 提示文案（同文案合并）；不同文案互不吞没。
- Q: 预览头窄档原生提示包含哪些信息？ → A: 「体积 · 修改时间」，与宽档 meta 一致。
- Q: 图片 fixture 规格与断言口径？ → A: 32×32 不透明确定性彩色 PNG；保留既有 naturalWidth>0 断言（不削弱），截图可辨识。
- Q: 切换提示的可访问性口径？ → A: 文本对比度 ≥4.5:1（对齐 005 NFR-013 AA 基线），role=note 保持。
- Q: `max-width:560px` 的等号边界如何计入验收？ → A: ≤560px 视为窄档（隐藏 meta，title 可读）；>560px 显示。预览列在 1280/1920 恰为 560px 时属窄档，与 005 T026/Q3-A 基线一致（O1 裁决 a，2026-12-03）。

## User Scenarios & Testing *(mandatory)*

### User Story 1 - 切换提示与模型选择器显示收口 (Priority: P1)

聊天用户切换模型/Agent 后，消息流出现居中的细线系统提示；应用重启后模型目录尚未加载完成的瞬间，模型选择器不再暴露内部组合标识（`providerID::id`）。

**Why this priority**: 003 验收 UX 唯一视觉 MEDIUM（提示未按设计要求细线居中）+ 加载期原始值 LOW，直接影响日常聊天阅读与选择器可信度；均为展示层修复、回归面可控。

**Independent Test**: 真实 Electron + 真实引擎打开会话，切换模型/Agent → 消息流出现两侧细线居中提示；模拟目录未返回态查看 Composer → 不出现 `providerID::id` 形态文本，加载完成后显示模型展示名。

**Acceptance Scenarios**:

1. **Given** 会话已加载，**When** 用户切换模型或 Agent，**Then** 消息流出现居中提示：两侧 1px 细线、次要色小号文字、无换行溢出。
2. **Given** 应用刚启动且模型目录尚未返回，**When** 查看 Composer 模型选择，**Then** 显示模型 id 回退（无 provider 前缀、无占位/骨架），不显示「providerID::id」。
3. **Given** 模型目录已加载，**When** 再次查看选择器，**Then** 显示模型展示名且可正常切换。
4. **Given** 1024/960 窗口，**When** 查看切换提示，**Then** 提示不溢出、不与其它元素重叠。

---

### User Story 2 - 设置-模型页文案与凭证保存提示 (Priority: P2)

设置-模型页准确描述当前能力；连续保存凭证不会叠加重复提示。

**Why this priority**: 003 两个 LOW（过时文案、重复 toast），影响设置可信度与反馈清晰度；不阻断功能。

**Independent Test**: 打开设置-模型页查看说明；连续两次保存凭证，观察提示数量。

**Acceptance Scenarios**:

1. **Given** 设置-模型页，**When** 查看说明，**Then** 不再包含「后续提供」式过时表述，准确描述当前管理能力。
2. **Given** 已保存一次凭证，**When** 立即保存第二条，**Then** 相同文案提示仅保留一条（不叠加）。

---

### User Story 3 - 预览窄档信息可达与图片证据可辨识 (Priority: P3)

1024 展开文件面板时，预览头被响应式隐藏的体积/修改时间仍可通过悬停获取；图片预览的验收 fixture 可辨识。

**Why this priority**: 004 两个 LOW；属可用性与证据质量，不影响主流程。

**Independent Test**: 1024 展开文件面板 → 悬停预览头读取完整信息；打开图片预览查看 fixture 图。

**Acceptance Scenarios**:

1. **Given** 1024 窗口且文件面板展开，**When** 悬停预览头，**Then** 原生提示含体积与修改时间完整信息；>560px 时头部 meta 照常显示（容器恰为 560px 属隐藏档，与 005 基线一致）。
2. **Given** 图片预览，**When** 打开 fixture 图片，**Then** 图像可辨识（非 1×1 空白），既有尺寸断言仍成立。
3. **Given** 1280 常规预览，**When** 查看，**Then** 布局与信息展示与 005 基线一致（无回归；预览列恰 560px 时 meta 隐藏属基线行为）。

---

### Edge Cases

- 模型目录加载失败/为空：选择器显示可读回退（id/占位），不空白、不报错、不显示组合标识。
- 提示文本超长（长 id/名称）：居中提示不换行溢出；窄窗（960）保持可读。
- 连续保存同一凭证：同文案提示合并；不同文案提示不互相吞没。
- 旧 1×1 历史截图不重拍；新 fixture 下既有图片断言（naturalWidth>0）保持通过。
- 窄档 ≤560px（含恰 560px 边界）：meta 隐藏但原生提示可取；>560px 恢复显示。
- 目录加载完成后选择器从回退切换到展示名，不产生布局跳动或报错。

## Requirements *(mandatory)*

### Functional Requirements（本地编号 LOCAL-DEBT-*）

- **LOCAL-DEBT-001**：系统 MUST 将模型/Agent 切换系统提示渲染为居中样式：两侧 1px 分隔细线、次要色小号文字（源：003 UX backlog #2，MEDIUM）。
- **LOCAL-DEBT-002**：模型目录未加载完成时，模型选择器 MUST 显示可读回退（模型 id，无 provider 前缀；不用占位/骨架），MUST NOT 显示 `providerID::id` 组合形式；加载完成后 MUST 显示模型展示名（源：003 #4，LOW）。
- **LOCAL-DEBT-003**：设置-模型页说明 MUST 准确描述当前能力，不得包含「模型列表与默认模型在后续提供」等过时表述（源：003 #5，LOW）。
- **LOCAL-DEBT-004**：相同文案的凭证保存提示 MUST 合并为单条（合并键 = 固定命名空间 + 提示文案，含跨 provider 同名文案）；不同文案提示 MUST 互不吞没（源：003 #7，LOW）。
- **LOCAL-DEBT-005**：文件预览头在窄档（≤560px，含恰 560px 边界）隐藏体积/修改时间 meta 时，MUST 通过原生悬停提示提供「体积 · 修改时间」完整信息；>560px MUST 照常显示（源：004 #2，LOW；O1 裁决 a，2026-12-03）。
- **LOCAL-DEBT-006**：E2E 图片预览 fixture MUST 使用 32×32 不透明确定性彩色 PNG（非 1×1 透明图），且既有 `naturalWidth>0` 断言不得削弱（源：004 #4，LOW）。

### 受影响既有全局契约（仅引用，状态不变）

- FR-014（模型配置/凭证）、FR-015（会话级模型与 Agent 切换）、FR-017（用量展示）：本特性修复其展示层质量问题，不改变契约与状态（已交付）。
- FR-016（文件预览）、FR-037（005 四栏/预览布局契约）：本特性仅增强窄档信息可达与证据可读性，不改变响应式策略。
- 来源证据：`.sdd/features/003-model-and-usage/acceptance/ux-review.md`、`.sdd/features/004-workspace-file-panel/acceptance/ux-review.md`；关闭项见 `.sdd/features/006-ux-debt-polish/design-decisions.md` §三。

### 明确关闭项（不实现，记录理由）

- 003#1/#3 头部徽标重叠/无间距：005 T008 已移除 ChatHeader，问题不存在。
- 003#6 冷启动提示回退 id：设计允许回退，跨层缓存展示名收益低。
- 004#1 双复制按钮同图标：005 Q6 已改为单复制路径（相对路径仅右键菜单）。
- 004#3 长 MIME 省略：MIME 已移至正文 details 且可换行。
- 004#5 截图 tooltip 入镜：历史证据流程项；005 起截图已规范，无产品变更。

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **LOCAL-DEBT-SC-001**：1280 与 1024 真实 Electron 中，切换提示视觉为居中 + 两侧细线可见；0 溢出/重叠；提示文本对比度 ≥4.5:1（截图 + 计算样式/对比度断言）。
- **LOCAL-DEBT-SC-002**：目录未加载态选择器文本不含「::」；加载完成态显示模型名；两态均有自动化断言。
- **LOCAL-DEBT-SC-003**：设置-模型页说明 0 处过时表述；连续两次保存凭证同文案提示 = 1 条。
- **LOCAL-DEBT-SC-004**：1024 展开文件面板时预览头原生提示含体积与修改时间；图片 fixture 可辨识且既有断言全绿。
- **LOCAL-DEBT-SC-005**：003/004 历史证据文件 0 改动（差异比对）；6 个关闭项均有理由记录且无对应任务。

## Assumptions

- 003/004 已交付行为除本清单外不变；无 IPC/主进程/共享契约变更。
- 005 中性极简视觉为唯一视觉真源；本次不引入新设计语言。
- 历史验收证据不可改写；新证据只落 `.sdd/features/006-ux-debt-polish/acceptance/`。
- 模型目录加载可能失败/缓慢，id 回退为可接受形态（003#6 保持关闭）。
- 验收窗口覆盖 1280/1024/960；预计无需 1920 宽度例外。
