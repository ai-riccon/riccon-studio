# 批次报告：006-ux-debt-polish / builder / B1

- 批次幂等号：006-B1-20261203
- 执行会话：builder 子代理（MCP 派发；委派源会话 9fb89c0d-7a37-48c3-b3f9-9b230a73210c）
- 分支：006-ux-debt-polish ｜ 起始 HEAD：4888b20（派发时）｜ 结束 HEAD：5e36f1a（产品+tasks 提交）→ 1b4eed6（本报告与 skill-runs 台账提交）
- 并发说明：批次期间 lead 提交 a8e49d0（B1 派发台账：.sdd/state/current.json、.sdd/state/state-log.md）；builder 两次提交均叠加其上（5e36f1a^ = a8e49d0），未代提交他人改动
- 本批任务子集：T001, T002, T004, T005（与 tasks.md 勾选一一对应：是）
- [X] 跳过语义确认：是（本批外任务未触碰：是；T003/T006–T009 保持 `[ ]`）

## 变更与提交

- commit 哈希：5e36f1a（产品代码 + 测试 + tasks.md 勾选）
- 变更文件清单：
  - apps/desktop/src/renderer/styles.css（修改：新增 `.ric-switch-notice`/`__line`/`__text` 规则，仅追加选择器）
  - apps/desktop/src/renderer/models/ModelSelect.tsx（修改：`labelRender` 回退 `ref.id`，value 协议不变）
  - apps/desktop/src/renderer/models/ModelsSection.tsx（修改：导出 `credentialSavedMessage()`/`CREDENTIAL_SAVED_MESSAGE_KEY`，保存提示改用固定 key）
  - apps/desktop/src/renderer/i18n/zh-CN.ts（修改：`models.sectionHint` 过时句下线）
  - apps/desktop/src/renderer/sessions/__tests__/switch-notice.test.tsx（修改：+2 用例）
  - apps/desktop/src/renderer/models/__tests__/model-select.test.tsx（修改：+2 用例）
  - apps/desktop/src/renderer/models/__tests__/models-section.test.tsx（新增：2 用例）
  - apps/desktop/src/renderer/settings/__tests__/settings-modal.test.tsx（修改：+1 用例）
  - specs/006-ux-debt-polish/tasks.md（勾选 T001/T002/T004/T005）
- 变更统计：+145/−6，文件 9 个

## 验证（档位必须标注）

- 档位：**L1 全量 + L2 闭包定向**（本特性无 IPC/main/shared 变更 → L2 集成选择集为空，理由见下）
- L0：`npm run typecheck` → PASS（desktop：tsconfig.json + tsconfig.web.json + tsconfig.tests.json；shared：tsconfig.json）；`npm run lint` → PASS（0 error）
- L1：`npm run test:unit`（根，全工作区）→ shared **87/87** + desktop **871/871** = **958/958**（基线 951/951；新增 7 用例）。desktop 独立复核一次：871/871（文件 93 个）
- L2 闭包定向：`npx --workspace apps/desktop vitest run --config vitest.config.ts src/renderer/models src/renderer/files src/renderer/sessions` → **296/296**（32 文件）。选择集来源：quickstart §2 + tasks.md B1 行（renderer models/files/sessions 相关单测）+ testing-standards v1.7.0 闭包映射（`renderer/models/**` → 模型组件/store 单测 + events 闭包；styles.css 新增选择器 → sessions；`renderer/files/**` 同批基线）。**L2 集成选择集为空**：无 IPC/main/shared 变更（plan §Testing & Evidence Plan 明示）。
- 定向（改动文件）：4 个测试文件 `model-select 8/8`、`models-section 2/2`、`switch-notice 6/6`、`settings-modal 13/13` → **29/29**。TDD 红灯证据：实现前同一命令 5 失败（空目录回退、CSS 缺失、过时文案、helper 缺失 ×2），实现后全绿。
- 新增测试明细：switch-notice +2（结构契约：2 条细线+文本类名；CSS 源契约：flex/1px/divider/次要色/不换行）、model-select +2（空目录回退 id 无 `::`/无占位；已加载显示名）、settings-modal +1（文案不含「后续提供」且含「模型列表」「默认模型」）、models-section 新增文件 2（helper 固定 key+既有文案；调用点源契约含其它提示独立）
- 横切对照（R-TST-03）：未命中迁移/安全矩阵/错误包/依赖构建/ArchUnit/共享测试基座；styles.css 为全局样式单但新增选择器互斥、不改既有消息间距；E2E 定向属 B2（T003/T008），本批未跑 E2E。
- flake 复跑：无一次性失败（无需 flake 判定）；L1 根全量 exit 0 + desktop 独立复核 871/871。
- 残留清理：无容器/卷/临时文件残留；vitest workers 正常退出，无遗留进程。

## 非削弱声明

- 本批未删除/跳过任何既有用例，未削弱任何既有断言；4 个既有测试文件的修改均为**追加 `it` 块**，原有测试逐字保留（diff 可证：+新增行、仅 import 追加 `readFile`）。
- `styles.css` 仅新增 `.ric-switch-notice*` 选择器；既有消息间距/消息类型规则零改动。
- `ModelsSection` 保存提示内容不变（`zhCN.credentials.savedKey`），仅追加固定 key；`savedExternal`/`setDefaultSuccess` 文案与调用保持不变（源契约用例锁定）。
- 新增断言均为行为/契约断言（可见文本、CSS 声明、helper 返回、调用点），未硬编码易腐计数（细线数 2 为结构契约常量）。
- checklists 未触碰：requirements 16/16、ux-debt 32/32 保持（`git status` 无变更）。
- Deviations：无（批次范围、文件、测试档位均按简报执行）。

## skill 执行证据

- 派发路径（简报给定）：MCP（`dispatch_path=MCP`）
- 执行的 skill：speckit-implement
- Skill 工具调用：**是**（`skill_invoked=yes`）｜调用时间：2026-12-03 16:58（会话内记录）｜args 摘要：feature=specs/006-ux-debt-polish；scope=T001/T002/T004/T005 ONLY（B1）；tasks [X] 视为已完成；禁触 T003/T006–T009；inputs=plan/research/data-model/contracts/quickstart；约束=不改 IPC/main/shared、不跑 L3/E2E
- 通道（由 dispatch_path+skill_invoked 推导）：`Skill工具`
- 每批重新调用确认：是（本会话经 Skill 工具真实调用，未以已读 SKILL.md 替代）
- 降级（如有）：无（无宿主故障）
- 关键脚本输出：`check-prerequisites.ps1 -Json -RequireTasks -IncludeTasks` → `FEATURE_DIR=D:\Development\riccon-studio\specs\006-ux-debt-polish`；`AVAILABLE_DOCS=[research.md, data-model.md, contracts/, quickstart.md, tasks.md]`；SPECIFY_FEATURE_DIRECTORY 已钉住 + NO_PERSIST=1
- skill-runs 记录：`.sdd/state/skill-runs/006-ux-debt-polish.md` 第 13 行
- hook 检查：hooks no-op（`.specify/extensions.yml` → `hooks: {}`，before/after_implement 均未注册）

## 问题与风险

- 未决问题：无
- 规格疑点：无
- 风险（已缓解）：
  1. `labelRender` 依赖 antd/rc-select 版本行为（antd ^5.29 锁定）；L1 两态断言兜底（plan §Risks 已列）。
  2. CSS 断言为源契约（读取 styles.css）；真实 computed style 与 AA ≥4.5:1 由 B2 T003 E2E 覆盖。
  3. 空目录回退因 Select 无匹配 option 时 `labelRender` 的 `label` 为原始值，已改为显式按 `value` 解码回退 `ref.id`；已加载自动显示展示名（L1 两态锁定）。

## 边界自检

- 事实源（.sdd）未修改：是（仅本报告与 skill-runs 台账）｜spec.md 未修改：是 ｜ plan.md 未修改：是 ｜ assessment.md 未修改：不适用 ｜ constitution 未修改：是
- checklists 未触碰：是（勾选权属评审者）
- 003/004 历史证据未触碰：是
- 本批外任务未触碰：是（T003/T006–T009 保持未勾选）
- 发现他人在工作区的未提交改动：无

## 上下文状态

- 是否紧张/曾被压缩：否
- 若紧张建议：不适用（B2 建议按计划续用或新开会话，由 lead 决定）
