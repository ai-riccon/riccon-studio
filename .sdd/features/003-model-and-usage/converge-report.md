# converge 审计报告：003-model-and-usage

- 审计会话：sessionId f3efd7d9-291b-5297-ac92-09ea4b91395a（轮次 R1，新开：lead 委派 converge + 终局验收）
- 执行 HEAD：`b32011ee849eacefccc6f3e9f91cb172b6c679f2`（开工时记录；结束复核一致：是，lead 审计窗口未提交）
- 分支：`003-model-and-usage`
- 任务范围：converge（本轮）｜终局全量 ｜ E2E 验收 ｜ process-audit/state-lint
- 委派 dispatch_path：MCP

## 1. converge 结果

- skill 真实执行：**是**（Skill 工具 `speckit-converge`；args 含 feature/round/head/输入清单；`.specify/extensions.yml` hooks 为空 → 记 no-op；`check-prerequisites -Json -RequireSpec -RequireTasks -IncludeTasks` 返回 FEATURE_DIR + AVAILABLE_DOCS 5 项）
- skill-runs 记录：`.sdd/state/skill-runs/003-model-and-usage.md` 本轮追加行（converge-R1）
- 终态：**Tasks appended（8 项：T039–T046）**；tasks.md 既有任务逐字节未变（仅追加 Phase 8 段）
- 按协议：存在差距 → 追加任务后停止，未进入 E2E/终局（待 lead 派修复批后接续本会话 re-converge）

### 复核方法与范围

- 无视 `[X]` 勾选与批次报告摘要，按行为复核当前代码（产品代码 HEAD b32011e）。
- 对照：spec（Clarifications 5 + US1–US4 AC + Edge Cases + FR-014/015/017 + SC-007）、plan/R1–R7、research、data-model（字段/状态机/校验）、contracts、quickstart、任务 T001–T038、宪法 MUST 原则、testing-standards。
- 关键域实测（代码阅读 + 契约/测试核对）：
  - **凭证脱敏**：`CredentialView` 无 value；`models:*` 10 通道响应在 L2 契约测试统一序列化断言不含 `sk-test-`/`refresh-secret`/`access-secret`/`"value"`（`apps/desktop/tests/integration/ipc-contract.test.ts:292-545`）；`credential.list` 明文仅 main 内使用（gateway/oauth），无日志落点。
  - **OAuth 状态机**：单并发（active 单例）、引擎 expires 与本地兜底取较早、cancel/过期/重启丢弃、complete/status=complete 后 `ensureCredential` 校验并激活（`main/models/oauth.ts`）；渲染端控制器轮询/退避/code/取消/重试（`OAuthWizard.tsx`）。
  - **默认模型回退**：`main/index.ts:351-381` 校验 `enabled`；不可用 → 不传 model + `defaultModelFallback=true`；`App.tsx:438-440` 一次性 warning；未设置默认不提示（与 data-model §默认模型解析一致）。
  - **切换语义**：`chat:switchModel/switchAgent` 目标校验（enabled / 非 subagent·hidden）；`switch-actions.ts` busy 防御 + 失败回滚（无乐观写）；成功后以 `session.model.selected/agent.selected` 事件 + 快照收敛；`gateway.ts` 映射切换消息为系统提示；生成中 `ModelSelect/AgentSelect` disabled + 「生成中，暂不可切换」。
  - **用量收敛**：`session.usage.updated` → UsageEvent（覆盖式）；`step.ended` cost/tokens 累积到消息；`message.updated`/快照水合校正；`UsageCard` USD 4 位 + 千分位；快照校正逻辑见 F2 差距。
  - **事件映射与 002 兼容**：usage/model/agent 自 KNOWN_IGNORED 移入正式映射；`provider/model/agent/integration/credential.updated` → `models:invalidate`；`step.ended` 补 cost/tokens；002 既有事件映射未改语义（全量 E2E 待修复批后执行）。
  - **B1 D3 allowlist**：`CHAT_SWITCH_CHANNELS_PENDING_T011` 全仓 grep 0 命中，契约测试恢复全量通道断言。
  - **B8–B10 修复性质**：`git diff fac0102..b32011e -- apps/desktop/src packages/shared/src` 为空；T037/T038 仅改 `e2e/us8-models-usage.spec.ts`（mock 队列 reset + 结果导向断言）→ 确为测试问题，非产品缺陷。

### 发现明细

| # | severity | 发现 | 证据（文件:行 / 命令输出） | 追加任务 |
|---|---|---|---|---|
| F1 | HIGH | 模型列表未展示输入/输出模态，违反 FR-014「模型列表 MUST 展示能力（tools/输入输出模态）」 | `apps/desktop/src/renderer/models/ModelList.tsx:211-218` 仅 tools/上下文/价格；`grep -rn "inputModalities\|outputModalities" apps/desktop/src/renderer` 仅 shared 类型定义，renderer 0 消费 | T039 |
| F2 | MEDIUM | 用量快照校正仅比较 cost；零成本模型（003 E2E mock 基线 cost=0）下丢事件后 tokens 不会以快照收敛，违反 SC-007「断线/丢事件后快照刷新 100% 收敛到引擎累计值」 | `UsageCard.tsx:48-63`（`snapshot.cost > live.cost` 才用快照）；`events/apply.ts:313-330` live usage 跨快照保留（仅删除会话时清理） | T040 |
| F3 | MEDIUM | 默认模型不可用时设置页未「保留原选择并标记不可用」（Clarifications 3 / Edge） | `ModelList.tsx:86-91` 仅对列表内条目判 isDefault；配置值不在列表时无提示/占位；`ModelsSection.tsx:124-140` 仅读取 | T041 |
| F4 | MEDIUM | 全部 provider 未认证/无可用模型时，发送失败仅显示通用「发送消息失败」，无引导配置凭证的可操作提示（spec Edge） | `main/chat/gateway.ts:235-249` 无 400/no-model 映射；`composer-state.ts:180-200` 错误透传；renderer 无「无可用模型」检查（grep 0 命中） | T042 |
| F5 | LOW | OAuth connect 未应用「默认 label=provider 名+时间」（Clarifications 2）；key/external 已实现 | `main/models/oauth.ts:204-212` 仅显式 label 时才传；对照 `gateway.ts:532/585` | T043 |
| F6 | LOW | 切换系统提示使用模型/Agent id，而非 data-model §ModelSwitchNotice.target 定义的展示名 | `main/chat/gateway.ts:546-558`（`message.model.id` / `message.agent`） | T044 |
| F7 | LOW | 003 文案未完全集中（T033 声明与现状不符）：OAuthWizard 全量硬编码（zhCN.oauth 已存在但未引用）、ModelList 状态标签/「重试」硬编码、App fallback 提示内联、凭证类型英文原值直出 | `renderer/models/OAuthWizard.tsx`（27 处中文/文案硬编码）；`ModelList.tsx:93-97,144`；`App.tsx:439`；`ProviderRow.tsx:176-178` | T045 |
| F8 | LOW | 极长模型名/价格无截断+tooltip（spec Edge「截断 + tooltip，不撑破 Composer/设置行」） | `ChatHeader.tsx:72-80` 徽标无 title/样式类（styles.css 无 `ric-chat-header__badge*`）；`ModelList.tsx:195-200` 名称无 ellipsis/title | T046 |

### 严重度与阻断

- CRITICAL：0（未发现宪法 MUST 违反；安全条款/证据条款满足）
- HIGH：1（F1）｜MEDIUM：3（F2/F3/F4）｜LOW：4（F5/F6/F7/F8）
- 结论：未 Converged，追加 T039–T046（按 CRITICAL/HIGH 优先排序；无可删除/回退项）

### 审计观察（不构成追加任务，供 lead 决策）

1. **quickstart 命令不一致**：`specs/003-model-and-usage/quickstart.md:24` 写 `npm run probe`，仓库无该脚本（L4 探针为批次临时脚本/既有 e2e 启动探针）。属 plan 产物文档瑕疵，修正需 lead 决定（auditor 不改 spec/plan）。
2. **同规格疑点已接受**：无会话临时选择落在「新建会话」弹窗（`NoSessionModelPicker`）而非 Composer（B5 D2/D4 已由 lead 裁决接受），语义（仅本次创建、不写回）满足；本轮不重复计差。
3. **disabled provider 真实引擎覆盖**：隔离 E2E 环境当前无 disabled provider（B8 记录，仅单测覆盖）；验收轮将尝试以 `opencode.json` `disabled_providers` 取证，若引擎不支持则按「L1 证据 + 原因/风险」记录，不静默跳过。
4. **performance.json 两次测量差异解释**：B8 报告 689/608/37ms；当前 `performance.json` 713/560/34ms 系 B9/B10 Polish isolated 复跑重写（同一探针，不同轮次）。终局以全套 E2E 复测为准。
5. **current.json 结构**：存在重复顶层键（`head`/`baseline`/`sessions` 两组，JSON 解析取后者导致与实际状态不一致）；且审计期间该文件被 lead 更新为未提交状态（按约束 auditor 不提交、不修改）。写入 process-audit/state-lint 待办。

## 2. 终局全量回归（l3-evidence.md 摘要）

- **未执行**：本轮 converge 判定 Tasks appended，按协议停止返回；待修复批（T039–T046）完成后 re-converge，Converged 后在同一最终 HEAD 执行 L3→L4→L5 并产出 `l3-evidence.md`。

## 3. E2E 验收（acceptance/ 摘要）

- **未执行**（同上）。现有 `acceptance/` 为 B8 预审草稿（4 行粗矩阵 + 8 张截图 + performance.json），终局将由本轮验收替换/补充为逐检查点矩阵与 UX 评审。
- 计划：全套 E2E（001/002/003 共 29 用例）作为 L5a 一次执行；另以审计验收脚本（`.sdd/features/003-model-and-usage/converge-evidence/`，非产品测试代码）按 FR/SC 检查点真实操作取证截图（三档 + 关键状态），覆盖「切换后消息按新模型执行」「多凭证激活切换」「Key 后模型可选」等 us8 未断言项。

## 4. 证据路径

- 本报告：`.sdd/features/003-model-and-usage/converge-report.md`
- 追加任务：`specs/003-model-and-usage/tasks.md` §Phase 8（T039–T046）
- skill 执行台账：`.sdd/state/skill-runs/003-model-and-usage.md`（converge-R1 行）
- 待产出（修复批后）：`l3-evidence.md`、`acceptance/{acceptance-matrix.md,ux-review.md,screenshots/}`、`process-audit.md`

## 5. 自检

- 未修改产品代码/既有测试/spec/plan/数据模型/契约：是（仅 tasks.md 追加 + 本报告 + skill-runs 行）
- 未执行修复：是
- 结论均区分实测/推断：是（发现均附文件/行号或命令证据）
- 未夸大：是（B8–B10 测试侧修复、脱敏断言、状态机等均为代码/测试实读；E2E/L3 未执行明确标注）
- process-audit：本轮并入终局（未单独签署）；已记录 current.json 与文档观察
- final block：未进入（Tasks appended 停止）

---

# converge 审计报告 R2：003-model-and-usage

- 审计会话：sessionId f3efd7d9-291b-5297-ac92-09ea4b91395a（接续 R1；lead 派 B11/B12 修复后）
- 执行 HEAD：`97e687ed2eb39d57bb0c78c0b4219e30099bec7e`（开工记录；R2 复核期间 HEAD 未变）
- 分支：`003-model-and-usage`；dispatch_path：MCP
- 任务范围：converge R2 →（Converged 后）E2E 验收 → 终局 L3/L4/L5 → process-audit

## R2.1 修复对位复核（无视 [X]）

| R1 发现 | 修复位置（实测） | 复核结论 |
|---|---|---|
| F1 模型列表缺输入/输出模态（HIGH） | `renderer/models/ModelList.tsx:93-106`（`formatModalities` 中文映射/空值 null）、`:280-296`（输入/输出渲染）；`zh-CN.ts` modality 映射；`model-list.test.tsx` 11 tests | **已修复**（PASS） |
| F2 用量快照校正仅比较 cost（MEDIUM） | `UsageCard.tsx:48-78`（cost 相等时比较 tokens 总量，快照更高采用快照）；`usage-card.test.tsx` 新增 0-cost 快照校正/渲染 2 例 | **已修复**（PASS） |
| F3 默认模型不可用未标记（MEDIUM） | `ModelList.tsx:101-132`（deleted/disabled 两态 + message）、`:204-215` Alert 展示 `data-testid=default-model-unavailable`；测试覆盖 | **已修复**（PASS） |
| F4 无可用模型无可操作提示（MEDIUM） | `main/chat/gateway.ts:225-231`（`No model is available` → `MODEL_NOT_AVAILABLE` + action openSettings）；`renderer/models/model-guidance.ts`；App/ChatPane 引导提示；`model-guidance.test.ts` | **已修复**（PASS；凭证失效路径沿用 002 401/403 → openSettings，残余风险见 R2.3） |
| F5 OAuth 默认凭证标签（LOW） | `main/models/oauth.ts:205-216`（`label ?? defaultCredentialLabel(provider.name)`）；`oauth.test.ts` 新增默认/显式 label 用例 | **已修复**（PASS） |
| F6 切换提示使用 id（LOW） | `main/chat/gateway.ts:511-543`（model.list/agent.list 按需解析展示名，缺失回退 id）；`gateway.test.ts` +2；us8 US3 断言改为展示名 | **已修复**（PASS） |
| F7 文案未完全集中（LOW） | `OAuthWizard.tsx` 全量 zhCN；`ModelList` 状态/重试；`App.tsx` fallback；`ProviderRow` 凭证类型中文（credentialTypes）；`zh-CN.ts` 新增键 | **已修复**（T045 列明范围全部覆盖；残余非列明文案见 R2.3 观察） |
| F8 长名无截断+tooltip（LOW） | `styles.css` `.ric-truncate` + `.ric-chat-header__badge` max-width/title；`ChatHeader`/`ModelList`/`ModelSelect`/`AgentSelect`/`NoSessionModelPicker` maxWidth | **已修复**（PASS） |

- 既有行为未破坏的复核（diff 范围 + 代码阅读）：IPC 契约/脱敏测试/事件映射/OAuth 状态机未改动语义；`CHAT_SWITCH_CHANNELS_PENDING_T011` 全仓 0 命中；B11/B12 产品变更仅限上表文件 + 测试 + e2e 断言。
- 定向测试实测（auditor 独立执行）：`npx vitest run --config vitest.config.ts` 9 文件（model-list/model-guidance/usage-card/chat-header/composer-state/oauth-wizard/provider-row/oauth/gateway）→ **96/96 passed（2.81s）**。
- R1 观察项处置：quickstart `npm run probe` 已由 lead 修正（f00ff70）；current.json 重复顶层键已修复（f00ff70）；performance.json 以本轮全套 E2E 复测为准；disabled provider 真实引擎取证在本轮验收执行（结果见 acceptance-matrix 与 process-audit）。

## R2.2 新增差距 F9（验收准备阶段发现 → 撤回 Converged）

- 初判 T039–T046 全部对位修复（上表）；但在 E2E 验收取证时发现 **F9（HIGH，contradicts plan/testing-standards）**：
  - 现象：E2E 隔离基座未隔离 `XDG_DATA_HOME`/`XDG_CACHE_HOME`，本机真实 `~/.local/share/opencode/opencode.db` 被引擎读取：
    - 审计验收首次运行（仅 `XDG_CONFIG_HOME` 隔离）设置-模型页出现真实 OAuth 凭证（真实邮箱/账户数字，PII 已脱敏不予转写）与真实 provider；
    - 追踪已提交证据：B8 提交的 `acceptance/screenshots/models-1280.png` 同样包含真实邮箱/凭证 label → **PII 已入库**；E2E 会话写入真实 opencode 数据（`opencode.db-wal` mtime 随 E2E 变化）。
  - 证据：`.sdd/features/003-model-and-usage/acceptance/screenshots/models-1280.png`（HEAD 版本）；真实数据库 `C:/Users/<user>/.local/share/opencode/opencode.db`（mtime 16:15 与验收运行一致）；对照实验：审计验收脚本追加 `XDG_DATA_HOME`/`XDG_CACHE_HOME` 后重跑，设置页仅剩 mock/openai 配置 provider、真实凭证消失（干净截图 `FR-014-1.png` 等）。
  - 违反：plan §Technical Context/Testing「真实 Electron + 真实引擎（隔离 XDG/随机端口）」；testing-standards §4.2「引擎集成测试使用独立 XDG_STATE_HOME/用户数据目录，不得污染真实 service.json 与会话数据」；宪法 IV/VI（测试隔离与证据真实性）。
  - 影响：001/002/003 全部 E2E 均受影响（fixture 共享）；003 证据 PII 需替换；不改变产品运行时行为（真实用户运行时应显示其本人凭证）。**注意：PII 已随 B8 提交进入分支历史（c2ae127 及后续）；替换最新树可消除展示，彻底清除需在未合并分支上改写历史（由 lead/用户裁决）。**
  - 处置：追加 **T047**（fixtures 增加独立 XDG_DATA_HOME/XDG_CACHE_HOME + 重新生成/替换 PII 截图），已验证隔离方案可行（审计环境级修复后截图干净）。

## R2.3 终态

- **Tasks appended（1 项：T047，HIGH）**；**Converged 撤回**（R2 初判作废）。
- 按协议停止：E2E 验收仅完成“隔离方案验证 + 干净 FR-* 截图初稿”（未签署矩阵/UX/终局）；待 T047 修复批后 R3 re-converge。
- 已完成且可复用的 R2 证据：定向测试 96/96；审计验收脚本（`.sdd/features/003-model-and-usage/converge-evidence/acceptance-003.spec.ts`，自带 XDG_DATA_HOME 隔离）4/4 通过并产出 25 张 `FR-*` 干净截图（`screenshots/`，宽度 ≤1280，总计 <3MB）；修复批后重跑即可。

## R2.4 观察 / 残余风险

1. T045 列明范围外的少量 003 内联文案仍在（`ModelSelect.tsx:38`「（不可用）」、`ModelsSection.tsx` 删除确认/错误提示等）；NFR-008 的既有交付口径为“主要文案集中”，不影响功能与验收，登记为后续打磨。
2. 凭证失效（被删除/401）路径依赖 002 既有 401/403 映射（提示“引擎拒绝了凭证” + openSettings），非本轮 T042 新增专项；无真实第三方凭证可复现，保留为残余风险。
3. OAuth 真实第三方授权与 external 凭证按 spec Assumptions/R6 批准口径不进 E2E（L1/L2 证据）。
4. 设置抽屉底部存在横向滚动条（模型页签内容轻微超宽，视觉 MEDIUM 候选），待干净截图后 UX 评审确认。
5. disabled provider：`disabled_providers` 配置下引擎将 provider 从 `provider.list` 移除（6 行状态无 `disabled`），真实引擎无可展示 disabled 行；四态中 disabled 继续由 L1/网关单测覆盖并记录（见 acceptance 草稿/process-audit）。

## R2.5 自检

- 未修改产品代码/既有测试/spec/plan：是（R2 仅 tasks 追加 T047 + 本报告 + skill-runs 行 + 审计验收脚本/截图初稿）
- 未执行修复：是；审计验收脚本叠加 XDG_DATA_HOME 属验收环境隔离，不改产品/测试代码
- 结论均附实测证据；未夸大（定向测试数字为 auditor 独立复跑；PII 判定基于已提交截图实读）

---

# converge 审计报告 R3：003-model-and-usage

- 审计会话：sessionId f3efd7d9-291b-5297-ac92-09ea4b91395a（接续 R2；lead 派 B13/B14 后）
- 执行 HEAD：`0cec38151798d5ae112e4b90c9a6b119cc29aff7`（开工记录；R3 复核/验收期间 lead 未提交）
- 分支：`003-model-and-usage`；dispatch_path：MCP
- 任务范围：converge R3 →（Converged 后）E2E 验收 → 终局 L3/L4/L5 → process-audit

## R3.1 T047/T048 复核（无视 [X]）

| 项 | 复核证据（实测） | 结论 |
|---|---|---|
| T047 XDG 全隔离 | `fixtures/app.ts:220-260`：每次 launch 注入 `XDG_DATA_HOME=<userData>/xdg-data`、`XDG_CACHE_HOME=<userData>/xdg-cache`、`XDG_CONFIG_HOME=<userData>/xdg-config`（extraEnv 可覆盖，us8 配置根仍优先）；清理沿用 userDataDir retryCleanup | **已修复** |
| T047 PII 断言 | `us8 Polish`：body innerText 无邮箱正则；provider 集合精确 = {opencode, riccon-mock, riccon-mock-b, openai} | **已修复**（加强断言） |
| T047 截图 PII | 审计独立核验：8 张替换后截图二进制 `grep -aE "ricky|foxmail|gmail|@outlook"` → 0 命中；Read `models-1280.png` 人工确认仅 mock/openai/内置 opencode 元数据，无真实凭证；仓库文本 grep 仅命中 B13 报告中的正则描述（非真实 PII）；R2 报告中的真实邮箱已脱敏更正 | **已修复** |
| T047 真实数据不再写入 | B13 受控对照 + 审计环境核对：真实 `opencode.db-wal` 变化归因于本机并行 OpenCode Desktop（B13 记录）；本轮验收/全套 E2E 将在隔离 XDG 下执行并对照 mtime（终局记录） | **已修复**（终局复核） |
| T048 冷隔离稳定化 | `fixtures/app.ts:34-120`：models.dev seed（系统临时共享缓存，≥1MB、7 天 TTL、原子写）；launch 复制 `models-seed.json` + `OPENCODE_MODELS_PATH` + `OPENCODE_DISABLE_MODELS_FETCH=1`；seed 缓存实测存在（6,700,501B，meta fetchedAt 16:42）；引擎二进制 env 支持证据见 B14 报告 | **已修复** |
| T039–T046 无回归 | `git diff 97e687e..0cec381 -- apps/desktop/src packages/shared/src` 为空（B13/B14 仅改 e2e fixtures/us8）；R2 定向测试 96/96 仍适用 | **无回归** |

- PII 历史处置：用户已批准“合并时 squash”（3017b9a 记录）；本轮仅确认最新树干净，不改写历史。
- 观察项（lead 指定判定）：`zh-CN.ts:127` 设置页提示「模型列表与默认模型在后续提供」已过时（模型列表/默认模型已同页签）。**判定：LOW 文案打磨，记入验收 UX 评审与 backlog，不构成 FR/SC 阻断、不追加任务**（不影响任何检查点操作与可观察验收行为；lead 已在简报授权按观察处理）。

## R3.2 验收准备阶段新发现 F10（撤回 Converged）

- 在 E2E 验收（审计脚本 4/4 通过、25 张干净截图初稿）后追加 AC 探针，发现 **F10（MEDIUM，partial）**：
  - 场景：未设默认模型（或默认失效回退）→ 新建会话不传 model，由引擎回退其默认（workspace `opencode.json` model = `riccon-mock/echo`）。
  - 实测（`PROBE-us2-ac3.png` + 探针日志）：mock 请求 `lastRequestModel="echo"`（引擎实际使用 Echo），但会话头部 `模型：—`、Composer 占位「切换模型」；`SessionInfo.model=undefined`（创建后与首轮对话后均未更新）。
  - 违反：spec US2 AC3「未设默认模型 → 使用引擎默认模型，**界面显示实际使用值**」；data-model 默认模型解析未覆盖“回退后回显解析值”。主流程（设置默认模型）不受影响，回退提示正常。
  - 处置：追加 **T049**（main 经 `model.default()` 解析并随 CreateSessionResult 返回，renderer 显示实际模型）。
- 另登记 UX 候选（不追加任务，待修复批后 ux-review 定级）：极长模型名在 `ModelList` 行内未真正截断（`.ric-truncate` 置于 inline span，max-width 失效），设置抽屉出现横向滚动 → T046 对 Edge「不撑破」仅部分满足；建议 `display:inline-block`（MEDIUM，不阻断）。
- 观察项（lead 指定）：设置页过时提示「模型列表与默认模型在后续提供」→ 记入 UX/backlog，不追加。

## R3.3 终态

- **Tasks appended（1 项：T049，MEDIUM）**；**Converged 撤回**。按协议停止。
- 已完成且可复用：T047/T048 复核通过；审计验收脚本 5 项（4 验收 + 1 探针）全部通过；干净 FR-* 截图 25 张（≤1280，2.5MB，无 PII）+ 探针截图；验收脚本已适配 B13/B14 隔离与 seed。
- 待 T049 修复批后 R4：re-converge → 完成 acceptance 签署 → 终局 L3/L4/L5。

## R3.4 自检

- 未修改产品代码/既有测试/spec/plan：是（R3 仅报告 + tasks 追加 + skill-runs + 审计验收脚本/截图；PII 脱敏属审计报告自身更正）
- 未执行修复：是；结论均附实测证据；未夸大（探针日志与截图、B13/B14 引用、本轮独立复跑）

---

# converge 审计报告 R4：003-model-and-usage

- 审计会话：sessionId f3efd7d9-291b-5297-ac92-09ea4b91395a（接续 R3；lead 派 B15 后）
- 执行 HEAD：`805396b9460ddb494974635b514b0c93583c0218`（开工记录；R4 复核/验收期间 lead 未提交）
- 分支：`003-model-and-usage`；dispatch_path：MCP
- 任务范围：converge R4 →（Converged 后）E2E 验收 → 终局 L3/L4/L5 → process-audit

## R4.1 T049/T050 复核（无视 [X]）

| 项 | 复核证据（实测） | 结论 |
|---|---|---|
| T049 createSession 回填 | `main/chat/gateway.ts:789-802`：未传 model 且 `view.model===undefined` → `model.default({location:{directory}})` → 回填 `SessionView.model`；空/异常保持占位 | **已修复** |
| T049 listSessions/getSession 回填（偏差） | `gateway.ts:760-779`（任一会话无 model 时解析一次并回填）与 `:835-846`（单会话）；理由：`chat:refresh` 以列表快照覆盖 renderer，否则刷新回落「—」；对 002 无渲染影响（002 不展示 model 徽标）；lead 已裁决接受 | **合理**（接受偏差） |
| T049 两路径实测 | 审计验收脚本：① 无默认路径（workspace `model=echo`）header/Composer 显示 Echo、`sessionModel={riccon-mock,echo}`、请求 model=echo（FR-015-14/15.png）；② 默认失效回退路径 header/Composer 显示 Echo（FR-015-4.png） | **通过** |
| T050 截断/抽屉 | `styles.css` `.ric-truncate { display:inline-block }` + `ModelList` 名称 inline-block 双保险；us8 Polish 三档 `scrollWidth<=clientWidth`、超长名 `scrollWidth>clientWidth` 且 title=全文、新增 models-1024/960 截图 | **已修复** |
| T050 审计复测 | 审计验收 FR-014-3.png（1280 长名行 ellipsis、无横向滚动条）；us8 独立全量由 lead 30 passed（含断言） | **通过** |
| T039–T048 无回归 | 定向测试 4 文件 **60/60**（gateway 37 / chat-default-model 7 / model-list 11 / chat-header 5）；`git diff 97bb962..805396b` 仅 B15 声明文件（产品：gateway/ModelList/styles.css；测试：us8/单测） | **无回归** |

- R3 观察项处置：过时描述文案（`zh-CN.ts:127`）→ 维持 backlog 观察（lead 已判定不追加）；disabled provider 取证维持 L1/网关单测覆盖（真实引擎不可得，见 acceptance 草稿）；PII 历史 squash 裁决已记录。
- 新增观察（UX 候选，不阻断）：会话头部两个徽标无间距/分隔（截图呈「模型：EchoAgent：默认」）；建议 CSS gap 或分隔符（LOW）。

## R4.2 终态

- **Converged**（T049/T050 对位修复；R4 无新增阻断差距；tasks.md 由 auditor 未改）。
- 进入 E2E 验收定稿 + 终局块（同一 HEAD 805396b；全套 E2E 仅一次）。

## R4.3 验收与终局结果（HEAD 805396b）

- E2E 验收：审计验收脚本 5/5（`converge-evidence/acceptance-raw.txt`，含 T049 两路径探针）；FR/SC 矩阵 **37 行 PASS / 0 FAIL / 0 BLOCKED**（FR 3/3、SC 1/1；`acceptance/acceptance-matrix.md`）。
- UX 评审：**0 CRITICAL / 0 HIGH / 2 MEDIUM / 5 LOW**（`acceptance/ux-review.md`；MEDIUM=1024/960 头部重叠、切换提示非细线居中；不阻断门③，登记 backlog）。
- 终局：L3 `672 passed + 1 skipped`；L4 build PASS + 启动探针 805ms + electron-builder --dir PASS + 产物探针 7840ms；L5 全套 E2E **30/30（2.9m）**；性能 667/578/26ms（`l3-evidence.md`）。
- process-audit：**FAIL**（skill-audit FAIL 6 = auditor R2/R3 未重新调用 Skill（已在 skill-runs 追加更正段/自报）+ B13 builder 行无法取证；doc-lint FAIL 3 = 门③ FR/SC 状态回写待 lead）。**阻断门③**，待 lead 更正/回写或用户豁免（详见 `process-audit.md`）。
- 结论：技术侧 Converged 且验收/终局全绿；流程侧待 lead 处置后门③方可放行。

## R4.4 处置后复核（门③前，HEAD 217cacb）

- lead 已处置 R4 process-audit FAIL：skill-runs 6 行如实更正为 `skill_invoked=no` + Lead 更正段；B13 报告注记；incident 入 state-log（:47）并归档轮换；requirements 回写 FR-014/015/017、SC-007 = 已交付（003）；spec 事实源引用展开。
- auditor 独立重跑：**skill-audit PASS（0/0/42）、state-lint PASS、doc-lint PASS（3 特性/25 FR/15 SC/15 NFR）**，与 lead final 证据一致（`converge-evidence/{skill-audit,state-lint,doc-lint}-verify.txt`）。
- 最终签署：**process-audit PASS（含 incident 披露；建议门③用户书面确认豁免 6 行历史偏差）**。技术侧 R4 结论不变：Converged、矩阵 37 PASS/0 FAIL/0 BLOCKED、L3 672+1s、L4 PASS、L5 30/30。

## R4 更正（2026-12-02 交付后）

- `l3-evidence.md` 的 L5 分特性计数原文 001 5 / 002 16 / 003 9 有误，应为 **001 13 / 002 8 / 003 9**（总数 30 不变）；详见 l3-evidence 更正段。
