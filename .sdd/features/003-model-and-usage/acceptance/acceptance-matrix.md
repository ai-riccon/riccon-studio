# 验收矩阵：003-model-and-usage（终局 R4）

- 执行 HEAD：`805396b9460ddb494974635b514b0c93583c0218`（R4 审计 HEAD；审计期间 lead 未提交）
- 环境：Windows 10.0.26200 x64 ｜ Electron 45.5.0 ｜ 真实 opencode 引擎 v2.4.3 ｜ 模型上游 = 本地 mock OpenAI 兼容 provider（被测对象仍为真实引擎）
- 隔离：E2E fixture 全 XDG 隔离（STATE/DATA/CACHE/CONFIG；T047）+ models.dev seed（T048）+ 随机端口 + 临时工作空间；无真实凭证/PII
- 日期：2026-12-02 ｜ 执行人：spec-auditor（sessionId f3efd7d9-291b-5297-ac92-09ea4b91395a）
- 证据根：`acceptance/`（`screenshots/` 审计检查点截图，`suite-output/` L5a 套件原始截图）；命令原始输出：`../converge-evidence/acceptance-raw.txt`（审计验收 5/5）、`../converge-evidence/l5-final-raw.txt`（全套 E2E 30/30）、`../converge-evidence/l3-final-raw.txt`

## 覆盖矩阵

| ID | 来源 | 类型 | 操作步骤（真实用户动作） | 期望结果 | 证据 | 判定 |
|---|---|---|---|---|---|---|
| FR-014 | spec | UI | 设置 → 模型；查看 Provider 列表（Key 前/后） | 四态徽标（免认证/需认证/已连接；禁用由单测覆盖）；认证方式（key/oauth/env/command）只读展示，无 command/env 新增入口 | screenshots/FR-014-1.png、FR-014-6.png；provider-row/models-gateway 单测（disabled 分支）；converge-probe.json（disabled_providers 真实引擎不可得） | PASS（disabled 真实引擎取证限制见备注） |
| FR-014 | spec | UI | 对 OpenAI 添加 Key（无害值）→ 保存 | 凭证创建并自动激活；状态 needs-auth→connected；页面 0 密钥回显 | screenshots/FR-014-5.png、FR-014-6.png；acceptance-raw（5/5）；us8 US1（l5-final-raw） | PASS |
| FR-014 | spec | UI | Key 配置后查看模型列表 | openai 模型由不可选变为可选（enabled 叠加 provider 认证） | acceptance-raw（data-enabled false→true 断言）；screenshots/FR-014-6.png | PASS |
| FR-014 | spec | UI | 同 provider 再加第二个 Key → 激活 A | 仅 A 为激活态（多凭证切换） | screenshots/FR-014-7.png；acceptance-raw | PASS |
| FR-014 | spec | UI | 删除凭证 B → 删除凭证 A | 列表即时移除；唯一凭证删除后回 needs-auth；0 密钥回显 | screenshots/FR-014-8.png；acceptance-raw | PASS |
| FR-014 | spec | UI | 查看模型列表 | 能力（tools/输入输出模态中文映射）、上下文窗口、价格（USD/1M）展示；未认证/禁用模型置灰+原因 | screenshots/FR-014-3.png（模态/置灰/价格/长名省略+title）；model-list 单测 11/11 | PASS |
| FR-014 | spec | UI | 打开 OAuth 向导 | 引导式：说明/打开浏览器/轮询/粘贴 code/取消/超时/完成+凭证激活（真实第三方按 spec Assumptions 不进 E2E） | oauth-wizard.test 12/12 + main oauth.test 11/11（L1，l3-final-raw）；L2 models IPC | PASS（批准例外：真实第三方授权） |
| FR-014 | spec | 命令 | External 凭证登记 | 出现在列表并可激活（引擎 external method 由 fake SDK 覆盖） | models-gateway 单测（external 创建/校验）；真实引擎无 external method（R6/Q9 降级口径） | PASS（批准降级） |
| FR-014 | spec | UI/命令 | 检查凭证脱敏 | 界面/IPC 序列化不含密钥明文、value、refresh/access | us8 US1 body 断言（l5-final-raw）；L2 ipc-contract 序列化断言（l3-final-raw）；FR-014-5/6/8 页面无密钥 | PASS |
| FR-015 | spec | UI | 模型列表设 Echo 为默认 → 重启应用 | 默认徽标保持；settings.defaultModel 保持 | screenshots/FR-015-1.png、FR-015-6.png；us8 US2（l5-final-raw） | PASS |
| FR-015 | spec | UI | 新建会话（已设默认） | 会话使用默认模型；头部/Composer 显示 Echo | screenshots/FR-015-2.png（选择器显示默认）；acceptance-raw（header/session 断言）；us8 US2 | PASS |
| FR-015 | spec | UI | 新建会话弹窗临时选 Echo B → 创建 | 会话使用 Echo B；默认设置仍为 Echo（不写回） | screenshots/FR-015-5.png；acceptance-raw（session.model=echo-b、settings 未变） | PASS |
| FR-015 | spec | UI | 未设默认模型 → 新建会话（workspace opencode.json model=Echo） | 引擎实际默认 Echo；头部/Composer 显示 Echo（非「—」）；首轮后仍显示 | screenshots/FR-015-14.png、FR-015-15.png；acceptance-raw `headerBefore/After=模型：Echo`、`sessionModel=echo`、请求 model=echo | PASS（T049） |
| FR-015 | spec | UI | 默认设为 ghost（失效）→ 打开模型页 → 新建会话 | 设置页保留原选择并标记不可用（已删除）；新建会话回退引擎默认并提示一次；头部显示实际 Echo | screenshots/FR-015-3.png、FR-015-4.png；acceptance-raw；us8 US2 失效回退（l5-final-raw） | PASS |
| FR-015 | spec | UI | 会话内切换模型 Echo B | 头部/Composer 同步；消息流出现「已切换模型至 Echo B」 | screenshots/FR-015-7.png；acceptance-raw | PASS（展示样式 UX MEDIUM 见 ux-review） |
| FR-015 | spec | UI | 切换后发送消息 | 后续消息按新模型执行（mock 请求 model=echo-b；用量/回复由新模型返回） | screenshots/FR-015-9.png；acceptance-raw（`lastRequest.model=echo-b`） | PASS |
| FR-015 | spec | UI | 切换 Agent Plan | 头部 Agent Plan；提示「已切换 Agent 至 Plan」；会话 agent=plan | screenshots/FR-015-8.png；us8 US3（l5-final-raw，session.agent=plan） | PASS |
| FR-015 | spec | UI | 生成中打开模型/Agent 选择器 | 禁用 +「生成中，暂不可切换」；模型未变 | screenshots/FR-015-10.png（1280）、FR-015-11.png（1024）、FR-015-12.png（960）；us8 US3 hang | PASS |
| FR-015 | spec | UI | 重启应用后重开切换会话 | 模型 Echo B/Agent Plan 持久；首轮后仍显示 | screenshots/FR-015-13.png；us8 US3 重启断言（l5-final-raw） | PASS |
| FR-015 | spec | UI | 无会话/有会话的选择器 | 模型按 provider 分组；未认证/禁用置灰；Agent 排除 subagent/hidden | screenshots/FR-015-5.png（置灰+原因）；model-select/agent 单测；us8 | PASS |
| FR-017 | spec | UI | 新会话查看右栏用量 | 0 值空态（$0.0000 / 0），无错误 | screenshots/FR-017-1.png | PASS |
| FR-017 | spec | UI | 发送消息 → 观察用量卡与消息底部 | cost/tokens 分项随事件更新；assistant 消息底部 tokens+cost（USD 4 位） | screenshots/FR-017-2.png；performance.json `usageEventToRenderMs=26`；us8 US4 | PASS |
| FR-017 | spec | UI | 1024/960 档查看用量卡 | 用量卡与消息小字可见、布局可用 | screenshots/FR-017-3.png、FR-017-4.png；suite-output/chat-960.png | PASS |
| FR-017 | spec | UI | 重启后重开会话 | 用量与会话累计一致（快照兜底）；模型目录加载完成后显示名恢复 | screenshots/FR-017-5.png（目录加载瞬时）、FR-017-6.png（完成态）；us8 Polish 重启一致 | PASS（瞬时原始值 UX LOW 见 ux-review） |
| FR-017 | spec | 命令 | 零成本模型丢事件快照校正 | cost 相等时按 tokens 总量取快照（不回退） | usage-card 单测 8/8（T040 2 例，l3-final-raw）；重启一致 E2E | PASS（单测证据；无事件丢弃注入） |
| FR-017 | spec | 命令 | USD/千分位格式 | 固定 4 位小数、tokens 千分位；空态 $0.0000 | FR-017-2.png；usage-card 格式化单测；us8 cost 断言 | PASS |
| SC-007 | spec | UI/命令 | Key 后模型可选并成功对话（mock provider） | 模型可选；对话成功（mock SSE）；无害 Key 不断言真实第三方连通 | FR-014-6.png；us8 US1/US4；l5-final-raw | PASS |
| SC-007 | spec | UI | 会话内切换模型/Agent + 重启 | 切换生效（后续消息按新模型）+ 重启保持 100% | FR-015-9.png、FR-015-13.png；us8 US3 | PASS |
| SC-007 | spec | UI | 用量数值与会话累计一致 | 实时更新 + 快照一致（抽样 100%） | FR-017-2/6.png；performance.json；us8 US4/Polish | PASS |
| SC-007 | 命令 | 性能：模型页签首载 ≤2s | 点击设置→模型→首个 Provider 行可见 | **667ms** ≤2000ms | performance.json（l5-final-raw 对应运行） | PASS |
| SC-007 | 命令 | 性能：切换请求往返 ≤1s | 选择目标模型→头部徽标更新 | **578ms** ≤1000ms | performance.json | PASS |
| SC-007 | 命令 | 性能：usage 事件→右栏 ≤500ms | 页面内事件时间戳与 MutationObserver 渲染时间差 | **26ms** ≤500ms | performance.json | PASS |
| SC-007 | 命令 | 三档窗口 + 状态覆盖 | 1280/1024/960 截图；loading/empty/error/disabled/success | screenshots/FR-014-4.png、FR-015-11/12/13.png、FR-017-3/4.png；suite-output/models-1024/960、state-*.png | PASS（1024/960 头部重叠 UX MEDIUM 见 ux-review） |

### 边界/横切补充（非 FR/SC 行）

| 项目 | 操作/证据 | 判定 |
|---|---|---|
| disabled provider 真实引擎取证 | `disabled_providers` 配置下引擎将 provider 从列表移除（converge-probe.json：状态集合无 `disabled`）；四态 disabled 由 `provider-row`/`models-gateway` 单测覆盖 | PASS（限制已记录） |
| OAuth 真实第三方 / external 真实引擎 | 按 spec Assumptions + R6/Q9 批准不进 E2E；L1 状态机 23 例 + L2 fake SDK | PASS（批准例外） |
| 极长模型名截断/抽屉 | T050：`scrollWidth<=clientWidth`（us8 三档断言）+ 行内省略/title（FR-014-3.png、suite-output/models-960.png） | PASS（列表/抽屉）；头部重叠另见 UX |
| 默认模型失效保留标记 | FR-015-3.png（deleted 提示） | PASS |
| 切换提示展示名/回退 id | FR-015-7/8（展示名）；重启冷目录回退 id（FR-015-13，允许回退） | PASS（UX LOW 观察） |
| 过时描述文案 | zh-CN.ts:127「模型列表与默认模型在后续提供」 | 观察（LOW backlog，不阻断） |

## 汇总

- **FR 覆盖：3/3**（FR-014/015/017；空行 0）｜**SC 覆盖：1/1**（SC-007；空行 0）
- 矩阵行 PASS / FAIL / BLOCKED：**37 / 0 / 0**（另边界补充 6 行全部 PASS/观察）
- 截图：`screenshots/` 29 张（28 检查点 + 1 历史探针，均 ≤1280px）+ `suite-output/` 10 张（L5a 原始，DPI 物理宽）；总计 **39 张 / 约 3.0MB**（≤100 张、≤20MB）
- 关键实测：模型页签首载 667ms；切换往返 578ms；usage→右栏 26ms；全套 E2E 30/30（2.9m）；审计验收 5/5
- UX 评审：**0 CRITICAL / 0 HIGH / 2 MEDIUM / 5 LOW**（详见 `ux-review.md`；MEDIUM 不阻断门③，登记 backlog）
- 备注：无 FAIL/BLOCKED；无追加任务（R4 Converged）；002 acceptance 截图 E2E 副作用未提交。
