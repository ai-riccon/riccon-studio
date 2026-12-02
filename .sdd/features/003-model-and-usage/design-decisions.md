# 003-model-and-usage — Grilling 设计决策（门①材料）

- 日期：2026-12-02；方式：grilling 3 轮 15 问，用户逐轮「全按推荐」确认
- 需求来源：`.sdd/requirements.md` FR-014 / FR-015 / FR-017（SC-007）
- 事实依据：`.sdd/features/003-model-and-usage/sdk-facts.md`（@opencode/client 2.4.3 核查，142 行）

## 一、已确认决策（15 项）

### 配置入口与持久化（R1-①、R2-⑥、R3-⑪）

| # | 决策 | 依据 |
|---|---|---|
| 1 | 002 设置抽屉新增「模型」页签（与引擎/更新/隐私/权限规则/关于并列）；页签内「Provider 与凭证」+「模型列表」两块 | 002 设置抽屉为既有低频配置载体；Qoder Desktop 参照 |
| 2 | 模型配置全局共享（应用级），不按工作空间隔离 | 引擎单实例、credential 为引擎级资源；001 设置均应用级 |
| 3 | 「Provider 与凭证」以 provider/integration 为行：名称、认证状态徽标、认证方式、已存凭证（label+激活态，脱敏）、新增/激活/删除操作 | 认证状态与 methods 在 integration 层（sdk-facts §B）；多凭证 activate 语义行内切换 |
| 4 | provider 全量展示，四类状态：免认证（本地/自定义）、已连接、需认证、已禁用；禁用项可查看不可操作 | FR-014「动态展示 provider 列表（含认证状态）」 |

### 凭证与 OAuth（R3-⑩、R3-⑫）

| # | 决策 | 依据 |
|---|---|---|
| 5 | 凭证新增走 `integration.connect.key/external`；OAuth 走 `integration.oauth.connect → status 轮询 → complete(code?)/cancel` 完整向导（Modal：说明+打开浏览器+轮询+粘贴 code+取消/超时） | sdk-facts §A；FR-014 要求三类新增；credential.create 的 oauth 分支需自带 token，产品 UI 不可用 |
| 6 | credential/integration 调用全部留在 main；renderer 仅收脱敏视图（label/激活态/状态徽标），密钥明文不出 main | `credential.list` 返回明文 secret（sdk-facts §A 安全事实）；NFR-003、002「headers 不出 main」 |

### 默认模型与会话创建（R1-②、R2-⑦、R2-⑧、R3-⑭）

| # | 决策 | 依据 |
|---|---|---|
| 7 | 客户端本地 settings 存 `defaultModel: {providerID, id}`；新建会话时作为 `session.create` 参数传入；设置修改只影响之后的新会话 | config 除 shell 外只读，引擎默认模型来自 opencode.json（sdk-facts §G） |
| 8 | 只做默认模型，不做默认 Agent（agent 由引擎默认，会话内可切换） | Q2 用户确认 |
| 9 | 默认模型下拉全量列出所有模型；未认证 provider 的模型置灰不可选并提示；禁用 provider 模型同样置灰 | Q7/Q12；FR-014 展示与认证分离 |
| 10 | 无活跃会话时 Composer 显示默认模型；可临时切换，仅用于本次 create 参数，不写回默认设置 | Q8 |
| 11 | 模型变体（variant）不纳入 003：选择/切换只到 model 级，不传 variant | FR 未提；范围控制（sdk-facts §C/E） |

### 会话级切换（R1-③、R1-④、R3-⑮）

| # | 决策 | 依据 |
|---|---|---|
| 12 | Composer 工具栏模型/Agent 两下拉（模型按 provider 分组、显示上下文/价格）；会话头部只读徽标同源显示 | FR-015；002 门②预留「Composer 不做模型切换（003 引入）」 |
| 13 | 生成中禁用切换（提示「生成中」），完成/中断/失败后恢复；切换只影响后续消息，不回溯 | 002 chat store 已有 busy 态；FR-015「影响后续消息」 |
| 14 | `model-switched`/`agent-switched` 消息渲染为居中细线系统提示（「已切换模型至 X」/「已切换 Agent 至 Y」），随消息流展示 | sdk-facts §E（切换产生消息）；002 现为空 system 占位需美化 |

### 用量展示（R1-⑤、R3-⑬）

| # | 决策 | 依据 |
|---|---|---|
| 15a | 右栏上下文面板「会话概览」新增用量卡：会话累计 cost + tokens 分项（input/output/reasoning/cache read/write），随 `session.usage.updated` 实时更新、快照兜底 | FR-017；002 右栏职责（FR-034）；sdk-facts §F |
| 15b | assistant 消息底部次要小字：该消息 input/output/reasoning + cost | FR-017「消息级用量可见」 |
| 15c | 币种直接显示 USD（小额 4 位小数），不做汇率换算；tokens 千分位 | 引擎原生口径（MoneyUSD / USD per 1M tokens），无汇率数据源 |

## 二、明确不做（范围边界）

- 模型变体（variant）/推理档位选择
- 默认 Agent 设置（仅会话内切换）
- 汇率换算 / CNY 显示
- 真实第三方 OAuth 的 E2E（以集成测试 + mock 响应覆盖状态机）
- provider 的创建/编辑（自定义 provider 只能改 opencode.json，SDK 无 provider 写 API）
- 全局/跨会话用量统计页（`session.stats` 属后续特性）
- 工作空间级模型隔离

## 三、E2E 验收口径（R2-⑨）

- 覆盖：设置页签渲染、credential 新增/激活/删除（真实引擎 + 无害值）、默认模型持久化（重启保持）、会话内模型/Agent 切换（头部与 Composer 同步、后续消息生效）、切换系统提示、用量出现与更新
- 不覆盖：真实第三方 OAuth 授权（无真实账号）；向导状态机以集成测试 + mock 响应验证
- 具体 E2E 凭证 provider 选择在 spec/research 阶段固化（候选：具有 key method 的 integration；mock provider 免认证不干扰）

## 四、开放项（spec/plan 阶段定，不改变上述决策）

1. IPC 通道命名与契约形状（model/provider/credential/agent/settings 扩展；沿用 002 通道常量断言）
2. 集成测试如何 mock `integration.oauth.*`（main 端适配层注入 vs 真实引擎桩）
3. 设置页签内布局细节（Provider 行展开形态、凭证表单字段渲染：FormField 形状）
4. 用量卡与消息小字的视觉细节（沿用 002 暖纸 tokens）
5. 事件映射扩展范围：`session.model.selected`/`agent.selected`/`usage.updated` 从 002 的 KNOWN_IGNORED 转为正式映射；`step.ended` 补 cost/tokens
6. 失败与回滚语义（切换失败、模型列表拉取失败、凭证验证失败的提示口径）
