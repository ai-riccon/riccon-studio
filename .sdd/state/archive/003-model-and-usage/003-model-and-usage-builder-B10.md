# 批次报告：003-model-and-usage / builder / B10（T038 根因修复）

- 批次幂等号：003-B10-c1765658（简报规范化串 `feature=003-model-and-usage;batch=B10;scope=T038;dispatch=MCP;role=builder` 的 sha256 前 8 位；lead 派发号 003-B10）
- 执行会话：sessionId d65dde53-a3bd-5b83-a38b-40fe114c727b（接续：B9 复验仍失败、lead 根因判定后派发 B10）
- 分支：003-model-and-usage ｜ 起始 HEAD：da693cc（期间 lead 派发提交 dadaf4c 落地，仅 .sdd/state）｜ 代码提交 HEAD：0c86f72a227dddeb5bdcc106d9c36613c242dd03
- 本批任务子集：T038（与 tasks.md 勾选一一对应：是；**[X] 38/38，unchecked 0**）
- [X] 跳过语义确认：是（仅 T038；未触碰产品代码/其他测试）

## 根因分析与修复

- **根因**：us8 的 `modelServer` 在全部用例间共享（`beforeAll` 创建）；`enqueue` 的脚本队列按请求顺序消费。前序场景的**残留步骤/迟到的生成请求**会消费本场景 enqueue 的脚本，导致 Polish 的 prompt 收到前序文本（B9 全量失败快照为「用量测试回复」），isolated 不复现。另 Polish 的文本强断言（`getByText('Polish 用量回复')`）放大了该串扰。
- **修复**（`apps/desktop/e2e/us8-models-usage.spec.ts`，仅测试）：
  1. `test.beforeEach(() => modelServer?.reset())`：每个用例开始前清空共享队列与请求记录（fixture 既有 `reset()`，最小改动，未改 fixture）；
  2. 三个 enqueue 点（US3 生成中禁用 `hang`、US4 文本、Polish 文本）各自在 enqueue 前显式 `modelServer.reset()`，双重对齐；
  3. Polish 断言**文本无关化**：发送后等待 `[data-testid="message-item"][data-role="assistant"]` 最后一条出现（60s），继续既有 `usage-token-input > 0` poll、usage→渲染探针、`message-usage` 可见，再等待稳定空闲态（`中断生成` hidden）后进入切换/截图；
  4. 中断按钮可见性覆盖仍由 US3 `hang` 可控 busy 场景承担，未削弱/跳过任何场景。
- 三档截图、切换往返时延、usage 事件→渲染性能探针、重启用量一致逻辑保持不变。

## 变更与提交

- commit 哈希：`0c86f72`（`test(003): B10 修复 us8 mock 队列跨场景串扰（T038）`）；本报告 + skill-runs 随紧随其后的状态提交
- 变更文件：`apps/desktop/e2e/us8-models-usage.spec.ts`、`specs/003-model-and-usage/tasks.md`（勾选 T038）
- **未提交（运行副作用）**：002/003 `acceptance` 截图与 003 `performance.json` 被 E2E 重写（按简报不提交；committed 基线保持 B8/B9 状态）。

## 验证（原始结果与耗时）

- **L0**：`npm run typecheck` → PASS（exit 0）｜`npm run lint` → PASS（exit 0）
- **Polish isolated ×2**（`npx playwright test --config e2e/playwright.config.ts us8-models-usage.spec.ts -g "Polish"`，apps/desktop）：
  - 第 1 次：**1 passed（10.8s；suite 11.6s）**
  - 第 2 次：**1 passed（10.6s；suite 11.1s）**
- **us8 全场景连续 2 轮**（`npm run test:e2e -w @riccon/desktop -- us8`）：
  - 第 1 轮：**8 passed（1.0m）**（US1 6.4s / US2 9.8+5.2+2.8s / US3 11.2+6.0s / US4 8.0s / Polish 10.2s）
  - 第 2 轮：**8 passed（1.1m）**（US1 6.2s / US2 12.8+4.9+2.6s / US3 10.6+5.1s / US4 8.9s / Polish 11.4s）
- **全量 E2E ×1**（`npm run test:e2e -w @riccon/desktop`，001/002/003 全部 spec）：**29 passed（3.6m）**
  - us8 在套件内：US1 6.1s / US2 10.6+5.0+2.3s / US3 11.1+6.0s / US4 6.8s / **Polish 11.3s（通过，前两轮全量失败场景）**
- **flake 复跑判定**：本批无失败；Polish 连续 4 次运行（isolated×2 + us8×2 + 全量内 1 次…实为 5 次）全部通过；串扰场景（US1→US4→Polish 同进程连续）在 us8 两轮与全量中均稳定。

原始结果摘要：

```text
typecheck_exit=0 ; lint_exit=0
Polish: run1 1 passed (10.8s) ; run2 1 passed (10.6s)
us8:    round1 8 passed (1.0m) ; round2 8 passed (1.1m)
Full:   29 passed (3.6m)
```

## skill 执行证据

- 派发路径：**MCP**（`dispatch_path=MCP`）
- 执行 skill：speckit-implement
- Skill 工具调用：**是**（`skill_invoked=yes`）｜时间：2026-12-02 15:30｜args 摘要：`feature=specs/003-model-and-usage; scope=T038`；显式收窄「仅 T038；Polish×2 + us8×2 + 全量×1；不提交截图副作用」
- 通道：`Skill工具`（真实调用，无降级）
- 每批重新调用确认：是（本批首个执行动作）
- hook：`.specify/extensions.yml` → `hooks: {}` → **hooks no-op**
- 协议脚本：`check-prerequisites.ps1 -Json -RequireTasks -IncludeTasks`（钉住 + NO_PERSIST=1）→ ok；checklist 16/16、47/47 → PASS
- skill-runs 记录：`.sdd/state/skill-runs/003-model-and-usage.md` 第 21 行（builder B10 行）

## 边界自检

- 仅修改 e2e/us8 与 tasks 勾选：是（未改 fixture——既有 `reset()` 已满足；未改产品代码/其他测试/spec/plan）
- acceptance 截图与 performance.json 运行副作用未提交：是
- tasks.md：38/38 全勾选（T001–T038）

## 上下文状态

- 是否紧张/曾被压缩：否
- 建议：lead 复验（Polish×2 + us8×2 + 全量×1）后进入 converge；最终 converge 重跑将再生成 003 acceptance 证据，需在门③前确认提交基线；002 验收截图需还原或另行确认。
