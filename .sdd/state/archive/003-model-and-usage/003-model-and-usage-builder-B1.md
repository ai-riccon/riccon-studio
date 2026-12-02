# 批次报告：003-model-and-usage / builder / B1

- 批次幂等号：003-B1-aee25095（简报规范化串 `feature=003-model-and-usage;batch=B1;scope=T001-T004;dispatch=MCP;role=builder` 的 sha256 前 8 位；lead 派发号 003-B1）
- 执行会话：sessionId d65dde53-a3bd-5b83-a38b-40fe114c727b（新开：lead 派发 B1，current.json 登记）
- 分支：003-model-and-usage ｜ 起始 HEAD：225480d ｜ 代码提交 HEAD：9b596c269d787a4c689cd656a7de0abad34fa7f9
- 本批任务子集：T001, T002, T003, T004（与 tasks.md 勾选一一对应：是）
- [X] 跳过语义确认：是（本批外任务 T005–T036 未触碰：是）

## 变更与提交

- commit 哈希：`9b596c2`（代码/测试/tasks 勾选）；本报告 + skill-runs 状态随紧随其后的状态提交入库
- 变更文件清单（14 files，+845/−21）：
  - `packages/shared/src/chat.ts`（修改）— 003 视图类型、UsageEvent、SessionEvent/SessionEventKind 扩展、Step/Message 用量、请求输入、3 常量
  - `packages/shared/src/engine.ts`（修改）— DefaultModelSetting/AppSettingsModels、AppSettings(.View/.Patch).models（可选）、createDefaultAppSettings 默认 null、RErrorCode +5 MODEL_*
  - `packages/shared/src/ipc-contract.ts`（修改）— 12 调用通道 + `models:invalidate` + `SettingsTab += 'models'` + 常量清单
  - `packages/shared/src/__tests__/model-types.test.ts`（新增）— T001/T002 契约测试
  - `packages/shared/src/__tests__/errors.test.ts`（修改）— +MODEL_* 码断言（只增）
  - `packages/shared/src/__tests__/ipc-contract.test.ts`（修改）— 通道清单 + 003 载荷/设置断言（只增）
  - `apps/desktop/src/preload/bridge.ts`（修改）— `models.*`、`chat.switchModel/switchAgent`、`onModelsInvalidate`
  - `apps/desktop/src/preload/global.d.ts`（修改）— 文档同步（表面随 RicconBridge 派生）
  - `apps/desktop/src/preload/__tests__/bridge.test.ts`（修改）— 全桥方法/订阅覆盖扩展
  - `specs/003-model-and-usage/tasks.md`（修改）— 仅勾选 T001–T004
  - 闭包同步（见「边界偏差」）：`apps/desktop/tests/integration/ipc-contract.test.ts`、`apps/desktop/src/main/ipc/__tests__/contract.test.ts`、`apps/desktop/src/main/ipc/__tests__/chat.test.ts`、`apps/desktop/src/renderer/App.tsx`（均修改）

## 验证（档位：L1 全量 + L2 闭包定向）

选择集来源：`.sdd/testing-standards.md` 闭包映射（`packages/shared/**` → shared 单测 + 全部引用该包的测试；`apps/desktop/src/preload/**` → preload 契约测试 + IPC 契约全集 + typecheck）+ 横切清单（IPC 契约/共享类型 → 加宽，converge 必查 002 E2E）。

- **L0**：`npm run typecheck` → PASS（desktop 3 配置 + shared；exit 0）｜`npm run lint` → PASS（exit 0，无告警）
- **L1**：`npm run test:unit` → **427/427 passed（49 files）**；修复后连续两次全绿（12:58:30 / 13:00 复跑）
- **L1-shared（补充）**：`cd packages/shared && npx vitest run` → **71/71 passed（5 files）**
  - 仓库未接线 shared 的 npm test 脚本（见风险 R4），按闭包要求显式执行
- **L2**：`npm run test:integration` → **20 passed / 1 skipped（21；7 files）**，与基线一致；含 `tests/integration/ipc-contract.test.ts` 5/5（桥全通道枚举 + 装配 smoke）
- **新增测试明细**：
  - `packages/shared/src/__tests__/model-types.test.ts`：15 用例（常量/Provider 四态/AuthMethod 5 类/FormField/Credential 键集脱敏/Model cost/Agent mode/OAuth attempt 键集无 token/status/TokenUsage/UsageEvent∈ChatEvent/SessionEvent model-agent/Step·Message 用量/请求输入/默认模型设置不 bump schema）
  - `errors.test.ts`：4 → 6（+2：MODEL_* 类型层 + isRError）
  - `ipc-contract.test.ts`：9 → 13（+4：模型通道载荷/切换通道/空载荷事件与页签/settings models）
  - `bridge.test.ts`：无新增用例，扩展现有两用例断言（模型面全通道映射、订阅清单 + onModelsInvalidate 触发）
- **flake 复跑**：无 flake。过程性红→绿为确定性契约传播（见偏差），非随机失败；修复后 L1 复跑、L2 均稳定。
- **残留清理**：无容器/卷/临时数据；settings 相关集成用 mkdtemp 自清理（既有机制）；`/tmp/*.log` 为本地会话日志，未入仓库。

原始结果摘要：

```text
typecheck_exit=0 ; lint_exit=0
L1:  Test Files 49 passed (49) | Tests 427 passed (427)
shared: Test Files 5 passed (5) | Tests 71 passed (71)
L2:  Test Files 7 passed (7) | Tests 20 passed | 1 skipped (21)
```

## skill 执行证据

- 派发路径（简报给定）：**MCP**（`dispatch_path=MCP`）
- 执行 skill：speckit-implement
- Skill 工具调用：**是**（`skill_invoked=yes`）｜时间：2026-12-02 12:52｜args 摘要：`feature=specs/003-model-and-usage; scope=T001,T002,T003,T004`；显式收窄「仅执行 T001–T004，T005–T036 禁止；checklist 未勾选即停并报告，禁止 yes 继续」
- 通道：`Skill工具`（真实调用，无降级）
- 每批重新调用确认：是（本会话首个执行动作；未以历史上下文替代）
- hook 检查：`.specify/extensions.yml` → `hooks: {}` → **hooks no-op**
- 协议脚本：`check-prerequisites.ps1 -Json -RequireTasks -IncludeTasks`（`SPECIFY_FEATURE_DIRECTORY=specs/003-model-and-usage` 钉住、`SPECIFY_FEATURE_NO_PERSIST=1`）→ `FEATURE_DIR` + `AVAILABLE_DOCS(research/data-model/contracts/quickstart/tasks)` ok
- checklist 门禁（只读扫描）：requirements 16/16、model-usage 47/47（0 unchecked）→ PASS，未触发提问分支
- skill-runs 记录：`.sdd/state/skill-runs/003-model-and-usage.md` 第 12 行（builder 行，含 dispatch_path/skill_invoked/通道）
- 偏差说明：skill 默认语义为「执行 tasks.md 全部任务」，本批按 R-SKL-06 显式收窄至 T001–T004；skill 结束语义若声称全部完成，以本报告范围为准。

## 边界偏差（需 lead 裁决）

B1 的 shared 契约/通道先行导致 4 处批次外文件的**最小闭包同步**（不改功能语义；不做则 L0/L1/L2 必红）：

1. **D1 `apps/desktop/tests/integration/ipc-contract.test.ts`**（测试）：桥全通道枚举新增 003 调用面；装配 smoke 的 `expected` 过滤新增 T011 待实现两条 chat:switch*（契约闭包「IPC 契约测试全集」要求）。
2. **D2 `apps/desktop/src/main/ipc/__tests__/contract.test.ts`**（测试）：事件通道精确清单 + `models:invalidate`（只增同步）。
3. **D3 `apps/desktop/src/main/ipc/__tests__/chat.test.ts`**（测试，**临时弱化申报**）：`CHAT_SWITCH_CHANNELS_PENDING_T011` allowlist 排除 `chat:switchModel/chat:switchAgent`（handler 属 T011/B2），并保留「二者必须在契约中」的正向断言。**T011 合并后必须移除 allowlist/过滤并恢复全量断言**；修改既有测试按宪法 VI 需 lead 裁决。
4. **D4 `apps/desktop/src/renderer/App.tsx`**（生产代码，**最小类型同步**）：`useState<SettingsTab>('engine')` + import（原为手写四元联合，`SettingsTab += 'models'` 后类型不兼容）。无功能/UI 行为变化；「模型」页签 UI 仍属 T018。

## 问题与风险

- **待决 1（R-SEC-01 裁决）**：D3 的临时 allowlist 是否可接受至 T011；若不可，需 lead 调整批次切分（例如把 chat:switch* 契约与注册同批）。
- **R1 交接 B2/T005**：B1 中 `AppSettings.models` 为可选字段（旧配置兼容），`normalizeSettings/applySettingsPatch/toSettingsView` 尚未读写 models（属 T005）。当前 `settings:update({models})` 会被静默忽略——B4 前 T005 必补齐，否则默认模型不持久。
- **R2 契约最终态**：`AppSettingsView.models` 暂为可选（T005 起恒返回）；auditor 核对契约「settings:get 含 models」时以 T005 后行为为准。
- **R3 常量缺口**：data-model §一 `MODEL_LIST_PAGE_SIZE=500` 无任务落点（T001 明确仅 3 常量）；建议 T007 使用时补入或回源修订 tasks/data-model。
- **R4 测试基建缺口（repo 现状，非本批引入）**：root `npm run test:unit` 仅执行 desktop（49 files），`packages/shared/src/__tests__` 5 文件未接线任何 npm 脚本（`packages/shared/package.json` 无 test 脚本）。本批已显式执行 shared 71/71；但 **L3 `npm run test:all` 同样不会跑 shared 测试**，建议 lead 在 B2 或基线修复（package.json 不在本批写界）。
- **规格疑点**：无（字段名/通道名/错误码已逐字对照 data-model.md 与 contracts/ipc-contract.md）。
- **风险**：契约先行 + handler 待 B2 属计划内（registry 未注册通道返回结构化 RError，不影响现有功能）。

## 边界自检

- 事实源（.sdd/requirements、architecture、adr、testing-standards、lessons）未修改：是
- spec.md / plan.md / assessment.md / constitution 未修改：是 ｜ checklists 未修改：是
- tasks.md 仅勾选 T001–T004（未改语义内容）：是
- 本批外任务未实现：是（models gateway/oauth/ipc 注册/事件映射/渲染组件均未动）
- 他人在工作区的未提交改动：无（起始工作区干净，HEAD 225480d）

## 上下文状态

- 是否紧张/曾被压缩：否
- B2 可同会话续跑；若 lead 偏好隔离批次会话亦可新开（无压缩交接负担）。
