# 批次报告：003-model-and-usage / builder / B9（T037 flake 修复）

- 批次幂等号：003-B9-ccfd32ad（简报规范化串 `feature=003-model-and-usage;batch=B9;scope=T037;dispatch=MCP;role=builder` 的 sha256 前 8 位；lead 派发号 003-B9）
- 执行会话：sessionId d65dde53-a3bd-5b83-a38b-40fe114c727b（接续：B8 核验 flake 判定后 lead 派发 B9）
- 分支：003-model-and-usage ｜ 起始 HEAD：63a4214（期间 lead 派发提交 bdbab5e 落地，仅 .sdd/state）｜ 代码提交 HEAD：fac010279cb369b22187c6667f8a0910229384ac
- 本批任务子集：T037（与 tasks.md 勾选一一对应：是；**[X] 37/37，unchecked 0**）
- [X] 跳过语义确认：是（仅 T037；未触碰产品代码/其他测试）

## 修复说明（R-TST-04 flake）

- **失败现象（lead B8 核验）**：全量 E2E 28/29，us8 Polish 场景 `getByLabel('中断生成').toBeVisible(30s)` 超时；失败快照显示助手回复已完成、状态空闲、用量正常 → mock 响应过快导致瞬时 busy 按钮未被捕获（时序缺陷，非产品缺陷）。
- **修复**（`apps/desktop/e2e/us8-models-usage.spec.ts` Polish 场景）：
  - 移除发送后的瞬时断言 `中断生成 toBeVisible(30s)`。
  - 改为**结果导向**：等待助手回复文案 `Polish 用量回复` 可见（60s）→ 用量卡 `usage-token-input > 0`（既有 `expect.poll` 保留）→ usage 事件→渲染探针读取 → 消息级 `message-usage` 出现。
  - 在切换/截图前追加 `中断生成 toBeHidden(60s)`：这是**稳定态等待**（按钮不出现也会立即满足），用于保证空闲后再切换，不承担瞬时可见性断言。
  - 中断按钮的可见性覆盖保留在 US3「生成中禁止切换」场景（mock `hang` 制造可控 busy），不重复。
- 三档截图、切换往返时延、usage 渲染探针、重启后用量一致逻辑均保持原样。

## 变更与提交

- commit 哈希：`fac0102`（`test(003): B9 修复 us8 Polish 瞬时断言 flake（T037）`）；本报告 + skill-runs 随紧随其后的状态提交
- 变更文件：`apps/desktop/e2e/us8-models-usage.spec.ts`、`specs/003-model-and-usage/tasks.md`（勾选 T037）
- **未提交（运行副作用）**：002 `acceptance/*.png`（12 张，002 us7 E2E 重写）与 003 `acceptance/screenshots/*.png` + `performance.json`（Polish 场景重跑重生成）。按简报要求不提交；committed 基线仍为 B8 版本。最新（未提交）性能值：首载 671ms / 切换 575ms / usage 37ms（均达阈值）。

## 验证（原始结果）

- **L0**：`npm run typecheck` → PASS（exit 0）｜`npm run lint` → PASS（exit 0）
- **Polish isolated ×2**（apps/desktop；`npx playwright test --config e2e/playwright.config.ts us8-models-usage.spec.ts -g "Polish"`）：
  - 第 1 次：**1 passed（12.1s；suite 12.8s）**
  - 第 2 次：**1 passed（12.3s；suite 12.8s）**
- **us8 全场景 ×1**（`npm run test:e2e -w @riccon/desktop -- us8`）：**8 passed（1.1m）**
  - US1 6.9s；US2 12.9s/5.2s/2.8s；US3 13.6s/6.3s；US4 7.0s；**Polish 11.3s**
- 失败复跑判定：本批无失败；Polish 修复后连续 3 次运行（isolated×2 + 全场景内 1 次）全部通过。

原始结果摘要：

```text
typecheck_exit=0 ; lint_exit=0
Polish: run1 1 passed (12.1s) ; run2 1 passed (12.3s)
us8:   8 passed (1.1m)
```

## skill 执行证据

- 派发路径：**MCP**（`dispatch_path=MCP`）
- 执行 skill：speckit-implement
- Skill 工具调用：**是**（`skill_invoked=yes`）｜时间：2026-12-02 15:20｜args 摘要：`feature=specs/003-model-and-usage; scope=T037`；显式收窄「仅 T037；Polish×2 + us8 全场景；不提交截图副作用」
- 通道：`Skill工具`（真实调用，无降级）
- 每批重新调用确认：是（本批首个执行动作）
- hook：`.specify/extensions.yml` → `hooks: {}` → **hooks no-op**
- 协议脚本：`check-prerequisites.ps1 -Json -RequireTasks -IncludeTasks`（钉住 + NO_PERSIST=1）→ ok；checklist 16/16、47/47 → PASS
- skill-runs 记录：`.sdd/state/skill-runs/003-model-and-usage.md` 第 20 行（builder B9 行）

## 边界自检

- 仅修改 e2e/us8 与 tasks 勾选：是 ｜ 产品代码/其他测试/spec/plan/checklists 未改：是
- 002/003 acceptance 截图与 performance.json 运行副作用未提交：是（工作区保留，待 lead/auditor 决定最终重跑与还原）
- tasks.md：37/37 全勾选（T001–T037）

## 上下文状态

- 是否紧张/曾被压缩：否
- 建议：lead 复验（Polish×2 + us8 全场景 + 全量 E2E 一轮）后进入 converge；最终重跑将再生成 003 acceptance 证据，需在门③前确认提交基线。
