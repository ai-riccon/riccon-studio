# converge 审计报告：006-ux-debt-polish

- 审计会话：sessionId 6317ad8e-bcc6-5729-a4e7-5f0c724cee81（轮次 R1，新开：R-SES-02 新 auditor 会话）
- 执行 HEAD：a93b8db466ab1d3cd7c7ebe817a5ab86e1e94787（开工时记录；结束时复核一致：是）
- 产品/测试 HEAD：eed719b（其后仅 `.sdd` state-only 提交）
- 分支：006-ux-debt-polish
- speckit_version：1.4.7
- 任务范围：converge ｜ 终局全量 ｜ E2E 验收 ｜ process-audit/state-lint

## 1. converge 结果

- skill 真实执行：是（通道 Skill工具；`speckit-converge` 调用 2026-12-03 17:22；hooks no-op：`.specify/extensions.yml` → `hooks: {}`）｜skill-runs 记录：2026-12-03 17:22 行（auditor）
- 前置脚本：`check-prerequisites.ps1 -Json -RequireSpec -RequireTasks -IncludeTasks` → `FEATURE_DIR=D:\Development\riccon-studio\specs\006-ux-debt-polish`；`AVAILABLE_DOCS=[research.md, data-model.md, contracts/, quickstart.md, tasks.md]`（SPECIFY_FEATURE_DIRECTORY 钉住 + NO_PERSIST=1）
- 终态：**Converged**（tasks.md 逐字节未变：是；blob `05958cff2576bcf7a88cf8463c75558c8bb5d1e0`，审计开始/结束一致）
- 行为复核立场：以磁盘代码 + 受影响 L1 定向测试为准，勾选状态不作证据。

### 1.1 意图清单与行为核对

| 意图项 | 核对结果 | 证据 |
|---|---|---|
| LOCAL-DEBT-001 / US1-AC1 / US1-AC4 / C1 | 满足：`.ric-switch-notice` 居中 flex + 两侧 1px `--ric-divider` 线 + `--ric-text-secondary`/12px/nowrap；既有消息间距规则零改动 | `styles.css:1164-1188`；`tokens.css:19/22/55`；`SwitchNotice.tsx:50-61`；L1 `switch-notice 6/6`；B2 E2E computed style 断言 |
| LOCAL-DEBT-002 / US1-AC2 / US1-AC3 / C2 | 满足：`labelRender` 按 value 解码 → 目录未命中回退 `ref.id`（无 `providerID::`、无占位）；命中显示展示名；value 协议不变 | `ModelSelect.tsx:51-62,87-95`；L1 `model-select 8/8`（空目录回退/已加载两态） |
| LOCAL-DEBT-003 / US2-AC1 / C3 | 满足：`models.sectionHint` 删除「后续提供」并改为准确描述；产品源码无其它过时句 | `zh-CN.ts:129-130`；`ModelsSection.tsx:326`；`git grep 后续提供` 仅命中测试/规格；L1 `settings-modal 13/13` |
| LOCAL-DEBT-004 / US2-AC2 / C4 | 满足：保存提示 `message.success(credentialSavedMessage())` 固定 key `ric-credentials-saved`；其它提示（savedExternal/setDefaultSuccess/文件复制）无 key，互不吞没 | `ModelsSection.tsx:60-68,229,253,162`；`App.tsx:254`；L1 `models-section 2/2` |
| LOCAL-DEBT-005 / US3-AC1 / C5 | 满足：header `title=meta.join(' · ') || undefined`；`@container (max-width:560px)` 隐藏策略保持；≥560px meta 照常 | `FilePreview.tsx:81-91,243-246`；`styles.css:350-354`；L1 `file-preview 16/16`；B2 E2E 1024 title 取证 |
| LOCAL-DEBT-006 / US3-AC2 / C6 | 满足：fixture 为 32×32 不透明确定性双色 PNG（解码 IHDR 32×32/8bit/RGBA、全像素 alpha=255、恰 2 色 #E8590C/#0E9F6E、113 B 稳定）；`naturalWidth>0` 断言保留 + 32×32 尺寸契约（R-TST-06 已登记批准） | `e2e/fixtures/files.ts:11-21,52`；`file-panel.spec.ts` US2 既有断言保留 + 006 新用例；node 解码校验（本轮实测） |
| SC-001 | 满足：1280/1024 computed style（flex/居中/2×1px/线色 239,239,241/12px/95,96,102）与 AA 6.27:1 ≥4.5；无横向溢出（B2 证据） | `acceptance/aa-contrast.json`（两视口 textRatio=6.2657，pass=true） |
| SC-002 | 满足：两态自动化断言（L1） | `model-select.test.tsx` 新增 2 用例 |
| SC-003 | 满足（实现层）：0 过时表述；同文案合并键固定。真实 Electron 双保存探针在 E2E 验收阶段复核（analyze F5 已约定） | L1 + 本审计 E2E（后续节） |
| SC-004 | 满足：1024 展开面板 header title=`体积 · 修改时间`（preview-title.json）；32×32 图片可辨识且既有断言绿 | `acceptance/preview-title.json`；`file-panel.spec.ts` 006 用例 |
| SC-005 | 满足：003/004/005 历史证据在 `9c2d4d0..HEAD` 的 diff 为空（含工作区干净）；6 个关闭项均有理由记录且无对应任务 | `git diff --name-only 9c2d4d0..HEAD -- .sdd/features/003-model-and-usage .sdd/features/004-workspace-file-panel .sdd/features/005-neutral-minimal-ui` → 0 行；spec §明确关闭项；design-decisions §三；tasks.md 9 任务均不含关闭项 |
| 关闭项 003#1/#3 | 成立：ChatHeader 已移除（005 T008），代码仅存注释引用，无徽标重叠面 | `ChatPane.tsx:32` 注释；`git grep ChatHeader src` 无组件实现引用 |
| 关闭项 003#6 | 成立：id 回退为设计允许；切换提示 target 取自引擎消息文本，跨层缓存收益低 | data-model 视图状态 2；`SwitchNotice.tsx:16-37` |
| 关闭项 004#1 | 成立：预览头单复制按钮（绝对路径）；相对路径仅右键菜单 | `FilePreview.tsx:21-24,270-280`；`FileContextMenu.tsx:10-49` |
| 关闭项 004#3 | 成立：MIME 移至正文 `.ric-file-preview__details` 且 `word-break: break-all` | `FilePreview.tsx:166-173`；`styles.css:2572-2578` |
| 关闭项 004#5 | 成立：历史证据流程项；005 起截图流程已移开鼠标/等 tooltip 消失 | design-decisions §三；006 T009 helper 亦移开鼠标+blur |
| plan：仅 renderer + E2E 测试资产，无 IPC/main/shared 变更 | 成立 | `git diff --name-only 9c2d4d0..eed719b -- apps/desktop/src/main apps/desktop/src/preload packages/shared .specify .qoder` → 0 行 |
| plan：实现期仅定向 E2E，全套仅终局一次 | 成立（B1 无 E2E；B2 仅 us8/file-panel 定向；无 L3/全套历史） | B1/B2 批次报告 + state-log |
| plan：证据预算 ≤100 张/≤20MB/宽≤1280/无 1920 例外 | 成立：5 张 / 325,913 B / 1280×800 与 1024×768（`scale:'css'`） | `acceptance/manifest.json` |
| 宪法 I–IX | 无 MUST 违规；无削弱断言（新增测试为追加；fixture 变更保留 naturalWidth>0）；无新依赖/请求/定时器 | 批次报告非削弱声明；diff 核验 |
| 未请求变更（unrequested） | 未发现：产品改动 6 文件均映射 T001/T002/T004/T005/T006；E2E 改动映射 T003/T007/T008/T009 | `git diff --name-status 9c2d4d0..eed719b` |

### 1.2 独立实测（本轮）

- 受影响 L1 定向：`npx vitest run ... model-select, models-section, file-preview, switch-notice, settings-modal` → **45/45 passed**（5 文件，3.44s，2026-12-03 17:22）。
- 32×32 fixture 解码：PNG magic `89504e470d0a1a0a`；width=32 height=32 bitDepth=8 colorType=6；raw 数据 4128 B = (32×4+1)×32；alpha 集合 `[255]`；颜色集合 `{232,89,12}`、`{14,159,110}`；sha256 `a1e9ab44…`；文件 113 B。

### 1.3 发现明细

| # | severity | 发现 | 证据 | 追加任务 |
|---|---|---|---|---|
| — | — | 无 actionable 实现发现（missing/partial/contradicts/unrequested 针对已批准设计均为 0） | 上表逐项 | — |
| O1 | LOW（规格措辞，非实现差距） | `LOCAL-DEBT-005`/C5「≥560px 时 meta 照常显示」在预览容器恰为 560px（1280/1920 实测容器均 560）时因 `@container (max-width:560px)` 含等号而隐藏；>560（forced 700）可见。实测行为与用户批准 Q3-A「保留 max-width:560px」及 005 基线（files-1280/1920 亦隐藏）一致；若改代码将使 560px 宽档显示 meta，改变 005 基线并偏离 Q3-A 字面 | 真实 Electron 探针 `acceptance/audit/preview-wide-probe.json`（1280/1920：containerWidth=560、metaVisible=false；forced 700：true）；005 `acceptance/screenshots/files-1280.png`/`files-1920.png` | 不追加实现任务（避免违背 Q3-A 与 005 基线）；**待 spec-lead 裁决**：(a) 澄清条款为「>560px」（保持基线，文档变更）或 (b) 断点排他化使 560px 显示（恢复 004 FR-037(d) 头部字段意图，属产品变更→须重跑 L3/L4/L5）。auditor 不代裁 |

**Summary metrics**：需求/验收项 17 项（6 LOCAL-DEBT + 5 SC + 6 关闭项）全部核对；plan 决策 4 组核对；宪法 9 原则核对；findings by gap type：missing 0 / partial 0 / contradicts 0 / unrequested 0；by severity：CRITICAL 0 / HIGH 0 / MEDIUM 0 / LOW 1（O1，规格措辞，待 lead 澄清，不阻断）。

**终态：✅ Converged — the implementation satisfies the approved design, plan, and tasks.**（tasks.md 未修改，无空 Convergence 段；O1 为规格措辞观察项，已上报 lead）

### 1.4 E2E 验收阶段发现（L5b 真实 Electron）

- 审计驱动：`acceptance/audit/audit-acceptance.spec.ts`（真实 Electron + 真实引擎，隔离 userData/XDG/随机端口；4 用例 4/4 passed）。
- LOCAL-DEBT-002：真实首帧采样 `echo` → 19ms 后 `Echo`（无 `::`）；回退帧过短（19ms）无法以截图捕获，截图仅展示加载完成态，两态由 MutationObserver 原始采样 + L1 断言覆盖（未夸大截图证据）。
- LOCAL-DEBT-004：真实双保存（首条 toast 出现后 648ms 内完成第二次保存）后同文案 toast 计数 = 1；不同文案独立性由 L1 源契约覆盖（真实同窗探针未捕获，见 ux-review）。
- LOCAL-DEBT-005：1024 title 取证通过；O1 见上。
- LOCAL-DEBT-006：naturalWidth/Height=32×32，双色块可辨。

## 2. 终局全量回归（l3-evidence.md 摘要）

- 执行 HEAD：a93b8db（L3/L4 完成；L5 同 HEAD，见下）
- L3：`npm run typecheck && npm run lint && npm run test:unit && npm run test:integration`（根无 `test:all`；沿用 004/005 口径）→ **PASS**；desktop unit 873/873（93 文件）+ shared 87/87 + integration 26 passed/1 skipped（27）；合计 **986 passed / 987 执行（1 既有 skipped）**；flake 无。
- L4：`npm run build` → PASS（electron-vite 7.13s）；启动探针（隔离 userData/XDG/随机端口）title=Riccon Studio、引擎就绪 v2.4.3、首窗 **447ms**、就绪 **898ms**、cleanup done。
- L5：全套 E2E 一次（13 spec / 53 tests）→ **53/53 PASS**（5.0m，0 failed/0 did not run；含 file-panel 006 用例与 us8 006 T009 证据用例）；无 flake、无复跑；历史证据副作用已恢复（002/003/004/005 + 006 builder 证据 diff=0）。详见 `l3-evidence.md` §3。
- 资源清理：见 `l3-evidence.md`。

## 3. E2E 验收（acceptance/ 摘要）

- L5a 套件：**53/53 journeys passed**（13 spec，5.0m；0 failed / 0 did not run；含 006 全部相关用例）
- L5b 智能体验收：审计驱动 4 个检查点（选择器两态 / 切换提示 1280·1024·960 + AA / 设置文案 + 凭证提示合并 / 1024 预览 title + 32×32 图片）4/4 passed；检查点截图 8 张 + 原始 JSON 5 份
- 矩阵覆盖：LOCAL-DEBT 6/6、SC 5/5、US AC 9/9、关闭项 5/5（6 项）、引用全局 FR 1/1；空行：0
- 截图：13 张（审计 8 + builder 5），770,241 B（≤100 张/≤20MB），宽度 ≤1280（960/1024/1280；无 1920 例外）
- UX 评审：CRITICAL 0 / HIGH 0 / MEDIUM 0 / **LOW 1（O1 规格措辞，待 lead 裁决）**；观察 2（不计问题）
- 阻断判定：无 CRITICAL/HIGH → 不阻断门③；O1 由 spec-lead 裁决（文档澄清或产品变更+重跑）

## 4. 证据路径

- .sdd/features/006-ux-debt-polish/acceptance/acceptance-matrix.md
- .sdd/features/006-ux-debt-polish/acceptance/ux-review.md
- .sdd/features/006-ux-debt-polish/acceptance/screenshots/*.png（builder 5 张）+ acceptance/audit/screenshots/*.png（审计 8 张）
- .sdd/features/006-ux-debt-polish/acceptance/audit/{selector-two-states,notice-visual,toast-merge,preview-audit,preview-wide-probe}.json；audit/SC-005-history-diff.txt
- .sdd/features/006-ux-debt-polish/acceptance/audit/final/{l3-raw.txt,l4-raw.txt,l5-raw.txt,l4-startup.json,l4-startup-probe.mjs}
- .sdd/features/006-ux-debt-polish/l3-evidence.md
- .sdd/features/006-ux-debt-polish/process-audit.md（PASS/WARN/FAIL/UNVERIFIED）

## 5. 自检

- 未修改产品/测试/事实源/spec/plan：是（审计窗口仅 `.sdd` 报告/证据 + skill-runs；产品/测试最终 HEAD eed719b）
- 未执行修复：是
- 结论均区分实测/推断：是（O1 实测边界；回退帧截图限制已披露）
- 未夸大：是（LOCAL-DEBT-004 不同文案真实探针未捕获 → 明确标注 L1 覆盖；LOCAL-DEBT-002 回退截图不可捕获 → 原始采样 + L1）
- **process-audit 结论：PASS**（0 FAIL；2 WARN 为已知私有仓库残余 PII/邮箱；skill-audit 0F/0W/11 PASS、state-lint 0/0、doc-lint 0/0、repo-audit 0F/2W；final HEAD 复核 f2c315f，state-only 后 cc1378f 复跑 state-lint 仍 0 WARN；FAIL 阻断门③：否）
- **final block：E2E→L3→L4/L5（同一 HEAD）；L3 后仅 `.sdd/` docs-only：是（L3/L4/L5 均在 a93b8db；证据提交仅 `.sdd`）**
