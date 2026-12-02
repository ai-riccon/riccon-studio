# 批次报告：003-model-and-usage / builder / B7

- 批次幂等号：003-B7-17b91517（简报规范化串 `feature=003-model-and-usage;batch=B7;scope=T029-T031;dispatch=MCP;role=builder` 的 sha256 前 8 位；lead 派发号 003-B7）
- 执行会话：sessionId d65dde53-a3bd-5b83-a38b-40fe114c727b（接续：B6 核验通过后 lead 派发 B7）
- 分支：003-model-and-usage ｜ 起始 HEAD：950b07f（期间 lead 派发提交 cd9cfba 落地，仅 .sdd/state）｜ 代码提交 HEAD：ae290ec0045638bef30d522a5f4789d95f426238
- 本批任务子集：T029, T030, T031（与 tasks.md 勾选一一对应：是；[X] 共 31）
- [X] 跳过语义确认：是（T001–T028 已完成未重做；T032–T036 未触碰）

## 变更与提交

- commit 哈希：`ae290ec`（`feat(003): B7 US4 …（T029–T031）`）；本报告 + skill-runs 随紧随其后的状态提交
- 变更文件清单（11 files：8 修改 + 3 新增）：
  - `packages/shared/src/chat.ts`（修改）— `SessionView.cost?/tokens?`（引擎快照；lead 授权）
  - `packages/shared/src/__tests__/chat-types.test.ts`（修改）— 会话用量快照可选字段断言（只增）
  - `apps/desktop/src/main/chat/gateway.ts`（修改，最小）— `toSessionView` 映射 `cost/tokens`；assistant 消息映射 `cost/tokens`（TokenUsageInfo→TokenUsageView）
  - `apps/desktop/src/main/chat/__tests__/gateway.test.ts`（修改）— 会话/消息用量映射用例（+1）
  - `renderer/context-panel/UsageCard.tsx`（新增）— 成本 USD 4 位（千分位）+ tokens 分项千分位；usage 事件优先 + 快照校正（快照累计更高时取快照）；0 值/空态/NaN 防护
  - `renderer/context-panel/ContextPanel.tsx`（修改）— 会话概览接入 UsageCard（scope: usage prop）
  - `renderer/context-panel/__tests__/usage-card.test.tsx`（新增 6）
  - `renderer/sessions/MessageItem.tsx`（修改）— assistant 底部用量小字（cost/tokens，无值不渲染；user/system 不显示）
  - `renderer/sessions/__tests__/message-usage.test.tsx`（新增 4）
  - `renderer/App.tsx`（修改，最小必要 D1）— ContextPanel 传入 `chatState.sessionUsage[activeSession.id]`
  - `apps/desktop/e2e/us8-models-usage.spec.ts`（修改）— US4 场景（用量增长/消息小字/重开快照一致/新会话空态）
  - `specs/003-model-and-usage/tasks.md`（修改）— 仅勾选 T029–T031

## 验证（档位：L1 全量 + L2 闭包 + us8 E2E）

- **L0**：`npm run typecheck` → PASS（exit 0）｜`npm run lint` → PASS（exit 0）
- **L1**：`npm run test:unit` → **desktop 553/553（67 files）**；**shared 77/77（5 files）**
- **L2**：`npm run test:integration` → **21 passed / 1 skipped（22；7 files）**
- **L4（E2E 前置）**：`npm run build -w @riccon/desktop` → PASS
- **L5（仅 us8）**：`npm run test:e2e -w @riccon/desktop -- us8` → **7 passed（1.3m）**
  - 分场景：US1 9.7s；US2 12.4/6.3/3.0s；US3 12.7/4.7s；**US4 26.8s**（isolated 复跑 6.7s）→ US4 两轮均绿
  - US4 断言：新会话 `usage-cost=$0.0000`（空态 0 值）→ mock SSE usage（prompt 16/completion 12）后 `usage-token-input > 0`、cost 匹配 `$x.xxxx`；assistant `message-usage` 小字含「输入 … / $」；切换会话再切回（重开）后输入 tokens 与切换前一致；新会话（空用量）回到 `$0.0000`
- **新增测试明细**：desktop +11（usage-card 6、message-usage 4、gateway +1）＝542→553；shared +1＝76→77；L2 不变。
- **flake 复跑**：无 flake。过程性失败均为 E2E 定位/断言问题（右栏默认折叠需展开、data-testid 在行容器导致取到标签文本、会话名子串严格模式），修复后全套一次通过。
- **残留清理**：无容器/临时文件；mock server/临时 config/workspace 由 us8 fixture 清理。

原始结果摘要：

```text
typecheck_exit=0 ; lint_exit=0 ; build_exit=0
L1:  desktop Test Files 67 passed (67) | Tests 553 passed (553)
     shared  Test Files 5 passed (5)  | Tests 77 passed (77)
L2:  Test Files 7 passed (7) | Tests 21 passed | 1 skipped (22)
E2E: 7 passed (1.3m)
```

## skill 执行证据

- 派发路径：**MCP**（`dispatch_path=MCP`）
- 执行 skill：speckit-implement
- Skill 工具调用：**是**（`skill_invoked=yes`）｜时间：2026-12-02 14:46｜args 摘要：`feature=specs/003-model-and-usage; scope=T029,T030,T031`；显式收窄「仅 T029–T031，T032–T036 禁止；checklist 未勾选即停；只跑 us8」
- 通道：`Skill工具`（真实调用，无降级）
- 每批重新调用确认：是（本批首个执行动作）
- hook：`.specify/extensions.yml` → `hooks: {}` → **hooks no-op**
- 协议脚本：`check-prerequisites.ps1 -Json -RequireTasks -IncludeTasks`（钉住 + NO_PERSIST=1）→ ok；checklist 16/16、47/47 → PASS
- skill-runs 记录：`.sdd/state/skill-runs/003-model-and-usage.md` 第 18 行（builder B7 行）

## 实现说明与偏差

- **D1 renderer/App.tsx（最小必要）**：ContextPanel 需要 `chatState.sessionUsage`（usage 事件驱动）；仅新增一个 `usage` prop 传递，未改其他逻辑。
- **快照校正口径**：`UsageCard.resolveUsage` = 事件值优先；若 `SessionView.cost/tokens`（现在由 main 映射引擎 SessionInfo 快照）累计成本更高（重连/重开丢事件），取快照。重开一致性 E2E 以「切换会话再切回」验证；真实进程重启的用量一致性未在本批 US4 E2E 展开（时间预算），建议 T032 补一条重启后用量一致的断言（引擎持久 SessionInfo.tokens 已映射，技术上就绪）。
- **消息级来源**：assistant 快照 `MessageView.cost/tokens`（main 映射）+ step 事件 overlay（B3 已累加）；`message.updated` 刷新后以快照校正（既有刷新链路）。
- **USD/显示**：`formatCostUsd` 固定 4 位 + 千分位；tokens 千分位；NaN → 0；mock 模型 cost=0 时显示 `$0.0000`（E2E 仅断言格式与 tokens 增长，符合 mock 无定价口径）。
- **规格疑点**：无（SessionView 快照字段为 lead 授权的最小契约扩展，data-model 用量章节已描述「快照校正」语义）。

## 既有测试修改声明

- `gateway.test.ts`：新增用量映射用例（只增）；`chat-types.test.ts`：新增 SessionView 用量字段用例（只增）。无既有断言修改/删除。

## 问题与风险

- **R1 交接 T032（Polish/E2E 全场景）**：建议补真实重启后用量一致性 + 三档截图/性能测量；US4 当前为片段。
- **R2 交接 T033**：用量文案（成本/输入/输出/推理/缓存读/缓存写）内联，集中 i18n 时抽取。
- **R3 工作区非本批改动**：`.qoder/**`、`.specify/**` 宿主同步改动仍在（B6 记录），本批未提交。
- **风险**：无阻塞项；`SessionView` 增加可选字段对既有断言零破坏（L1/L2 全绿）。

## 边界自检

- 事实源（.sdd 除台账/报告）未修改：是 ｜ spec/plan/checklists/constitution 未修改：是
- 写入边界：批内文件 + D1 最小接线；preload/其余 renderer/main 模块/其余 e2e 未改：是
- tasks.md 仅勾选 T029–T031：是
- 他人在工作区的未提交改动：`.qoder/**`、`.specify/**` 宿主同步（未代提交）
- E2E 残留：mock server/临时目录已清理（fixture；右栏展开仅为测试会话 UI 状态）

## 上下文状态

- 是否紧张/曾被压缩：否
- B8（T032–T036，Polish）可同会话续跑；若 lead 偏好隔离亦可新开。
