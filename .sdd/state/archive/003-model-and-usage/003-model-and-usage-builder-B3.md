# 批次报告：003-model-and-usage / builder / B3

- 批次幂等号：003-B3-08289ca9（简报规范化串 `feature=003-model-and-usage;batch=B3;scope=T010-T014;dispatch=MCP;role=builder` 的 sha256 前 8 位；lead 派发号 003-B3）
- 执行会话：sessionId d65dde53-a3bd-5b83-a38b-40fe114c727b（接续：B2 核验通过后 lead 派发 B3）
- 分支：003-model-and-usage ｜ 起始 HEAD：4ec89a8（期间 lead 派发提交 dcc3287 落地，仅 .sdd/state）｜ 代码提交 HEAD：aaf77ca93e40396b7dc383db9c92f5e75971e08a
- 本批任务子集：T010, T011, T012, T013, T014（与 tasks.md 勾选一一对应：是；[X] 共 14）
- [X] 跳过语义确认：是（T001–T009 已完成未重做；T015–T036 未触碰）

## 变更与提交

- commit 哈希：`aaf77ca`（`feat(003): B3 foundational 后半 …（T010–T014）`）；本报告 + skill-runs 随紧随其后的状态提交
- 变更文件清单（17 files：13 修改 + 4 新增；+997/−51 于已跟踪文件）：
  - `apps/desktop/src/main/ipc/models.ts`（新增）— `models:*` 10 通道白名单注册（registry 统一 normalizeError）
  - `apps/desktop/src/main/index.ts`（修改）— 装配 modelsGateway/modelsOAuth + registerModelsIpc；事件桥 `onModelsInvalidate → broadcast('models:invalidate', {})`；chat IPC 注入默认模型解析与 switch 目标校验
  - `apps/desktop/src/main/chat/gateway.ts`（修改）— createSession model/agent 透传；switchModel/switchAgent（切换后 get 快照）；model-switched/agent-switched → 系统提示文本
  - `apps/desktop/src/main/chat/event-bridge.ts`（修改）— 三类事件移出 KNOWN_IGNORED 并进入映射；五类目录事件 → onModelsInvalidate（无载荷，不入 chat:events、不写诊断日志）
  - `apps/desktop/src/main/ipc/chat.ts`（修改）— createSession 默认模型注入/失效回退（`defaultModelFallback`）；switchModel/switchAgent 注册 + `MODEL_NOT_AVAILABLE` 校验
  - `packages/shared/src/chat-events.ts`（修改）— usage.updated → UsageEvent；model/agent.selected → SessionEvent(kind)；step.ended cost/tokens
  - `apps/desktop/src/renderer/events/apply.ts`、`store.ts`（修改）— defaultModel/sessionUsage/modelsInvalidatedAt 状态与归并；step 用量累加；会话 model/agent 事件
  - `apps/desktop/src/renderer/models/modelsStore.ts`（新增）— 目录缓存（providers/models/agents）+ invalidate 重拉 + 加载/错误态 + subscribeInvalidate
  - 测试：`main/chat/__tests__/gateway.test.ts`、`.../event-bridge.test.ts`、`main/ipc/__tests__/chat.test.ts`、`tests/integration/ipc-contract.test.ts`、`shared/__tests__/chat-events.test.ts`（修改）；`renderer/events/__tests__/models-state.test.ts`、`renderer/models/__tests__/models-store.test.ts`（新增）
  - `specs/003-model-and-usage/tasks.md`（修改）— 仅勾选 T010–T014

## 验证（档位：L1 全量 + L2 闭包定向；本批命中 IPC 契约/事件映射/共享类型横切 → 加宽）

- **L0**：`npm run typecheck` → PASS（exit 0）｜`npm run lint` → PASS（exit 0）
- **L1**：`npm run test:unit` → **desktop 475/475（53 files）**；**shared 75/75（5 files）**
- **L2**：`npm run test:integration` → **21 passed / 1 skipped（22；7 files）**（基线 20+1s，+1 models IPC 用例）
- **新增/扩展测试明细**：
  - desktop +22（453 → 475）：gateway +3（create model/agent 透传、switch 双写+错误、切换消息语义）、event-bridge +1（usage/model/agent 入流 + 5 类 invalidate）、chat IPC +3（默认模型注入、失效回退、switch 校验/委派）、models-state 7（usage 覆盖/step 累加/会话 model-agent/defaultModel/invalidate/删除清理/快照保留用量）、models-store 8（加载去重/错误保留数据/异常归一/invalidate 重拉/在途排队/订阅接线/dispose/通知）
  - shared +4（71 → 75）：usage/model/agent 映射、step.ended cost/tokens（仅 ended）
  - L2 +1：models:* 注册全集 + **脱敏断言**（见下）
- **flake 复跑**：无 flake。过程性 2 失败均为测试假件/夹具缺陷（快照 hydrate 用例夹具未含 model；在途重载未放行第二次），修复后定向 88/88、全量 475+75 稳定。
- **残留清理**：无容器/卷/临时文件；探针无（本批未起真实引擎）。

原始结果摘要：

```text
typecheck_exit=0 ; lint_exit=0
L1:  desktop Test Files 53 passed (53) | Tests 475 passed (475)
     shared  Test Files 5 passed (5)  | Tests 75 passed (75)
L2:  Test Files 7 passed (7) | Tests 21 passed | 1 skipped (22)
```

## D3 allowlist 移除确认（B1 裁决延续）

- `grep -rn "PENDING_T011" apps/desktop/src apps/desktop/tests` → **无匹配**（allowlist 已删除）
- `main/ipc/__tests__/chat.test.ts` 恢复全量断言：`IPC_INVOKE_CHANNELS.filter(startsWith('chat:'))` 全部必须在注册集内，且注册集仅含 chat:*；chat:switchModel/switchAgent 已真实注册
- `tests/integration/ipc-contract.test.ts` 装配 smoke 的 `expected` 过滤已恢复为全量 chat:*（无 T011 排除项）

## 脱敏断言证据（T010）

`tests/integration/ipc-contract.test.ts` 新增用例「003 models IPC registration & desensitization」：
- 用 fake SDK（credential value 含 `sk-test-riccon-seed-secret`；oauth 授权后新增凭证含 `refresh-secret-value`/`access-secret-value`）经**真实** `createModelsGateway`/`createModelsOAuth` → `registerModelsIpc` → `registry.dispatch` 驱动全部 10 个 models:* 响应（listProviders/listModels/listAgents/createCredential/activate/remove/oauthConnect/status/complete/cancel）
- 断言：`JSON.stringify(全部响应)` **不含** `sk-test-`、`refresh-secret`、`access-secret`、`"value"`
- 同时断言 install 挂载全白名单且 models:* 全部已注册。

## skill 执行证据

- 派发路径（简报给定）：**MCP**（`dispatch_path=MCP`）
- 执行 skill：speckit-implement
- Skill 工具调用：**是**（`skill_invoked=yes`）｜时间：2026-12-02 13:17｜args 摘要：`feature=specs/003-model-and-usage; scope=T010,T011,T012,T013,T014`；显式收窄「仅 T010–T014，T015–T036 禁止；checklist 未勾选即停并报告；移除 B1 D3 allowlist」
- 通道：`Skill工具`（真实调用，无降级）
- 每批重新调用确认：是（本批首个执行动作）
- hook 检查：`.specify/extensions.yml` → `hooks: {}` → **hooks no-op**
- 协议脚本：`check-prerequisites.ps1 -Json -RequireTasks -IncludeTasks`（钉住 SPECIFY_FEATURE_DIRECTORY + NO_PERSIST=1）→ ok
- checklist 门禁（只读）：requirements 16/16、model-usage 47/47（0 unchecked）→ PASS
- skill-runs 记录：`.sdd/state/skill-runs/003-model-and-usage.md` 第 14 行（builder B3 行）

## 既有测试修改声明（宪法 VI：理由 + 非削弱）

1. `gateway.test.ts`：切换消息断言由「空 parts 占位」升级为系统提示文本（`已切换模型至 echo` / `已切换 Agent 至 build`），并新增 model-switched 夹具（items 6→7）。**增强**：从占位升级为语义断言。
2. `chat-events.test.ts`：「known unconsumed」列表中 usage.updated 断言移除（该事件已转为消费），替换为仍被忽略的 session.synthetic；新增 4 个专用用例覆盖 usage/model/agent/step 用量。**非削弱**：覆盖迁移到更强断言。
3. `ipc-contract.test.ts`：移除 B1 的 T011 过滤（恢复全量）并新增 models 脱敏用例。**增强**。

## 问题与风险

- **R1 交接 T021（类型收紧）**：`chat:createSession` 运行期返回 `defaultModelFallback?: boolean`，但 shared `IpcInvokeMap['chat:createSession']['response']` 仍为 `SessionView`（本批写界不含 ipc-contract.ts）。T021 应把响应类型扩为 `SessionView & {defaultModelFallback?: boolean}` 并同步契约测试。
- **R2 交接后续装配**：renderer `ChatStore.setDefaultModel / markModelsInvalidated` 与 `createModelsStore({subscribeInvalidate: (cb) => window.riccon.onModelsInvalidate(cb)})` 需在 App/设置页批次接线（T018/T021/T024 范围）；本批只落状态与可注入点。
- **R3 快照校正**：ChatSnapshotView/SessionView 不含会话 cost/tokens；T013 仅事件覆盖 + message/step 用量，快照兜底按 data-model 由 T029（UsageCard 快照路径）消费消息 cost/tokens 实现。
- **R4 校验位置**：switch 目标可用性校验在 IPC 层（依赖注入 models gateway，MODEL_NOT_AVAILABLE）；gateway 本身信任调用方（plan §main/chat/gateway 语义）。默认模型解析每次 createSession 在配置非空时调用一次 listModels（本地引擎，成本可接受）。
- **规格疑点**：无（通道/字段/错误码逐字对照 contracts/data-model）。
- **风险**：无阻塞项。

## 边界自检

- 事实源（.sdd 除台账/报告）未修改：是 ｜ spec/plan/checklists/constitution 未修改：是
- 写入边界：仅批内 main/shared/renderer events+models/tests 文件；preload、sessions/pages/context-panel、e2e 未改：是
- tasks.md 仅勾选 T010–T014：是
- lead 在工作区的 `current.json` 改动未代提交（其派发提交 dcc3287 已含）：是
- 他人在工作区未提交改动：无

## 上下文状态

- 是否紧张/曾被压缩：否
- B4（T015–T019，US1 UI）可同会话续跑；若 lead 偏好隔离亦可新开。
