# Feature Specification: 模型配置与用量（Model Configuration & Usage）

**Feature Branch**: `003-model-and-usage`

**Created**: 2026-12-02

**Status**: Draft

**Input**: 用户描述: "设置页模型配置（provider 列表与认证状态、key/oauth/external 凭证的新增/激活/删除、模型列表与默认模型）+ 会话级模型/Agent 切换（Composer 下拉 + 会话头部显示，影响后续消息）+ 用量展示（会话级 cost/tokens 汇总实时更新、消息级用量可见）"

**事实源引用**: `.sdd/requirements.md` FR-014、FR-015、FR-017、SC-007、NFR-003、NFR-007、NFR-008、NFR-011；`.sdd/features/003-model-and-usage/design-decisions.md`（grilling 15 项已确认决策）与 `sdk-facts.md`（@opencode/client 2.4.3 核查）；`.sdd/architecture.md` §模块划分（main/settings、renderer/settings、renderer/sessions、renderer/context-panel、packages/shared）；002 spec 的会话/事件基线（`specs/002-workspace-chat-core/spec.md`）。

## Clarifications

### Session 2026-12-02

- Q: provider 的认证状态如何从引擎数据推导为界面四态？ → A: 免认证 = ProviderInfo 无 integrationID（本地/自定义）；已禁用 = activation=disabled（优先于认证状态）；已连接 = 关联 integration 的 connections 中存在无 needs_auth 状态的连接（env 就绪或已激活凭证）；需认证 = 有 integrationID 但无就绪连接。provider.updated/integration.updated/credential.updated 事件驱动刷新，打开页签时全量拉取。（依据：sdk-facts §B；FR-014）
- Q: OAuth 向导的并发、取消、超时与应用重启语义？ → A: 同一时刻仅允许一个进行中的授权 attempt；关闭向导/点击取消即 cancel；attempt 过期显示「已过期，可重试」；应用重启视为放弃未完成 attempt（不持久化 attemptID），重新发起。mode=code 提供 code 输入提交 complete，mode=auto 仅轮询 status；授权完成后自动创建并激活凭证（默认 label=provider 名+时间）。（依据：sdk-facts §A；grilling Q10）
- Q: 客户端默认模型与引擎默认的优先级？默认模型失效时怎么办？ → A: 新建会话优先使用客户端默认模型；未设置或该模型在最新列表中不可用（删除/禁用/provider 未认证）时不传 model，由引擎回退其默认（opencode.json model → 首个可用 chat 模型），并提示一次「默认模型不可用，已使用引擎默认」；设置保留原选择并标记不可用。默认模型为应用级、跨工作空间。（依据：sdk-facts §G；grilling Q2/Q6/Q7）
- Q: 切换模型/Agent 失败与竞态如何处理？ → A: 生成中 UI 禁用切换；切换请求失败（引擎错误/会话已删除）时 UI 回滚为切换前值并给出可读错误，不写入本地状态；切换成功以引擎 durable 状态与 model/agent selected 事件/会话快照为准，界面不做乐观持久化；重新打开/重启以引擎值为准。（依据：sdk-facts §E；grilling Q4/Q15）
- Q: 用量从事件到界面的收敛规则与显示精度？ → A: 会话累计以引擎 SessionInfo.cost/tokens 为最终事实，session.usage.updated 事件直接覆盖显示值（不做本地累加）；断线/丢事件由快照刷新校正，数值不出现本地回退；消息级用量取消息自身 cost/tokens，无值不显示该行。显示：cost 固定 4 位小数 USD，tokens 千分位整数，分项（input/output/reasoning/cache read/write）按引擎原值，缺省显示 0 或不显示。（依据：sdk-facts §F；grilling Q5/Q13）

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Provider 与凭证管理 (Priority: P1)

用户在「设置 → 模型」页签查看全部 provider 及其认证状态（免认证/已连接/需认证/已禁用），对需要认证的 provider 新增凭证（API Key 表单、OAuth 授权向导或外部凭证登记）、激活已有凭证、删除凭证；界面中凭证值始终脱敏。

**Why this priority**: 没有凭证配置，游客无法使用自有 Key 对话——这是 FR-014 的核心价值，也是本特性其余用户故事的前提。

**Independent Test**: 打开设置模型页签 → 对需认证 provider 新增 Key 凭证 → 状态变为已连接且模型可选 → 删除凭证后回到需认证。

**Acceptance Scenarios**:

1. **Given** 设置模型页签打开，**When** 列表加载完成，**Then** 显示全部 provider 与四类状态徽标（免认证/已连接/需认证/已禁用）；已禁用 provider 可查看但不可操作
2. **Given** 需认证 provider（Key 类型），**When** 提交合法 Key，**Then** 凭证创建并自动激活，provider 状态变为已连接，其模型变为可选；空值/非法值不提交并显示表单错误
3. **Given** 需认证 provider（OAuth 类型），**When** 点击「授权」，**Then** 向导展示说明与打开浏览器入口并轮询授权状态；完成后状态变为已连接；取消/过期/失败后回到未授权且无残留半配置
4. **Given** 需认证 provider（External 类型），**When** 登记外部凭证引用，**Then** 该凭证出现在列表并可激活；状态反映引擎返回的连接结果
5. **Given** provider 下已有多条凭证，**When** 激活其中一条，**Then** 仅该条为激活态并对其后的会话生效
6. **Given** 一条凭证，**When** 删除，**Then** 列表即时移除；若为唯一凭证，provider 回到需认证状态

---

### User Story 2 - 默认模型与新会话 (Priority: P1)

用户在模型列表中选择默认模型（全量列出，未认证 provider 的模型置灰并提示先配置凭证）；新建会话按默认模型创建；应用重启后默认保持；无活跃会话时 Composer 显示默认模型且可临时切换（仅用于本次新建，不写回默认）。

**Why this priority**: 让「配置一次、开箱即用」成立——每次新建会话不必重选模型；与 US1 共同构成 FR-014 闭环。

**Independent Test**: 设置默认模型 → 新建会话验证模型 → 重启应用验证默认保持 → 在无会话状态临时改选并新建，验证不写回。

**Acceptance Scenarios**:

1. **Given** 模型列表已加载，**When** 设置默认模型，**Then** 该项标记为默认；重启应用后仍为默认
2. **Given** 已设默认模型，**When** 新建会话，**Then** 会话以该模型创建，Composer 与头部显示一致
3. **Given** 未设默认模型，**When** 新建会话，**Then** 使用引擎默认模型（首个可用 chat 模型），界面显示实际使用值
4. **Given** 无活跃会话，**When** 临时切换 Composer 模型并新建会话，**Then** 新会话使用该临时选择；默认设置未被修改
5. **Given** 模型列表，**When** 查看未认证或已禁用 provider 的模型，**Then** 置灰不可选并提示原因（配置凭证/已禁用）

---

### User Story 3 - 会话内模型/Agent 切换 (Priority: P1)

用户在 Composer 工具栏切换模型（按 provider 分组展示）与 Agent；会话头部徽标同步显示当前模型与 Agent；切换仅影响后续消息；生成进行中不可切换；历史中出现「已切换模型/Agent」系统提示。

**Why this priority**: FR-015 的核心交互——不同任务用不同模型/Agent，是日常使用频率最高的模型能力。

**Independent Test**: 在会话中切换模型 → 验证头部同步与系统提示 → 发送消息验证生效 → 重启后验证持久化；生成中尝试切换验证禁用。

**Acceptance Scenarios**:

1. **Given** 已选中会话，**When** 选择另一模型，**Then** Composer 与会话头部同步更新，历史中出现「已切换模型至 X」系统提示
2. **Given** 已切换模型，**When** 发送新消息，**Then** 该消息按新模型执行（模型标识/用量可验证）
3. **Given** 生成进行中，**When** 打开模型或 Agent 选择器，**Then** 不可切换并提示「生成中」；生成结束/中断/失败后恢复
4. **Given** 切换 Agent，**When** 发送新消息，**Then** 后续消息按新 Agent 执行，历史提示「已切换 Agent 至 Y」
5. **Given** 切换后重新打开会话或重启应用，**When** 查看，**Then** 模型/Agent 为切换后的持久值

---

### User Story 4 - 用量展示 (Priority: P2)

用户在同一会话中看到累计 cost 与 tokens（input/output/reasoning/cache 读写）随生成实时更新（右栏会话概览用量卡）；每条 assistant 消息底部显示该消息用量与 cost。

**Why this priority**: FR-017 的可见性价值——成本意识与模型对比；展示层能力，不阻塞配置与切换闭环。

**Independent Test**: 发送消息 → 用量卡数值增长 → 消息底部出现该消息用量 → 重开会话验证累计一致。

**Acceptance Scenarios**:

1. **Given** 会话进行对话，**When** 生成推进/完成，**Then** 右栏用量卡的 cost 与 tokens 分项随事件更新
2. **Given** 一条 assistant 消息，**When** 查看消息，**Then** 底部次要行显示该消息 tokens（input/output/reasoning）与 cost
3. **Given** 重新打开会话或重启应用，**When** 查看用量卡，**Then** 与会话累计值一致（快照兜底）
4. **Given** 新会话尚无用量，**When** 查看用量卡，**Then** 显示 0 值空态而非错误

---

### Edge Cases

- 默认模型不可用（被删除/禁用/provider 未认证）→ 新建会话回退引擎默认模型并提示一次；设置页保留原选择并标记不可用
- 工作空间切换 → 模型/凭证配置与默认模型为应用级、跨空间生效；会话的模型/Agent 为会话级、按会话隔离（切换某会话不影响其他会话）
- OAuth 授权期间应用退出 → 未完成 attempt 视为放弃；重启后 provider 保持需认证，可重新发起授权
- 全部 provider 均未认证/无可用模型 → 新建会话与发送须给出可操作提示（引导配置凭证），不出现静默失败
- 当前会话使用的凭证被删除/失效 → 后续发送给出可读错误并引导重新配置；历史消息不受影响
- provider/模型/Agent 列表拉取失败或引擎不可用 → 设置页与选择器显示错误态与重试，不白屏
- OAuth 授权取消/超时/失败 → 向导可重试，provider 保持需认证，无残留凭证
- 生成中切换模型/Agent → 阻止并提示；不产生切换事件
- 多凭证激活切换 → 仅影响之后的会话/切换，不回溯历史消息
- 模型被引擎标记 deprecated/disabled → 列表标记状态；不可选时置灰并提示
- 引擎重启 → 凭证（引擎侧）与默认模型（客户端 settings）均保持
- 用量事件为瞬时事件（无重放）→ 断线/丢事件后以会话快照刷新收敛，不出现数值回退
- 会话累计用量跨模型切换继续累加（不按模型拆分）
- 极长模型名/价格文本 → 截断 + tooltip，不撑破 Composer/设置行

## Requirements *(mandatory)*

### Functional Requirements

- **FR-014**（引用 .sdd FR-014）: 设置页 MUST 新增「模型」页签：动态展示全部 provider（含认证状态：免认证/已连接/需认证/已禁用，禁用项只读）；按 key/oauth/external 类型新增凭证（OAuth MUST 为引导式向导：打开浏览器→轮询状态→粘贴 code（如需）→完成/取消/超时），并支持激活与删除；认证方式为 command/env 的类型 MUST 仅展示状态与方式说明，不提供新增操作（本特性范围外）；凭证值 MUST 仅保存在应用受保护内部，任何界面只接收脱敏视图（label/状态/激活态）；模型列表 MUST 展示能力（tools/输入输出模态）、上下文窗口与价格（USD/百万 tokens），并支持设置默认模型
- **FR-015**（引用 .sdd FR-015）: 会话内 MUST 可切换模型与 Agent（Composer 工具栏下拉，模型按 provider 分组；Agent 下拉 MUST 排除 subagent 与 hidden 项；会话头部徽标同源显示）；切换 MUST 持久化到会话并仅影响后续消息；生成中 MUST 禁止切换并提示；切换 MUST 在消息流中产生系统提示；默认模型 MUST 持久化于应用本地设置，新建会话作为创建参数传入（无活跃会话时的临时选择仅用于本次创建，不写回）；默认模型在最新列表中不可用时 MUST 回退引擎默认并提示一次；未认证/禁用 provider 的模型 MUST 置灰不可选
- **FR-017**（引用 .sdd FR-017）: 右栏「会话概览」MUST 展示会话累计 cost 与 tokens 分项（input/output/reasoning/cache read/write），随用量事件实时更新并以会话快照兜底；每条 assistant 消息 MUST 可见该消息的 tokens 与 cost（底部次要展示）；金额 MUST 按引擎原生币种（USD）显示，小额保留 4 位小数，不做汇率换算

### Key Entities

- **Provider**: 模型提供方（id、名称、认证状态、启用状态、关联认证方式与模型集合；状态由引擎聚合）
- **Credential**: 已存凭证（id、所属 provider、label、类型 key/oauth/external、激活态；**密钥值仅主进程可见**）
- **Model**: 可选模型（id、providerID、名称、能力、上下文窗口、价格档位、状态/启用）
- **Agent**: 可选 Agent（id、名称、模式、是否隐藏）
- **DefaultModelSetting**: 客户端持久化的默认模型（providerID、模型 id）
- **Session**: 引擎侧会话（持久化的模型/Agent 选择；切换产生 model-switched/agent-switched 消息）
- **Usage**: 用量（token 分项、cost；会话累计与消息级两级）
- **ModelSwitchNotice**: 切换提示（模型/Agent 切换的系统消息，随消息流展示）

### UI/UX Baseline（沿用 002 视觉基线）

- 设置页签沿用 002 设置抽屉与暖纸浅色 tokens；Provider 行、凭证表单、模型列表、用量卡与消息小字均使用统一 tokens 与组件规范
- 模型/Agent 选择器位于 Composer 工具栏，会话头部徽标只读同步；状态齐全（loading/empty/error/disabled），不只依赖颜色表达状态

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-007**（引用 .sdd SC-007 细化）: 配置 provider Key（真实引擎 + 无害值）后模型可选并成功对话（100% 检查项）；会话内切换模型/Agent 后后续消息生效且重启保持（100%）；用量数值随对话更新且与会话累计一致（抽样 100%）；模型页签首载 ≤2s、切换请求往返 ≤1s、用量事件到右栏呈现 ≤500ms（本地引擎基线）
- 凭证管理：Key/OAuth（mock 状态机）/External 三类新增、激活、删除路径 100% 可完成；渲染层任何界面与 IPC 载荷 0 处出现密钥明文
- 默认模型：设置后重启应用保持；新建会话 100% 使用默认（或临时选择）模型；未认证模型 100% 置灰不可选
- 切换约束：生成中切换 100% 被阻止并提示；切换系统提示 100% 出现在消息流
- 用量展示：生成推进时用量卡在事件到达后即时更新；断线/丢事件后快照刷新 100% 收敛到引擎累计值

## Assumptions

- 凭证与连接状态由 opencode 引擎持久化（credential/integration 资源）；客户端不落盘任何密钥，默认模型存于应用既有的本地设置机制
- 模型配置为应用级全局，不按工作空间隔离；自定义 provider 的创建/编辑只能改 `opencode.json`（SDK 无 provider 写 API），本特性不提供 provider 编辑
- 模型变体（variant/推理档位）不在本特性范围；默认 Agent 设置不在本特性范围（仅会话内切换）
- OAuth 授权依赖真实第三方账号，E2E 不覆盖真实授权；向导状态机以集成测试 + mock 响应覆盖（首个授权跳转可人工验证）
- E2E 使用真实 Electron + 真实引擎；credential 路径使用具备 key 认证方式的 provider 与无害值；mock provider（免认证）继续用于对话类 E2E
- 用量金额按引擎原生 USD 展示，无汇率换算；全局/跨会话统计（session.stats）不在本特性范围
- 界面语言简体中文；沿用 002 的事件快照体系（SSE 无重放，瞬时用量事件靠快照兜底）
