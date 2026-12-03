# 批次报告：005-neutral-minimal-ui / builder / B15

- 批次幂等号：005-ux-backlog-B15-20261203
- 执行会话：sessionId cbee29af-872b-5297-aace-e903b9c84e38（接续：同一 builder 会话，B14 → B15；converge-iteration-R1 修复批）
- 分支：iterate/005-ux-backlog ｜ 起始 HEAD：2c53f8e（lead 派发提交）｜ 结束 HEAD：ef3a52a（实现提交；本报告与 skill-runs 提交随后）
- 本批任务子集：T065（与 tasks.md 勾选一一对应：是；tasks 65/65 全部勾选）
- [X] 跳过语义确认：是（本批外任务未触碰；未进入 converge）

## 根因与修复（converge-iteration-R1 F1 / T065）
- 根因：T058 新增 `.ric-composer-wrap > .ric-composer { width: 100% }`，卡片默认 `content-box` → 卡外宽 = wrap + padding 27px + border 1.33px；home 748.33 > 720、chat 676.33 > 648（右缘 964.33 > 会话列 960，越入上下文列 4.33px）；hint 仅相对 wrap 居中，相对卡片中心偏 14.17px。
- 修复（`apps/desktop/src/renderer/styles.css`）：`.ric-composer-wrap > .ric-composer` 增加 `box-sizing: border-box`，保持 `width:100% / max-width:none / margin:0`；home 与 chat 共用同一规则，两态一致。未改 `sessions/Composer.tsx`（无需）。
- 无新增产品行为；不改 DOM/文案/交互。

## 变更与提交
- commit 哈希：`ef3a52a`（fix + 测试 + iteration 证据 + tasks 勾选）；本报告与 skill-runs 记录单独提交
- 变更文件清单：
  - apps/desktop/src/renderer/styles.css（修改：border-box）
  - apps/desktop/src/renderer/sessions/__tests__/composer.test.tsx（新增盒模型契约用例）
  - apps/desktop/src/renderer/home/__tests__/home-view.test.tsx（新增 composer 盒模型契约用例）
  - apps/desktop/e2e/neutral-ui.spec.ts（US6 L2 断言改为 hint↔card ≤2px + cardWidth ≤ wrap+1，home/chat 双态）
  - specs/005-neutral-minimal-ui/tasks.md（仅 T065 勾选 [X]）
  - .sdd/features/005-neutral-minimal-ui/acceptance/iteration/（重写 7 张 PNG + manifest.json）
- 变更统计：13 files，+75/−16（含二进制证据更新）

## 验证（档位必须标注）
- 档位：L0 + L1 全量；L2 定向为空；E2E 定向 {neutral-ui}
- L0：`npm run typecheck` → PASS（main/web/tests 三 project 0 错误；曾出现自引入 TS 类型缺 `width`，修正后通过）；`npm run lint` → PASS
- L1：`npm run test:unit` → **951/951**（desktop 864/864 + shared 87/87；较 B14 收尾 949 净增 2：composer/home 盒模型契约）
- L2：定向选择集为空（纯 renderer 样式/测试变更）；未跑 L3
- E2E（定向，真实 Electron + 真实 opencode 引擎；`npm run build -w @riccon/desktop` 为 E2E 前置，out/ 不入库）：
  - `npm run test:e2e -w @riccon/desktop -- e2e/neutral-ui.spec.ts` → **10/10 passed（1.0m）**
  - US6 稳定性：全量运行通过（10.9s）+ 单跑复验通过（10.7s），连续 2 次
  - T065 断言：home/chat 两态 `|hintCenter − cardCenter| ≤ 2px`、`cardWidth ≤ wrapWidth + 1`；保留 chip 固定文案断言；1024 非预览（聊天 440、T050 无叠压）与 1920 四栏回归由 US6/T037 一并通过
- 新增测试明细：composer.test.tsx +1（wrap>card border-box 规则）、home-view.test.tsx +1（home wrap + 卡片盒模型规则）；neutral-ui US6 断言更新（无新增用例）。
- flake 复跑：无 flake；一次性失败仅 L0 阶段自引入 TS 类型错误（e2e evaluate 接口缺 width 字段），修正后全绿。
- 残留清理：E2E teardown 正常；**已跟踪基线副作用已恢复**（005 acceptance/screenshots 与 performance.json 以 HEAD 内容还原）；iteration 证据为本次修复后重写（见下）；B14 遗留的 003/004 未跟踪副作用截图仍在工作树（非本批产生、未提交，写边界未删除）。
- 截图与 manifest：iteration/ 7 张（home/chat/settings 1280×800、files-1920 1920×1080 例外、files-1280、files-overlay-1280、preview-blocked-960 960×640）；manifest 重新生成并经 sha256 逐张复算 **7/7 一致**；home-1280 目视卡右缘与建议卡列对齐、hint 居中；chat-1280 卡不越入上下文列；PII/尺寸校验用例内通过。

## 非削弱声明（修改既有测试/断言，逐条）
1. `neutral-ui.spec.ts` US6 L2：原「hint 中心 ↔ wrap 中心 ≤2」断言按 T065 改为「hint ↔ 卡片中心 ≤2px」且新增「卡片外宽 ≤ wrap+1」，并同时覆盖 chat 态（原仅 home）——更贴近 ui-contract §6「卡外居中」与 FR-036(b) 内容列约束，属更强断言；固定 chip 文案断言保留。
2. `composer.test.tsx`：既有 T058 断言全保留，新增 T065 盒模型契约用例（纯增强）。
3. `home-view.test.tsx`：既有建议卡/主页断言全保留，新增 composer 盒模型契约 describe（纯增强）。
4. 既有 `sessions/Composer.tsx` 与其它 spec 未改。

## skill 执行证据
- 派发路径（简报给定）：MCP（`dispatch_path`）
- 执行的 skill：speckit-implement
- Skill 工具调用：**是**（`skill_invoked=yes`）｜调用时间：2026-12-03 13:10:50（+08；builder JSONL `cbee29af-...jsonl@2026-12-03T05:10:50.265Z`，tool call `call_00_8li0UUJ81BPQ3j7kfK9c4458`）｜args 摘要：`feature=specs/005-neutral-minimal-ui; batch=005-B15; scope=T065` + 受限说明（仅本批/不进入 converge/不改 main/preload/shared/不跑 L3 与全套 E2E/仅定向 neutral-ui）+ checklist 前置（三份全勾选）
- 通道（由 dispatch_path+skill_invoked 推导）：`Skill工具`
- 每批重新调用确认：是（B15 重新真实调用 Skill 工具）
- 降级（如有）：无（宿主正常）
- skill-runs 记录：`.sdd/state/skill-runs/005-neutral-minimal-ui.md` 第 41 行（8 列，无未转义 `|`）
- hook 检查：`.specify/extensions.yml` hooks 为空 → hooks no-op；check-prerequisites `-Json -RequireTasks -IncludeTasks` ok（FEATURE_DIR 钉住，NO_PERSIST=1）

## 问题与风险
- 未决问题：无
- 规格疑点：无
- 风险：
  1. E2E 使用 `out/` 构建产物（已随修复重建）；converge 终局须在最终 HEAD 重新构建后跑 L4/L5。
  2. T065 实测以 E2E 断言阈值（≤1/≤2px）交付；实际数值以 auditor 迭代 R2 独立探针为准（预期 home card=720、chat card=wrap=648、hint↔card≈0）。
  3. 工作树残留 B14 期 003/004 未跟踪截图（见残留清理），不影响提交内容。

## 边界自检
- 事实源（.sdd）未修改：是（仅 skill-runs 追加 1 行、本报告与 iteration 证据；converge-report/audit 未改）｜ spec.md 未修改：是 ｜ plan.md 未修改：是 ｜ assessment.md 未修改：不适用 ｜ constitution 未修改：是
- 本批外任务未触碰：是（T001–T064 未改；未进入 converge）
- 发现他人在工作区的未提交改动：无（开工仅 B14 遗留未跟踪副作用；未代提交/未删除）

## 上下文状态
- 是否紧张/曾被压缩：否（未触发压缩）
- 建议：T065 完成后可接续 auditor 会话重新调用 `/speckit-converge`（迭代 R2），复核 F1 与全量行为；Converged 后再按同一最终 HEAD 执行 L3→L4→L5 与终局阶段。
