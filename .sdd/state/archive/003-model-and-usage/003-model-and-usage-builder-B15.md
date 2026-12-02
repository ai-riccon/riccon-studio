# 批次报告：003-model-and-usage / builder / B15

- 批次幂等号：003-B15（简报给定；feature 全名 003-model-and-usage-B15）
- 执行会话：新开 builder 会话（依据：B14 上下文压缩，lead 按 R-SES-04 轮换；本会话未发生压缩/续跑）
- 分支：003-model-and-usage ｜ 起始 HEAD：10733ef（简报）→ 实际工作基线 50dff39（lead 派发记录提交，含 B15 派发）｜ 结束 HEAD：8fc75c2（代码/测试/tasks）+ chore 报告提交（本文件与 skill-runs，git log 可见）
- 本批任务子集：T049、T050（与 tasks.md 勾选一一对应：是，50/50）
- [X] 跳过语义确认：是（本批外任务未触碰：是；T001–T048 视为已完成未重做）

## 变更与提交
- commit 哈希：8fc75c2（产品代码/测试/tasks）+ chore 报告提交（本文件与 skill-runs，紧随其后）
- 变更文件清单：
  - `apps/desktop/src/main/chat/gateway.ts`（修改）：T049——新增 `resolveEngineDefaultModel()`（`client.model.default({location:{directory}})`；为空/异常/客户端面缺失 → null 不阻断）；`createSession` 未传 model 且引擎未持久化时回填 `SessionView.model`；`listSessions`/`getSession` 对 `info.model===undefined` 的会话同样回填（chat:refresh 快照刷新后头部/Composer 不回落「—」）；`ChatGatewayClient.model.default?` 可选（fake/旧引擎兼容）。
  - `apps/desktop/src/renderer/styles.css`（修改）：`.ric-truncate` 增加 `display:inline-block`（inline span 上 max-width/ellipsis 生效）。
  - `apps/desktop/src/renderer/models/ModelList.tsx`（修改）：名称 span 显式 `display:inline-block`（与 CSS 双保险，T050）。
  - `apps/desktop/src/main/chat/__tests__/gateway.test.ts`（修改）：+6 用例（model.default 可用/为空/异常/不查询条件/listSessions/getSession 回填）。
  - `apps/desktop/src/main/ipc/__tests__/chat-default-model.test.ts`（修改）：+1 用例（回退路径 CreateSessionResult 透出 engine model + defaultModelFallback）。
  - `apps/desktop/src/renderer/sessions/__tests__/chat-header.test.tsx`（修改）：+1 用例（session.model→目录解析→「模型：Echo」，不出现「模型：—」）。
  - `apps/desktop/src/renderer/models/__tests__/model-list.test.tsx`（修改）：既有 T046 截断用例强化断言（名称 span 必须 title 全文 + inline-block + max-width:280px；非削弱）。
  - `apps/desktop/e2e/us8-models-usage.spec.ts`（修改）：+1 用例（无默认路径：创建后与首轮对话后 header/Composer 显示 Echo）；回退用例补充 header/Composer=「Echo」断言；Polish 增加 T050 三档窗口（1280/1024/960）设置抽屉 `scrollWidth<=clientWidth`、`.ric-truncate` title=全文覆盖断言、超长模型名 `scrollWidth>clientWidth`（省略号真实生效）；全局 mock provider 增加超长名称模型 `riccon-mock/echo-longname`（仅测试数据，使截断断言具备检出能力）。
  - `specs/003-model-and-usage/tasks.md`（修改）：T049/T050 → [X]（仅此两项）。
  - `.sdd/state/skill-runs/003-model-and-usage.md`（追加 1 行）。
- 变更统计：+389/-13（产品/测试/tasks）；状态文件另计。

## 验证（档位必须标注）
- 档位：**L1 全量 + L2（简报给定命令）+ us8 E2E 1 轮**（简报档位；另见 flake 复跑说明）
- L0：`npm run typecheck` → PASS（desktop 3×tsconfig + shared，0 error）；`npm run lint` → PASS（0 告警）
- L1：`npm run test:unit` → desktop **574/574**（基线 566，+8 新增）；shared **77/77**
- L2：`npm run test:integration` → **21 passed + 1 skipped**（基线一致；skip 为既有条件跳过）
- L4（如适用）：`npm run build -w @riccon/desktop` → PASS（main/preload/renderer 构建成功）
- E2E：`npm run test:e2e -w @riccon/desktop -- us8` → **9/9 passed（48.1s）**（基线 8 场景 + 新增 T049 无默认场景；回退/Polish 场景含新增断言）
  - 两路径断言实测：①无默认（settings defaultModel=null）→ 创建后 header/`model-select` 显示 Echo，首轮对话（chat:refresh 快照）后仍为 Echo；②默认失效回退（ghost）→ 回退提示一次 + header/`model-select` 显示 Echo。
  - T050 实测：1280/1024/960 三档设置抽屉 `scrollWidth<=clientWidth`；超长名（76 字符）`scrollWidth>clientWidth` 且 `title` 全文；模型行 `.ric-truncate` title=文本。
- 新增测试明细：gateway.test.ts +6；chat-default-model.test.ts +1；chat-header.test.tsx +1；us8 +1 场景（另强化 2 场景断言）；model-list.test.tsx 既有用例强化（非新增计数）。
- flake 复跑：无失败；us8 共执行 2 轮（T050 长名断言强化前同产品代码 9/9@49.0s；最终测试资产 9/9@48.1s），未出现波动。
- 残留清理：Playwright 临时 userData/state/workspace 由 fixtures 清理（含 Windows 句柄重试）；共享 models.dev seed 缓存按 T048 设计保留；无容器/卷。
- 副作用声明：E2E 重写 003 acceptance 截图 8 张 + 新增 `models-1024.png`/`models-960.png` + `performance.json`——**全部未暂存/未提交**（工作区保持 modified 原样，请 lead/auditor 后续处置，勿误提交）。

## skill 执行证据
- 派发路径（简报给定）：MCP（`dispatch_path=MCP`）
- 执行的 skill：speckit-implement
- Skill 工具调用：**是**（`skill_invoked=yes`）｜调用时间：2026-12-02 17:02（会话开工即调用）｜args 摘要：feature=specs/003-model-and-usage；scope=T049,T050（显式禁止本批外任务）；输入引用 spec §US2 AC3 / data-model §默认模型解析 / contracts §会话创建 / converge-report §R3.2；「checklist 未勾选即停止」「截图/performance 不得提交」显式声明
- 通道（由 dispatch_path+skill_invoked 推导）：`Skill工具`
- 每批重新调用确认：是（未以“已加载/已读 SKILL.md”替代；本会话为新开会话，无历史调用可依赖）
- 降级（如有）：无
- SKILL.md 路径（宿主基目录）：`C:\Users\<user>\.qoder-cn\skills\speckit-implement\SKILL.md`
- 关键脚本输出：`check-prerequisites.ps1 -Json -RequireTasks -IncludeTasks`（SPECIFY_FEATURE_DIRECTORY 钉住 + NO_PERSIST=1）→ `FEATURE_DIR=specs\003-model-and-usage`，AVAILABLE_DOCS=[research.md,data-model.md,contracts/,quickstart.md,tasks.md]
- checklist 门：requirements 16/16、model-usage 47/47 → PASS（全勾选，无需交互）
- skill-runs 记录：`.sdd/state/skill-runs/003-model-and-usage.md`（本次追加行）
- hook 检查：`.specify/extensions.yml` 存在，`hooks: {}` → hooks no-op

## 问题与风险
- 未决问题：无
- 规格疑点：无（data-model §默认模型解析未覆盖“回退后回显解析值”，T049 按 US2 AC3 补实现；未改规格）
- 偏差（Deviations）：
  1. T049 除创建响应回填外，对 `listSessions`/`getSession` 中引擎未持久化 model 的会话同样回填引擎默认。理由：`chat:refresh` 快照会以引擎列表覆盖 renderer 会话（`hydrateSnapshot`），只回填创建响应则首轮对话后头部回落「—」，不满足 US2 AC3「界面显示实际使用值」；显式模型/已持久化模型不受影响，`model.default` 为空/异常时保持占位。E2E 已覆盖首轮后仍显示。
  2. T050 同时修 `.ric-truncate` 工具类与 ModelList 名称 inline style（双保险），避免 CSS 级联/加载顺序差异导致回归。
  3. E2E 全局 mock provider 增加超长名称模型 `echo-longname`（仅测试数据）：否则隔离环境模型名均 <280px，截断/溢出断言无检出能力；us8 全场景 9/9 无行为回归。
- 风险：① `listSessions` 在存在未持久化 model 的会话时增加一次 `model.default` 引擎调用（本地 HTTP，≤50 会话/次），性能影响可忽略但属 002 共享路径 → **建议 converge 必查 002 E2E 回归**（本批按简报档位仅跑 us8）。② 新面板截图/性能文件为副作用，未提交。

## 边界自检
- 事实源（.sdd）未修改：是（仅 state 台账与批次报告） ｜ spec.md 未修改：是 ｜ plan.md 未修改：是 ｜ assessment.md 未修改：不适用 ｜ constitution 未修改：是
- 本批外任务未触碰：是（tasks 仅勾选 T049–T050；preload/002 组件语义/其余 e2e/spec 未改）
- 发现他人在工作区的未提交改动：无（acceptance 截图/performance 为本批 E2E 副作用，未代提交）

## 上下文状态
- 是否紧张/曾被压缩：否（新开会话，未压缩）
- 若否：无轮换建议
