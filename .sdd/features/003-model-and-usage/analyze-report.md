# Analyze Report — 003-model-and-usage（G3）

- 日期：2026-12-02；角色：spec-lead；模式：只读分析 + 回源修复（R-GAT-04）
- 输入：spec（Clarifications 5）/ plan / research / data-model / contracts / quickstart / tasks（36）/ checklists（requirements 17/17、model-usage 47/47）/ 宪法 v1.0.0
- 结论：**0 CRITICAL / 0 HIGH**（2 MEDIUM + 2 LOW 已当场回源修复，修复后复检通过）

## 1. 发现与处置

| ID | 类别 | 严重度 | 位置 | 摘要 | 处置 |
|---|---|---|---|---|---|
| F1 | Inconsistency | MEDIUM | spec Key Entities / tasks T026 / data-model | `ModelSwitchNotice` 被 spec 与 T026 引用，但 data-model 未定义实体 | **已修复**：data-model 新增 §ModelSwitchNotice（sessionID/messageID/kind/target） |
| F2 | Coverage | MEDIUM | spec SC-007 / tasks T032 | SC-007 的量化性能目标（页签 ≤2s、切换 ≤1s、用量 ≤500ms）无明确测量任务 | **已修复**：T032 增性能测量断言与原始耗时记录要求 |
| F3 | Coverage | LOW | tasks Field Coverage 表 | `UsageEvent.sessionID`、`FormFieldView.*`、`ModelSwitchNotice.*` 未列入覆盖表 | **已修复**：表补 3 行 |
| F4 | Ambiguity | LOW | contracts/ipc-contract.md | `createCredential`/`oauthConnect` 的 providerID→integrationID 解析责任未写明 | **已修复**：契约注明 main 解析、renderer 保持 providerID 语义 |

修复归属：F1/F4 → plan 产物（data-model/contracts）；F2/F3 → tasks。均未触碰 spec/事实源语义（FR/SC 不变），无需重跑全量分析。

## 2. 覆盖表（FR / SC → 任务）

| Requirement | Has Task? | Task IDs | Notes |
|---|---|---|---|
| FR-014（模型配置） | ✅ | T001–T010, T015–T019, T021 | Setup/Foundational 契约与网关 + US1 页签/凭证/向导 + 默认模型接线 |
| FR-015（切换/默认模型） | ✅ | T001, T003, T011–T013, T020–T028 | 网关切换 + 事件映射 + US2/US3 交互与失败路径 |
| FR-017（用量） | ✅ | T001, T012, T013, T029–T031 | 事件映射 + US4 用量卡/消息级 |
| SC-007（验收） | ✅ | T019, T023, T027, T031, T032, T035 | E2E 片段 + 全场景 + 性能测量 + quickstart 证据 |
| US1–US4 独立测试 | ✅ | T019 / T023 / T027+T028 / T031 | 每故事含独立 E2E 片段 |

## 3. 约束字段覆盖（摘要）

| Field | Canonical | Implementing Tasks | 备注 |
|---|---|---|---|
| `ProviderView.status/activation/integrationID/methods/credentials` | data-model §ProviderView | T006, T015 | 四态推导 + 脱敏 |
| `CredentialView.*` | data-model §CredentialView | T006, T008, T015, T016 | secret 无字段（脱敏） |
| `ModelView.*` / `ModelCostView.*` | data-model §ModelView | T007, T020 | cost USD/1M |
| `AgentView.mode/hidden` | data-model §AgentView | T007, T024 | 过滤规则 |
| `OAuthAttemptView.*` / `OAuthStatusView.status` | data-model §OAuthAttemptView | T009, T017 | 状态机全路径 |
| `DefaultModelSetting.defaultModel` | data-model §DefaultModelSetting | T002, T005, T021, T022 | normalize null |
| `TokenUsageView.*` / `UsageEvent.cost/tokens/sessionID` | data-model §用量 | T001, T012, T013, T029 | 事件覆盖+快照 |
| `MessageView.cost/tokens` / `StepEvent.cost/tokens` | data-model §用量/§会话与事件扩展 | T001, T012, T030 | 消息级 |
| `SessionEventKind/model/agent`、`SessionView.model/agent` | data-model §会话与事件扩展 | T001, T011–T013, T025 | durable 状态 |
| `ModelSwitchNotice.*` | data-model §ModelSwitchNotice | T011, T026 | 修复后补齐 |
| IPC 输入（CreateCredential/ChatSwitch*/OAuth*） | data-model §IPC 请求输入 | T003, T008, T009, T011, T016, T017, T024 | 校验规则在 data-model §校验 |
| 常量（OAUTH_*/COST_*） | data-model §常量 | T001, T009, T029 | — |

机械自检：tasks 中 `§Entity.field` 引用 31 个，全部在 data-model 可解析（修复后复检 NONE missing）。

## 4. 宪法对齐

| 原则 | 结论 | 证据 |
|---|---|---|
| I 证据驱动 | PASS | 任务含验证命令/测试路径；T035 证据落盘；终局 auditor 独立执行 |
| II 单一事实源 | PASS | spec 引用 .sdd FR-014/015/017、SC-007；未新增占用编号；G2 补强已回写变更记录 |
| III 门与独立审计 | PASS | 门②已批准；converge/验收由 spec-auditor 执行 |
| IV 分层测试与闭包 | PASS | tasks 声明批次 L1+L2、终局 L3+L5；T034 002 全量 E2E 回归（横切闭包） |
| V 真实环境验收 | PASS | T019/T032 真实 Electron + 真实引擎；mock 仅对话类；OAuth 真实第三方例外已批准 |
| VI 反脆弱 | PASS | 无硬编码计数断言；失败路径独立测试（T028） |
| VII UX/性能 | PASS | T032 三档截图 + 性能测量；T033 状态覆盖 |
| VIII YAGNI | PASS | 不做 variant/默认 Agent/汇率/统计页 |
| IX 上游绑定 | PASS | T006–T009 全 SDK 薄封装，不写 provider 配置 |
| 安全条款 | PASS | T010 脱敏断言（IPC 序列化不含密钥）；凭证 main-only |

## 5. 未映射任务

无。Polish（T033–T036）映射 SC-007 证据与宪法 IV/VII 要求。

## 6. Metrics

- Total Requirements：3 FR（FR-014/015/017）+ 1 SC（SC-007）+ 4 US
- Total Tasks：36（Setup 4 / Foundational 10 / US1 5 / US2 4 / US3 5 / US4 3 / Polish 5）
- Coverage：100%（全部 FR/SC 有 ≥1 任务）
- Ambiguity Count：0（F4 已修）
- Duplication Count：0
- Critical / High：0 / 0

## 7. Next Actions

- **可进入 `/speckit-implement`**（0 CRITICAL / 0 HIGH）。
- 首批（B1=T001–T004）前：spec-builder 需在真实引擎核对 OAuth `complete` 的凭证落地行为（research R2 已标注不确定性）；如与适配层假设不符，在批次报告登记并调整 main 适配层（不改变 IPC 语义）。
- 未决风险延续至实现期：credential E2E 的 integration key method 可用性（Q9 降级口径已批准）。

## Addendum（2026-12-02 交付后）

- 任务总数由分析时的 36 增至交付时 50：T037/T038（实现期 E2E flake 根因修复）、T047（converge R2 PII/XDG 隔离）、T048（冷隔离 models.dev seed 稳定）、T049/T050（converge R3/R4 默认模型显示与截断/UX）。分析基线仍为 0C/0H；新增任务由 converge-report 与批次报告承载。
