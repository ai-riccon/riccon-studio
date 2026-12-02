# 批次报告：003-model-and-usage / builder / B8（最终批）

- 批次幂等号：003-B8-cc841811（简报规范化串 `feature=003-model-and-usage;batch=B8;scope=T032-T036;dispatch=MCP;role=builder` 的 sha256 前 8 位；lead 派发号 003-B8）
- 执行会话：sessionId d65dde53-a3bd-5b83-a38b-40fe114c727b（接续：B7 核验通过后 lead 派发 B8，最后一批）
- 分支：003-model-and-usage ｜ 起始 HEAD：1a30566（期间 lead 派发提交 ec3348c 落地，仅 .sdd/state）｜ 代码提交 HEAD：c2ae1279dfa09064fb6168faccdceb5e629032a8
- 本批任务子集：T032, T033, T034, T035, T036（与 tasks.md 勾选一一对应：是；**[X] 36/36，unchecked 0**）
- [X] 跳过语义确认：是（本批为收口；未执行 spec 其他范围）

## 变更与提交

- commit 哈希：`c2ae127`（`feat(003): B8 Polish …（T032–T036）`）；本报告 + skill-runs 随紧随其后的状态提交
- 变更文件清单（15 files：12 修改 + 3 新增；另含 003 验收证据目录）：
  - `renderer/i18n/zh-CN.ts`（新增）— 003 全量文案（模型/凭证/OAuth/用量/切换/生成中/状态），值与原内联文案完全一致
  - `renderer/models/{ProviderRow,ModelList,ModelsSection,CredentialCreateModal,ModelSelect,AgentSelect}.tsx`（修改）— 引用 zhCN（仅文案替换，行为/断言值不变）
  - `renderer/context-panel/UsageCard.tsx`、`renderer/sessions/{MessageItem,ChatHeader,Composer}.tsx`、`renderer/sessions/parts/SwitchNotice.tsx`（修改）— 同上
  - `apps/desktop/e2e/us8-models-usage.spec.ts`（修改）— 新增 Polish 场景：三档窗口截图、状态取证、性能测量、重启用量一致（共 8 场景）
  - `.sdd/features/003-model-and-usage/acceptance/`（新增）— `performance.json`、8 张截图、`quickstart-evidence.md`、`acceptance-matrix.md`
  - `specs/003-model-and-usage/tasks.md`（修改）— 仅勾选 T032–T036
- **未提交的工作区改动（非本批产出）**：全量 E2E 中 002 的 `us7-ui-ux` 回归按既有行为重写了 `.sdd/features/002-workspace-chat-core/acceptance/*.png`（12 张二进制）。属 E2E 运行副作用，不在本批写边界，**未提交**，由 lead 决定是否接受该基线刷新。

## 验证（档位：L0/L1/L2 + us8 全场景 + 全量 E2E 一轮 + build）

- **L0**：`npm run typecheck` → PASS（exit 0）｜`npm run lint` → PASS（exit 0）
- **L1**：`npm run test:unit` → **desktop 553/553（67 files）**；**shared 77/77（5 files）**
- **L2**：`npm run test:integration` → **21 passed / 1 skipped（22；7 files）**
- **L4**：`npm run build -w @riccon/desktop` → PASS；**启动探针**：全量 E2E 每用例真实启动 Electron 并等待引擎就绪（us1-shell-engine 亦在其中），一轮通过。
- **L5 全量（一轮，最终 HEAD）**：`npm run test:e2e -w @riccon/desktop` → **29 passed（4.1m）**（001/002/003 全部 spec；含 us8 8 场景）
- **us8 全场景（全量套件内耗时）**：US1 7.1s；US2 持久化 10.1s；US2 临时 5.8s；US2 回退 2.7s；US3 切换 10.9s；US3 生成中 5.0s；US4 30.9s；**Polish 11.2s** → 8 passed
- **i18n 回归**：11 个 003 组件文案改由 `zh-CN.ts` 提供（值逐字一致），受影响组件测试 **71/71** 一次通过；**未修改任何测试断言**（仅将凭证 aria-label 恢复为原文「凭证名称」，与原测试口径一致，属集中化修正而非削弱）。
- **flake 复跑**：全量 E2E 仅按预算跑一轮（4.1m，全绿，无失败需复跑）；Polish 场景先孤立跑 12.7s、全量内 11.2s 两次均绿。

原始结果摘要：

```text
typecheck_exit=0 ; lint_exit=0 ; build_exit=0
L1:  desktop Test Files 67 passed (67) | Tests 553 passed (553)
     shared  Test Files 5 passed (5)  | Tests 77 passed (77)
L2:  Test Files 7 passed (7) | Tests 21 passed | 1 skipped (22)
E2E: 29 passed (4.1m)   ｜ us8: 8 passed
```

## T032 性能原始值（SC-007，`acceptance/performance.json`）

| 指标 | 实测 | 阈值 | 结果 | 测量口径 |
|---|---|---|---|---|
| 模型页签首载 | **689 ms** | ≤2000 | PASS | 点击设置→模型页签→首个 Provider 行可见 |
| 切换请求往返 | **608 ms** | ≤1000 | PASS | 选择目标模型→头部徽标文本更新 |
| usage 事件→右栏呈现 | **37 ms** | ≤500 | PASS | 页面内 `onChatEvents` usage 事件时间戳 → MutationObserver 检测 tokens 行非零渲染（原始 `eventAt=8690.90 / renderAt=8728.30`） |

## T032 截图清单（`acceptance/screenshots/`，真实 Electron 窗口）

| 文件 | 尺寸 | 覆盖 |
|---|---|---|
| `models-1280.png` | 1280×800 | 设置-模型页签（四态/凭证/模型列表） |
| `state-disabled-1280.png` | 1280×800 | 未认证模型置灰+原因 |
| `state-empty-1280.png` | 1280×800 | 新会话空态（$0.0000） |
| `state-loading-1280.png` | 1280×800 | 目录刷新 loading 瞬间 |
| `state-error-1280.png` | 1280×800 | 凭证校验错误态 |
| `chat-1024.png` | 1024×768 | Composer 选择器/头部徽标/切换提示/用量卡 |
| `chat-960.png` | 960×640 | 窄屏对话+右栏用量+消息级用量 |
| `chat-restart-usage-960.png` | 960×640 | 重启后用量一致 |

## T035 quickstart 证据

`.sdd/features/003-model-and-usage/acceptance/quickstart-evidence.md`：命令档位结果 + 8 条手工路径逐项证据（E2E 场景/截图/断言）+ 性能数据 + 状态覆盖说明（empty/loading/error/disabled 各≥1 取证）；`acceptance-matrix.md` 映射 FR-014/FR-015/FR-017/SC-007（预审状态，终局 auditor 复核）。

## T036 收尾核对

- tasks.md：**36/36 全勾选**（T001–T036，unchecked=0，实测 `grep -c`）。
- 批次报告：B1–B7 已存在（`.sdd/state/batches/003-model-and-usage/`），B8 即本文件（写入后齐全）。
- 变更边界：本批仅改 renderer/i18n、003 文案相关组件、e2e/us8、003 acceptance 证据、tasks 勾选；未改 main/preload/shared 实现、002 组件语义、spec/plan/checklists。
- 归档准备：B1–B8 报告与 acceptance 证据可直接归档；实际归档与 `current.json` 基线/下一步更新属 lead（门③后），本角色不写 `current.json`。

## skill 执行证据

- 派发路径：**MCP**（`dispatch_path=MCP`）
- 执行 skill：speckit-implement
- Skill 工具调用：**是**（`skill_invoked=yes`）｜时间：2026-12-02 14:57｜args 摘要：`feature=specs/003-model-and-usage; scope=T032,T033,T034,T035,T036`；显式收窄「Polish 收口 + 全量 E2E 一轮 + us8」
- 通道：`Skill工具`（真实调用，无降级）
- 每批重新调用确认：是（本批首个执行动作）
- hook：`.specify/extensions.yml` → `hooks: {}` → **hooks no-op**
- 协议脚本：`check-prerequisites.ps1 -Json -RequireTasks -IncludeTasks`（钉住 + NO_PERSIST=1）→ ok；checklist 16/16、47/47 → PASS
- skill-runs 记录：`.sdd/state/skill-runs/003-model-and-usage.md` 第 19 行（builder B8 行）

## 实现说明与偏差

- **i18n 范围**：按 T033 覆盖 `renderer/models/**`、sessions 的 003 新增部分（ChatHeader/Composer picker/MessageItem 用量/SwitchNotice）、UsageCard。`App.tsx` 的 `defaultModelFallback` 提示文案未抽取（B8 写边界不含 App；该文案属 003 但留在原处，后续如需强制集中可在 i18n 批次收尾时补，或由 T033 复核接受）。
- **E2E 状态覆盖口径**：disabled=置灰模型截图+单测；empty=新会话用量空态；error=凭证表单校验错误；loading=刷新瞬态。真实引擎下「目录 IPC 错误」无法稳定制造，error 态以表单错误+组件单测覆盖，已在 quickstart 证据记录。
- **002 验收截图副作用**：全量 E2E 重写 002 截图，未提交（见 §变更）。
- **规格疑点**：无。

## 问题与风险

- **R1 交接 lead/auditor**：002 acceptance 截图被 E2E 重写（未提交）；若接受新基线需单独纳入 002 证据维护（非 003 写边界）。
- **R2 交接 T033 残留**：App fallback 文案内联（见上）。
- **R3**：全量 E2E 只跑一轮（符合预算；若 auditor 需 flake 判定可重跑，预计 4–5 分钟）。
- **风险**：无阻塞项。

## 边界自检

- 事实源（.sdd 除 003 证据/台账/报告）未修改：是 ｜ spec/plan/checklists/constitution 未修改：是
- 写入边界：i18n/**、models/**、sessions 003 文案、context-panel/**、e2e/us8、003 acceptance、tasks 勾选：是
- 002 acceptance 截图变化未提交（E2E 副作用）：是
- tasks.md 仅勾选 T032–T036（全 36）：是

## 上下文状态

- 是否紧张/曾被压缩：否（本批长任务，未压缩）
- 003 实现批次 B1–B8 完成；建议 lead 进入 converge（auditor）与新会话轮换（R-SES-04）。
