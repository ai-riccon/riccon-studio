# converge 审计报告：004-workspace-file-panel

- 审计会话：spec-auditor 子会话（宿主未暴露 sessionId；来源 lead 会话 `85541337-bc22-44b3-af1c-68a84e22e7b7`）；轮次 **R1**（新开会话，全量磁盘重读，无对话记忆）
- 执行 HEAD：`2061d4f7f86e431b6776b8dc9c03cf855791079e`（开工记录；报告落盘时 `git rev-parse HEAD` 复核一致：是；工作树仅本轮 `.sdd` 证据与 tasks.md 追加）
- 分支：`004-workspace-file-panel`
- 任务范围：converge ｜ 终局全量 ｜ E2E 验收 ｜ process-audit/state-lint —— **本轮收敛为 converge-only**：终态 Tasks appended，按协议停止，不执行 L3/L4/L5/验收/process-audit
- 输入：`specs/004-workspace-file-panel/{spec,plan,research,data-model,contracts/ipc-contract,quickstart,tasks}.md`；`.sdd/requirements.md`（FR-016/SC-008）、`.sdd/architecture.md`、`.sdd/adr/ADR-009`、`.sdd/testing-standards.md` v1.5.0、`.specify/memory/constitution.md`、`.sdd/features/004-workspace-file-panel/{design-decisions,sdk-facts,analyze-report}.md`、B1–B7 批次报告与 skill-runs

## 1. converge 结果

- skill 真实执行：**是**（Skill 工具 `speckit-converge`；`check-prerequisites.ps1 -Json -RequireSpec -RequireTasks -IncludeTasks` ok，`FEATURE_DIR=D:\Development\riccon-studio\specs\004-workspace-file-panel`；`.specify/extensions.yml` `hooks: {}` → no-op）｜skill-runs 记录：第 22 行（2026-12-02 22:02 追加）
- 终态：**Tasks appended**（4 项：T029–T032，Phase 8: Convergence）
- tasks.md 变更：append-only 7 行（+7/−0）；sha256 前 `e9e59c4b7d1a8905858bd581b1dde98a71ba587352774598275be68f87a47ed2` → 后 `4168f31e3a9d29b92766f9872686e7739fbd2be3765cd7332976dfa567d42734`；既有 28 任务零改写/零重排
- 行为复核摘要（逐域，实测/推断均标注）：
  - **已满足**：FR-016(a)(b)(c)(d)(e)(g)(h)(i)(l)；SC-008 浏览/预览/搜索/安全/可访问性-键盘（本特性 E2E 11/11 定向 + B1 真实引擎探针 P1–P5 + L1 827/827（desktop 743 + shared 84）与 files 闭包 176/176、L2 7/7，批次证据 B1–B7）
  - **安全与只读（实测）**：路径守卫（绝对/盘符/UNC/`..`/NUL/realpath 逃逸，`path.test.ts` 14 例）、活动工作空间复核（`service.ts` L104–117）、零写通道与零写调用（`read-only.test.ts` 2 例）、文件内容零日志（files 域 grep 无 console/logger）；IPC 白名单 5 通道 + 1 事件（contract 测试）
  - **部分差距**：FR-016(f)/(j) 外部搜索目录条目语义（F2）、FR-016(k) WCAG AA 对比度（F3）、Edge Cases 文件消失自动刷新（F4）；跨特性回归：002 us7 键盘验收与顶栏新入口不兼容（F1）
  - **外部模式（观察，不追加任务）**：真实引擎 file API 已由 P1–P5 探针验证；应用层外部模式仅 fake engine 集成测试，无真实外部 server E2E（plan/gate② 已界定；验收口径将如实标注证据层级）
- 观察项（已评估，**不追加任务**）：
  1. **D6 本地 list/find 跳过符号链接**：`local-backend.ts` L99/L215 过滤 `isSymbolicLink`；规格未要求展示符号链接，Edge Cases 仅要求拒绝逃逸；安全保守口径可接受，工作空间内符号链接不展示已记录（YAGNI）。
  2. **预览逐行 DOM 无虚拟化**：`FilePreview.tsx` L101–125 逐行渲染；文本上限 256KB，规格未要求预览虚拟化；性能样本（performance.json pass=true）覆盖真实交互。残余风险：极端多行 256KB 文本（约 13 万行）未纳入性能样本，登记 UX/性能观察。
  3. **长 MIME 省略**：`.ric-file-preview__meta` max-width 40% + ellipsis；binary/too-large 的完整 `mimeHint` 在正文 details 展示（`FilePreview.tsx` L152–167），信息不丢失。
  4. **1024 隐藏次级 meta**：`styles.css` L255–259 容器查询 ≤560px 隐藏 meta、保留面包屑；为响应式取舍，E2E 断言 1024 无横向溢出。
  5. **截图设备像素宽度**：现有 14 张验收截图实际 1920×1200 / 1536×1152（Windows DPR 1.5），文件名为 1280/1024；视口为 1280×800/1024×768。验收阶段须按规则规范化至 ≤1280px 宽（重拍或 CSS 尺度截图），不属产品缺陷。
  6. **performance.json 样本与 B7 报告叙述差异**：报告写「首轮写入样本」，落盘文件为后续全绿轮样本（组内自洽、pass=true、阈值满足）；不属行为差距，验收阶段以落盘 JSON 为准并复核。

### 1.1 发现明细

| # | severity | gap type | 发现 | 证据（文件:行 / 命令输出） | 追加任务 |
|---|---|---|---|---|---|
| F1 | HIGH | partial | 002 us7 键盘验收与 004 顶栏新入口不兼容：`AppShell.tsx` 在「设置」前插入可聚焦「打开工作区文件」按钮，us7 断言第二次 Tab 命中「设置」→ 终局全套 E2E 必失败（B2 后 us7 未随 004 复跑） | `apps/desktop/src/renderer/app-shell/AppShell.tsx:283–303`（status → files Button → 设置 Button）；`apps/desktop/e2e/us7-ui-ux.spec.ts:306–328`（第二 Tab 断言 textContent 含「设置」）；`git log --oneline -- apps/desktop/e2e/us7-ui-ux.spec.ts` 最后修改为 002 B10。**推断（静态）**：DOM 顺序 + 按钮可聚焦性确定，未在本轮执行 E2E 实测 | T029 |
| F2 | MEDIUM | partial | 外部模式 `file.find` 未限定文件：SDK 支持 `type:'file'\|'directory'`，本地后端仅返回文件；外部若返回目录，搜索行点击无动作（`openFile` 忽略目录），与 US3「结果可打开预览」及本地语义不一致 | `apps/desktop/src/main/files/engine-backend.ts:224–228`（仅 query/limit）；`apps/desktop/src/renderer/files/useFiles.ts:543–549`（openFile 仅 file）；`sdk-facts.md §1`（type 参数）；B5 观察 | T030 |
| F3 | MEDIUM | partial | FR-016(k) WCAG AA 对比度未满足（实测色值计算）：tertiary `#9ca3af` 2.54:1（白）/2.34:1（subtle）用于预览 meta/面包屑根/行号/详情/路径；warning `#b7791f` 3.64:1 用于截断提示；搜索超限提示 secondary on subtle 4.45:1；均 <4.5:1；现有 E2E 仅断言预览正文与树行名称 | `apps/desktop/src/renderer/styles.css:2102–2145,2162–2169,2187–2198,2275–2281,407–415`；`theme/tokens.css:17–18,26`；`e2e/file-panel.spec.ts:598–643`（断言范围）；Node 计算输出（2026-12-02 本轮） | T031 |
| F4 | MEDIUM | partial | 文件在列表与读取之间被删除：仅提示 `FILE_NOT_FOUND`，目录不自动刷新（需手动点刷新）；Edge Cases 要求「提示文件不存在…并刷新当前目录」，design Q19「提示并刷新」 | `apps/desktop/src/renderer/files/useFiles.ts:327–375`（错误置 state）、`:558–564`（refreshPreview 仅重读文件）；`use-files.test.ts:600–625`（仅手动 refresh 断言） | T032 |

### 1.2 计数

- 检查项：FR-016 子项 12；SC-008 指标组 7；US1–US4 验收场景 17；Edge Cases 12；plan 决策/边界 10；宪法 9 原则 + 项目条款
- Findings：merged total 4（missing 0 / partial 4 / contradicts 0 / unrequested 0）
- Severity：CRITICAL 0 / HIGH 1 / MEDIUM 3 / LOW 0
- 追加任务：4（T029–T032；HIGH 优先排序）

## 2. 终局全量回归（l3-evidence.md 摘要）

- **未执行**。按 converge 协议，Tasks appended 后停止；L3 待修复批完成并通过下一轮 converge 后在最终代码 HEAD 执行一次（unit+integration 全量）。

## 3. E2E 验收（acceptance/ 摘要）

- **未执行**（同上）。已有实现期定向证据：本特性 `file-panel.spec.ts` 11/11（B7 连续三轮）、截图 14 张（覆盖 US1–US5）；终局将按 FR/SC 矩阵重跑全套一次并逐检查点复核截图/UX。

## 4. 证据路径

- `specs/004-workspace-file-panel/tasks.md`（Phase 8: Convergence，T029–T032）
- 本报告：`.sdd/features/004-workspace-file-panel/converge-report.md`
- 批次证据：`.sdd/state/batches/004-workspace-file-panel/004-workspace-file-panel-builder-B1..B7.md`
- skill-runs：`.sdd/state/skill-runs/004-workspace-file-panel.md`
- 既有验收素材（待验收阶段复核）：`.sdd/features/004-workspace-file-panel/acceptance/{performance.json,screenshots/（14 张）}`

## 5. 自检

- 未修改产品/测试/构建/事实源/spec/plan：**是**（唯一写入：tasks.md 追加 Convergence 段；其余为本报告与 skill-runs）
- 未执行修复：**是**（发现差距仅追加任务并停止）
- 结论均区分实测/推断：**是**（F1 明确标注静态推断；F3 为色值实测计算；F2/F4 为代码静态核验）
- 未夸大：**是**（外部模式真实 E2E 缺失、截图宽度、性能样本差异均如实记录）
- process-audit 结论：**UNVERIFIED**（本轮未执行；待 Converged 后的终局轮运行 skill-audit/state-lint/doc-lint 并签署）
- final block：**未开始**（按协议 Tasks appended 后不执行 L3/L4/L5）
- 同 HEAD 复核：`git rev-parse HEAD` = `2061d4f7f86e431b6776b8dc9c03cf855791079e`（与开工一致；L3/L4/L5 未执行，无跨 HEAD 风险）
- 工作树披露：Skill 调用期间宿主自更新产生 `.qoder/skills/*`（9 个 SKILL.md）与 `.specify/*`（integration 1.4.6→1.4.7、manifest、markdown_sections.py）修改；**非本审计写入、未提交**，留待 lead 处置（不影响 004 代码/测试/规格）。
