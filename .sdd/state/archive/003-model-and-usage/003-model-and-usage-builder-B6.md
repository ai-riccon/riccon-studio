# 批次报告：003-model-and-usage / builder / B6

- 批次幂等号：003-B6-0a2035c5（简报规范化串 `feature=003-model-and-usage;batch=B6;scope=T024-T028;dispatch=MCP;role=builder` 的 sha256 前 8 位；lead 派发号 003-B6）
- 执行会话：sessionId d65dde53-a3bd-5b83-a38b-40fe114c727b（接续：B5 核验通过后 lead 派发 B6）
- 分支：003-model-and-usage ｜ 起始 HEAD：0614b76（期间 lead 派发提交 df28d5f 落地，仅 .sdd/state）｜ 代码提交 HEAD：a44ff056602f20bf4951db5bb5d9ffef921875aa
- 本批任务子集：T024, T025, T026, T027, T028（与 tasks.md 勾选一一对应：是；[X] 共 28）
- [X] 跳过语义确认：是（T001–T023 已完成未重做；T029–T036 未触碰）

## 变更与提交

- commit 哈希：`a44ff05`（`feat(003): B6 US3 …（T024–T028）`）；本报告 + skill-runs 随紧随其后的状态提交
- 变更文件清单（13 files：6 修改 + 7 新增）：
  - `renderer/models/ModelSelect.tsx`（新增）— 按 provider 分组选项（分组视觉保留）、enabled 置灰（标签含「不可用」）、生成中 disabled + 文案「生成中，暂不可切换」
  - `renderer/models/AgentSelect.tsx`（新增）— 排除 subagent/hidden；生成中 disabled + 文案
  - `renderer/sessions/parts/SwitchNotice.tsx`（新增）— 识别 B3 system 文本（`已切换模型至 <id>` / `已切换 Agent 至 <id>`）并渲染细线居中提示（role=note）
  - `renderer/sessions/switch-actions.ts`（新增）— 切换编排：busy 不发请求；RError/异常 → rollback 原值 + error；成功返回快照
  - `renderer/sessions/ChatHeader.tsx`（修改）— 模型/Agent 只读徽标（store 同源 label）+ switching aria-busy；无 label 时保持 002 结构
  - `renderer/sessions/MessageItem.tsx`（修改）— system 消息先尝试 SwitchNotice，否则既有 SystemNote
  - `renderer/sessions/Composer.tsx`（修改）— 可选 `toolbar` 插槽（不传时 002 行为完全不变）
  - `renderer/sessions/ChatPane.tsx`（修改，最小接线）— 加载 models/agents + invalidate 重拉；切换处理（busy 防御/失败提示/成功后触发消息刷新以渲染切换提示）；Header/Composer 注入
  - `apps/desktop/e2e/us8-models-usage.spec.ts`（修改）— US3 两场景（切换生效/提示/重启持久；生成中禁用）
  - 测试（新增）：`renderer/models/__tests__/model-select.test.tsx`（6）、`renderer/sessions/__tests__/chat-header.test.tsx`（3）、`.../switch-notice.test.tsx`（4）、`.../switch-failure.test.tsx`（4）、`main/chat/__tests__/switch-errors.test.ts`（3）
  - `specs/003-model-and-usage/tasks.md`（修改）— 仅勾选 T024–T028

## 验证（档位：L1 全量 + L2 闭包 + us8 E2E）

- **L0**：`npm run typecheck` → PASS（exit 0）｜`npm run lint` → PASS（exit 0）
- **L1**：`npm run test:unit` → **desktop 542/542（65 files）**；**shared 76/76（5 files）**
- **L2**：`npm run test:integration` → **21 passed / 1 skipped（22；7 files）**
- **L4（E2E 前置）**：`npm run build -w @riccon/desktop` → PASS
- **L5（仅 us8）**：`npm run test:e2e -w @riccon/desktop -- us8` → **6 passed（47.3s）**
  - 分场景：US1 7.2s；US2 持久化+重启 12.7s；US2 临时选择 5.1s；US2 失效回退 2.7s；**US3 切换+提示+重启 10.9s**；**US3 生成中禁用 8.1s**
  - 单测复跑：US3 切换 11.0s、生成中 6.2s → 与全套一致，无 flake
- **E2E 环境演进**：us8 的 XDG_CONFIG_HOME 临时配置现于 `beforeAll` 用 `createMockModelServer()` 动态 baseURL 写入（两 mock provider 指向真实 mock SSE 服务）；afterAll 关闭服务并清理。生成中禁用场景使用 mock `hang` 步骤制造可控 busy；停止后释放。
- **新增测试明细**：desktop +20（model-select 6、chat-header 3、switch-notice 4、switch-failure 4、switch-errors 3）＝522→542；shared/L2 无变化。
- **flake 复跑**：无 flake。过程性失败均为 E2E 定位/时序（下拉关闭动画导致多实例严格模式、默认模型解析早于 config provider 模型预热 → 改为等待 Echo enabled），修复后全套一次通过。

原始结果摘要：

```text
typecheck_exit=0 ; lint_exit=0 ; build_exit=0
L1:  desktop Test Files 65 passed (65) | Tests 542 passed (542)
     shared  Test Files 5 passed (5)  | Tests 76 passed (76)
L2:  Test Files 7 passed (7) | Tests 21 passed | 1 skipped (22)
E2E: 6 passed (47.3s)
```

## skill 执行证据

- 派发路径：**MCP**（`dispatch_path=MCP`）
- 执行 skill：speckit-implement
- Skill 工具调用：**是**（`skill_invoked=yes`）｜时间：2026-12-02 14:08｜args 摘要：`feature=specs/003-model-and-usage; scope=T024,T025,T026,T027,T028`；显式收窄「仅 T024–T028，T029–T036 禁止；checklist 未勾选即停；只跑 us8」
- 通道：`Skill工具`（真实调用，无降级）
- 每批重新调用确认：是（本批首个执行动作）
- hook：`.specify/extensions.yml` → `hooks: {}` → **hooks no-op**
- 协议脚本：`check-prerequisites.ps1 -Json -RequireTasks -IncludeTasks`（钉住 + NO_PERSIST=1）→ ok；checklist 16/16、47/47 → PASS
- skill-runs 记录：`.sdd/state/skill-runs/003-model-and-usage.md` 第 17 行（builder B6 行）

## 实现说明与偏差

- **D1 ChatPane 最小接线**（超出字面边界、属任务必要）：T024/T025 的 Composer 工具栏与 Header 徽标必须在 ChatPane 组装；未改其 002 发送/权限/分页语义（toolbar 为新可选 prop；models 加载失败静默降级）。
- **切换成功后的提示显现**：main B3 的 model-switched/agent-switched 仅经 `message.list` 映射（非 `chat:events`）；成功切换后调用既有 `onAfterSend` 刷新消息页，使提示即时可见（不改 main）。
- **T026 识别方式**：按 B3 实际映射（system 单 text：「已切换模型至 <id>」/「已切换 Agent 至 <id>」）正则识别；提示 target 为引擎 id（显示名美化留 T033/后续）。
- **模型分组**：ModelSelect 使用 AntD 分组 options（视觉分组；无搜索）；B5 NoSessionModelPicker 维持扁平可搜索（其 D4 结论不变）。
- **规格疑点**：无新增（切换校验位置与错误码遵循 B3 R4/contracts）。

## 既有测试修改声明

- 无既有断言修改/删除；新增测试文件与新增可选 props（ChatHeader/Composer）均向后兼容。

## 问题与风险

- **R1 交接 T029/T030**：用量卡片/消息用量将复用 events store 的 `sessionUsage`/overlay cost·tokens（B3 已就绪）。
- **R2 交接 T032/T033**：us8 仍无截图（T032）；切换提示/徽标文案内联，T033 抽取 i18n。
- **R3 Agent 提示 target**：引擎 agent-switched 消息为 agent id；展示名美化可在 T033/T026 视觉细化统一。
- **R4 工作区非本批改动**：执行期间 `.qoder/skills/**`、`.specify/**`（含 .cache）出现宿主/Skill 同步改动，**非本批产出，未提交**；仅提交批内文件（已核对 `git status`）。
- **风险**：无阻塞项；E2E 依赖 mock server 与 models.dev 预热（已等待 Echo enabled）。

## 边界自检

- 事实源（.sdd 除台账/报告）未修改：是 ｜ spec/plan/checklists/constitution 未修改：是
- 写入边界：批内文件 + D1 最小接线；preload/context-panel/其余 e2e 未改：是
- tasks.md 仅勾选 T024–T028：是
- 他人在工作区的未提交改动：`.qoder/**`、`.specify/**` 宿主同步改动存在（未代提交）
- E2E 残留：mock server 已关闭；临时 config/workspace 删除；引擎/userData 由 fixture 清理

## 上下文状态

- 是否紧张/曾被压缩：否（本批执行较长，但上下文未压缩）
- B7（T029–T031，US4）可同会话续跑；若 lead 偏好隔离亦可新开。
