# 验收矩阵：005-neutral-minimal-ui（converge R5 终局；产品代码与 R4 相同 → 复用 R4 独立截图）

- 验收对象：最终代码 HEAD `4cfbaf8`（R5；L3/L4/L5 同一 HEAD；产品代码 `5e0a992`，B12 仅测试）
- 截图复用：`git diff 5e0a992..4cfbaf8`（排除 e2e/tasks/.sdd）为空 → 复用 R4 `acceptance/audit/final/` 11 张独立重拍截图（见 `r5-acceptance-addendum.md`）；R5 新增证据 `r5-targeted-raw.log`、`r5-l5-raw.log`
- 历史：R4 段（HEAD 5e0a992）记录当时 L5 缺口 T052–T055；R5 已修复并全绿
- 方法：真实 Electron + 真实 opencode 引擎 v2.4.3（隔离 XDG/userData；mock 仅模型后端）；独立操作与截图（`acceptance/audit/final/`，11 张，`scale:'css'`）；命令/度量证据见 `acceptance/audit/final/acceptance-run.json`、`converge-probes/`、`l3-evidence.md`
- 判定：PASS / FAIL / BLOCKED（附原因）；每行证据列给出截图或 JSON/日志定位
- **门③状态（R5）：审计侧 PASS**——T052–T055 已修复（定向 18/18；L5 50/50）；process-audit R5 含 B4 用户书面豁免（`process-audit-addendum.md`）与更正说明。FR/SC/NFR 状态回写与门③材料由 lead 提交

## FR-036 中性极简视觉基线 v2

| # | 检查点 | 判定 | 证据 |
|---|---|---|---|
| FR-036(a) | 方案 A 色板值（canvas/sidebar/hover/active/bubble/text/border/primary/accent/danger/warning） | PASS | `tokens.css` 实测值与 architecture §UI/UX 一致；`home-1280/chat-1280/settings-1280/files-*` 截图 |
| FR-036(b) | 布局 tokens（侧栏 264/48、顶栏 52、720 列、预览 560、树/上下文 320、Composer 24、卡片 14、模态 16） | PASS | `acceptance-run.json files1920/breakpoints`；CSS 实测（720 列 max-width、圆角 token） |
| FR-036(c) | 品牌入侧栏头部；顶栏仅面包屑/状态胶囊/面板开关；引擎/设置/切换器在侧栏底部 | PASS | `home-1280.png`、`chat-1280.png`；`acceptance-run.json checks.home`（brandInSidebar=true、brandInTopbar=false、contextOpen=false） |
| FR-036(d) | 状态「圆点+柔和胶囊」、运行中计时、文案不只靠颜色 | PASS | `chat-1280.png`（运行中 · 0m00s + 圆点）；`acceptance-run.json checks.busy`；CSS `::before` 圆点 |
| FR-036(e) | 仅浅色（系统深色仍浅色） | PASS | `acceptance-run.json checks.darkTheme=true / darkBodyBg=rgb(255,255,255)` |
| FR-036(f) | 无 Qoder 素材/外部字体；系统字体栈 | PASS | `checks.home`（qoder=false、fontFace=0、fontResources=[]、bodyFont=系统栈） |

## FR-037 四栏文件预览与会话共存

| # | 检查点 | 判定 | 证据 |
|---|---|---|---|
| FR-037(a) | ≥1784 四栏（264/≥640/560/320）且会话保持挂载可见 | PASS | `files-1920.png`；`checks.files1920`（264/776/560/320，scrollWidth=1920） |
| FR-037(b) | 断点矩阵：1560≥736；1464 640–735；1248 rail 48；1024 预览 384；<1000 禁止 | PASS | `checks.breakpoints`（1560=264/736/560；1464=264/640/560；1248=48/640/560；1024=0/640/384）；`checks.t050`；`preview-blocked-960.png` |
| FR-037(c) | <1784 覆盖树：不遮会话、Esc/外点关闭、选中关闭刷新、焦点返回 | PASS | `files-overlay-1280.png`；`checks.overlayFocus=切换文件树`；探针（选中文件后关闭+预览刷新，R2/R3） |
| FR-037(d) | 预览头：路径/体积/修改时间/刷新/复制绝对路径/外部打开 | PASS | `files-1280.png`、`checks.files1280.header`（工作空间›README.md · 43 B · 修改于…）；按钮 aria 可见 |
| FR-037(e) | 状态栏：语言/编码/换行/只读；非文本显示类型与只读 | PASS | `checks.files1920.statusbar="Markdown · UTF-8 · LF · 只读"`；单测 `preview-status`（图片/二进制/超限） |
| FR-037(f) | 上下文默认态（≥1280 展开/1024–1279 40 轨/<1024 沿用；主页 40；预览态仅文件树；手动记忆） | PASS | `home-1280`（data-context-open=false）；`chat-context-1280`（320 展开）；`files-1920`（预览态仅文件树）；R2/R3 探针 |
| FR-037(g) | 关闭预览布局恢复；切空间清空预览；<1000 缩窗自动关闭并提示 | PASS | `preview-blocked-960.png`（自动关闭提示与拦截）；`checks.blocked960=0`；useFiles 重置逻辑（R2/R3 实测） |

## FR-038 统一设置模态

| # | 检查点 | 判定 | 证据 |
|---|---|---|---|
| FR-038(a) | 居中模态约 1024×640、max-width/max-height、内容滚动、Esc/关闭释放焦点 | PASS | `settings-1280.png`；`checks.settings.dialogCount=1`、`escClosed=true`、`focusAfterClose=设置`；R3 960 实测 544≤545 内部滚动 |
| FR-038(b) | 左导航六项（引擎/更新/模型/隐私/权限规则/关于）+ 单列内容 + 高亮 | PASS | `checks.settings.nav` 六项；截图模型页高亮 |
| FR-038(c) | Provider 行式：连接方式/凭证各一行，认证方式仅一次；增删激活凭证/OAuth 可用 | PASS | `settings-1280.png`；`checks.providerTags`（gold 5.40/blue 5.50）；`checks.aaProviderRows`（17 条 0 违规）；E2E us8 凭证 CRUD 9/9 |
| FR-038(d) | 六项功能与既有 IPC 不变；权限规则按活动空间 | PASS | 共享契约 diff 无 settings 变更；L3 integration `ipc-contract` 7/7；us8/us4 既有行为（设置入口更新后由 T053/T054 覆盖回归） |
| FR-038(e) | 侧栏齿轮 + 应用菜单「设置」；无顶栏设置按钮；无新快捷键 | PASS | `checks.settings.menuEntry=true`；`chat-1280` 顶栏无设置；应用菜单模板单测 |
| FR-038(f) | loading/empty/error/disabled 齐全、错误可读 | PASS | `settings-1280`（禁用模型/凭证空态）；`aaSettingsEngine/Models` 扫描；us8 状态取证 |

## FR-039 ChatGPT 式主页

| # | 检查点 | 判定 | 证据 |
|---|---|---|---|
| FR-039(a) | 问候标题+副标题+4 建议卡+居中 Composer | PASS | `home-1280.png`；`checks.home`（suggestions=4、greeting） |
| FR-039(b) | 建议卡点击填入标题并聚焦、不发送 | PASS | `checks.suggestion`（value=解释这个代码库、focus=消息输入；仍 home） |
| FR-039(c) | 启动回主页；恢复活动空间/列表；不自动打开上次会话 | PASS | `checks.restartHome=true`；`checks.scratchVisibleAfterRestart=true`；us1-workspace E2E（回主页+列表仍在+可手动打开） |
| FR-039(d) | 无会话发送自动建会话；真实目录优先，否则 scratch | PASS | `scratch-recent-1280.png`；`checks.scratchRecent`；R2/R3/R4 探针（一会话一目录） |
| FR-039(e) | busy 仅停止；输入可编辑；Enter queue/steer；控件保留；主页附件禁用（无空间）/模型 chip 只读 | PASS | `chat-1280.png`；`checks.busy`（stop=true/send=0/queue/steer）；`home-1280`（附件禁用、只读 chip）；单测 home-view |
| FR-039(f) | 引擎未就绪禁用+提示；无启用模型禁用+设置引导；失败保留草稿；建议卡可用 | PASS | `home-view`/`home-send` 单测 + AppShell 引擎状态承载（代码审查）；R4 探针建议卡/发送 |
| FR-039(e/f 回归) | queue/steer Enter 实测 | PASS | R3 探针「排队消息」出现 `composer-queue` chips；顶栏计时 0m00s |

## FR-040 默认临时工作空间

| # | 检查点 | 判定 | 证据 |
|---|---|---|---|
| FR-040(a) | 按会话创建 `<userData>/scratch/<date>/<scratchId>`；一会话一目录；仅 app 数据目录 | PASS | R2/R4 探针（主页发送 1 索引/1 会话；scratch 内新建 → 新目录 +1，旧目录仍 1）；`scratch.test.ts` 12 例 |
| FR-040(b) | 未选真实目录聚合全部 scratch（updatedAt desc，同值路径稳定；每目录取最新） | PASS | `checks.scratchRecent.sessions=[乙,甲]`；`scratch-recent-1280.png`；单测 `use-scratch-sessions` 11 例 |
| FR-040(c) | 切换器显示会话标题（无标题时间戳兜底）；可选中/移除；不显示路径 | PASS | `checks.t049.labels=engineTitles=[验收临时乙,验收临时甲]`、hasPath=false；`scratch-recent-1280.png`；新建/重命名同步（R3 探针） |
| FR-040(d) | 移除当前 scratch → 主页；下次发送重建；仅删索引不删目录 | PASS | R2/R3 探针（移除回主页；重建新目录）；`workspace-service` 单测；E2E US4 |
| FR-040(e) | 独立配额 ≤20、不计入真实上限、按 lastOpenedAt 淘汰 | PASS | `normalizeScratchWorkspaces`/createScratch slice（代码）；`scratch.test.ts` 配额/排序用例 |
| FR-040(f) | PII：侧栏/切换器/上下文来源不显示 scratch 路径 | PASS | `checks.t049.hasPath=false`；`checks.pii.homePath=false`；`chat-context`「临时工作空间」；DOM 扫描无 scratch 路径 |
| FR-040(g) | 目录缺失/引擎不可用跳过并提示，不阻塞真实空间 | PASS | `useScratchSessions failedCount` 提示 + `selectScratchWorkspace` 失败回主页（代码/单测）；R2 探针 |

## FR-041 组件视觉重构与不回归

| # | 检查点 | 判定 | 证据 |
|---|---|---|---|
| FR-041(a) | 会话列表/搜索/新建/已归档、消息流、权限卡、工具卡、Composer、上下文、文件树/预览、空态/建议卡、状态胶囊、设置模态重样式 | PASS | 11 张 final 截图逐张评审（ux-review.md） |
| FR-041(b) | 保持状态机/数据流/业务契约；不改聊天/权限/文件只读边界 | PASS | `packages/shared` diff 仅 scratch；L3 integration 26+1s（含 ipc-contract/workspace-session/messages-prompt） |
| FR-041(c) | loading/empty/error/disabled 状态齐全且可读 | PASS | 截图空态/错误/禁用；`aa*` 扫描 0 违规；R2/R3 探针（新建禁用/引擎状态） |
| FR-041(d) | 键盘可达、焦点可见、Esc、对比度 AA、动效 ≤200ms | PASS | us7 E2E（Tab/焦点/Esc/探针）；`checks.reducedMotion=0ms`；AA 扫描 0 违规 |
| FR-041(e) | 既有 001–004 FR/SC 不回归（002 重启语义按 005 替代） | **PASS** | R5：T052–T054 修复后定向 18/18（us1/us3/us4 全量 + neutral-ui 全量）；L5 全套 **50/50 passed**（12 spec，含全部 001–004）；`r5-targeted-raw.log`/`r5-l5-raw.log` |

## SC-019 视觉基线与可访问性

| # | 检查点 | 判定 | 证据 |
|---|---|---|---|
| SC-019.1 | UX 评审 0C/0H、MEDIUM ≤5；原型逐页偏差记录 | PASS | `ux-review.md`（0C/0H/1M/6L） |
| SC-019.2 | 1280×800 主页/会话/设置、1920×1080 四栏、1280 降级态截图齐全；1024/960 无破版 | PASS | 11 张 `acceptance/audit/final/`（尺寸/manifest 记录）；无横向溢出 |
| SC-019.3 | 正文/次要/占位 ≥4.5:1；状态不只靠颜色 | PASS | 独立 AA 扫描：home 20/0、chat busy 83/0、settled 77/0、settings-engine 28/0、settings-models 40/0、provider 行 17/0、files 34/0、1920 49/0；gold 5.40、blue 5.50 |
| SC-019.4 | 无 Qoder 素材/外部字体；仅浅色 | PASS | `checks.home`（qoder=false/fontFace=0/无字体资源）；`darkBodyBg` 白 |

## SC-020 四栏与断点

| # | 检查点 | 判定 | 证据 |
|---|---|---|---|
| SC-020.1 | 1920 四栏同时可见；1560/1464/1280/1024 会话宽度符合（≤1px） | PASS | `checks.files1920`、`checks.breakpoints`（776/736/640/640；rail/rail/hidden 模式正确） |
| SC-020.2 | 会话始终可见且 ≥640（≥1000）；<1000 打开拦截/已开缩窗自动关闭 | PASS | `checks.breakpoints`（chat≥640）；`preview-blocked-960.png`；`checks.blocked960=0` |
| SC-020.3 | <1784 覆盖树开合、不遮会话、Esc/选中行为 | PASS | `files-overlay-1280.png`；`checks.overlayFocus`；R2/R3 探针 |
| SC-020.4 | 预览头/状态栏字段齐全率 100%；关闭后布局恢复 | PASS | `checks.files1920.header/statusbar`；关闭预览后布局（R2/R3 探针） |
| 备注 | 1248 断点溢出断言：R4 因 160ms 过渡时序失败（稳态无溢出）；R5 T055 稳定化后 L5 全绿 | PASS（稳态） | `l3-evidence.md` R4/R5；T055（等待侧栏宽度稳定）已在 L5 50/50 中验证 |

## SC-021 设置模态

| # | 检查点 | 判定 | 证据 |
|---|---|---|---|
| SC-021.1 | 六项可打开并执行关键操作；IPC 与旧版一致（无新增设置 IPC） | PASS | L3 integration ipc-contract 7/7；`checks.settings`；us8 9/9（B11 后） |
| SC-021.2 | Provider 认证方式出现次数=1；凭证增删激活可用 | PASS | `checks.providerTags`、`aaProviderRows`；`settings-1280.png`；E2E us8 |
| SC-021.3 | 两侧栏齿轮/菜单入口打开同一模态并定位正确页签；1024/960 内部滚动、无横向溢出 | PASS | `checks.settings.menuEntry=true`；R3 960 探针（544≤545、overflow auto、无横向溢出） |
| SC-021.4 | 1280×800 设置截图与原型对照 | PASS | `settings-1280.png`；`ux-review.md`（含 LOW 偏差） |

## SC-022 主页与临时空间

| # | 检查点 | 判定 | 证据 |
|---|---|---|---|
| SC-022.1 | 启动 100% 回主页；上次会话不自动打开；活动空间/列表恢复 | PASS | `checks.restartHome`、`scratchVisibleAfterRestart`；us1-workspace E2E |
| SC-022.2 | 无目录发送创建 scratch+会话并出现在侧栏「最近」；切换器标题；重启仍可打开 | PASS | `checks.scratchRecent`、`checks.t049`；`scratch-recent-1280.png`；R2/R4 探针 |
| SC-022.3 | 真实目录时侧栏仅该目录会话；临时会话不混入 | PASS | E2E US4（真实目录会话 0 混入）；R2 探针 |
| SC-022.4 | 建议卡 100% 填入聚焦；无会话发送自动建会话；无启用模型禁用+「设置 → 模型」引导 | PASS | `checks.suggestion`；`home-send`/`home-view` 单测；R4 探针 |
| SC-022.5 | scratch 聚合 ≤2s（≤20 条）；布局重算 ≤16ms | PASS | `checks.scratchAggregationMs`（2 目录 12.8ms）；`checks.layoutPerf`（1000 次 1.26ms，均值 0.0013ms）；B8 20 目录基线 724.3ms |
| SC-022.6 | 测试档位遵循 testing-standards（批次 L1+L2；converge L3+L5；全套一次） | PASS | `l3-evidence.md`（L3 一次、L5 一次 + 失败用例复跑 2 次政策） |

## NFR-013 / NFR-014

| # | 检查点 | 判定 | 证据 |
|---|---|---|---|
| NFR-013 | 中性色板 AA、reduced-motion、系统字体、无 Qoder、仅浅色 | PASS | AA 扫描 0 违规；`reducedMotion=0ms`；`home` 字体/Qoder 检查；`darkBodyBg` 白 |
| NFR-014 | 预览 ≥1000 时会话 ≥640；断点矩阵与缩放无横向溢出；<1000 拦截提示 | PASS | `checks.breakpoints`/`t050`（scrollWidth=视口）；`preview-blocked-960`；T055 稳定化后 L5 全绿 |

## 门禁判定汇总

- 产品行为验收（R5）：**FR-036~041 全部 PASS**（含 FR-041(e) 回归验证）；SC-019~022 全部 PASS；NFR-013/014 PASS。
- **R5 终局**：L3 PASS（968/969，1 既有 skipped）、L4 PASS（455/894ms）、L5 PASS（50/50）；process-audit R5 PASS（B4 历史 FAIL 已用户书面豁免＋更正行；state/doc/repo PASS，2 WARN 私有仓库残余 PII/邮箱）。
- 残余风险：私有仓库 PII/真实邮箱（公开前处置）；E2E 重写的验收基线截图/performance（未提交，待用户授权恢复）；B4 历史过程违规（已豁免并记录）。
- 修复批（B12）完成后：更新测试 → 重跑 L3/L4/L5（新 HEAD）→ 重跑四机检 → 用户裁决 B4 豁免/更正。

---

# 迭代验收段（2026-12-03 UX backlog；converge-iteration-R2）

- 验收对象：产品/测试/构建 HEAD **`1135a2d`**（执行 HEAD `7ad720e`，仅 `.sdd` 状态差）；B15 已修复 T065。
- 证据：①B15 迭代截图 7 张（`acceptance/iteration/`，committed；L5 前独立校验宽高/sha256 **7/7**、总 405,975B）；②auditor R2 独立真实 Electron + 真实引擎探针 `acceptance/audit/iteration-final/iteration-r2-probe.json`（**10/10 PASS**）；③L5 全套 **51/51**（`l3-evidence.md` 迭代段）；④B15 定向 neutral-ui **10/10**（lead 核验）与单测盒模型契约。

## FR-036(c) 顶栏胶囊顺序（迭代修订）

| # | 检查点 | 判定 | 证据 |
|---|---|---|---|
| FR-036(c) | 品牌在侧栏；顶栏仅面包屑+胶囊+面板开关；胶囊紧跟面包屑、actions 不含胶囊 | **PASS** | 探针 `FR036c_shell`（brandInSidebar=true/brandInTopbar=false/topbarHasSettingsButton=false）、`L1_pill`（pillInLeft=true、navBeforePill=true、pillInActions=false）；`chat-1280.png` |

## FR-037(h) 右栏标题统一

| # | 检查点 | 判定 | 证据 |
|---|---|---|---|
| FR-037(h) | 预览态常驻第四栏与覆盖层标题/aria 均「工作区文件」；开关文案仍「切换文件树」 | **PASS** | 探针 `L5_file_titles`（overlay aria/header=工作区文件；column aria/title=工作区文件；Esc 后焦点回「切换文件树」）；`files-1920.png`/`files-overlay-1280.png`；file-panel 11/11 |

## FR-038(b) 设置导航/版本/模型标题

| # | 检查点 | 判定 | 证据 |
|---|---|---|---|
| FR-038(b) | 六项导航含线性装饰图标（aria-hidden）；底部 `Riccon Studio v<version>`；模型页「模型」/列表「可用模型」；不新增「查看模型」 | **PASS** | 探针 `L3_settings`（6 项全含 aria-hidden svg；foot=Riccon Studio v0.1.0；h5=模型/可用模型；hasViewModels=false；Esc 关闭焦点回「设置」）；`settings-1280.png` |

## FR-039(a)(e)(f) 主页建议卡 / Composer

| # | 检查点 | 判定 | 证据 |
|---|---|---|---|
| FR-039(a) | 4 建议卡 icon 30×30 居左 + title/description 文本列；gap 11、padding 14×15（≤1px） | **PASS** | 探针 `M1_suggestion_grid`（display=grid、gap=11、padding=14/15、icon=30×30 span2、同列且描述在标题下）；`home-1280.png` |
| FR-039(b) | 建议卡点击填入并聚焦、不发送 | **PASS** | 探针 `FR039ab_suggestion_click`（value=解释这个代码库、focus=消息输入、仍在主页） |
| FR-039(e) | 提示位于卡外下方且居中；chip 固定「Riccon Agent · 默认」；卡不越 720 内容列 | **PASS（F1 已修复）** | 探针 `L2_home_chip_hint`：card=**720=wrap**、boxSizing=border-box、hint↔card=**0px**（R1 748.33/14.17 → 修复）；`L2_chat_composer`：card=**648=wrap**、右缘 936≤960、hint↔card=0、gap=7；`home-1280.png`/`chat-1280.png` |
| FR-039(f) | 无启用模型时 chip 文案不变、发送禁用+引导（代码/单测） | **PASS** | `home-view.test`（固定 chip 三态+禁用引导）、Composer 实际状态（无 provider 探针中 chip 仍固定文案）；FR-039(f) 既有覆盖保持 |

## LOCAL-UI-001..006（迭代验收项）

| # | 检查点 | 判定 | 证据 |
|---|---|---|---|
| LOCAL-UI-001 | M1 建议卡布局 ≤1px、截图对照、点击不回归 | **PASS** | 探针 `M1_suggestion_grid`/`FR039ab_suggestion_click`；`home-1280.png` |
| LOCAL-UI-002 | 胶囊紧跟面包屑、面板开关在右 | **PASS** | 探针 `L1_pill_and_L4_session_row`；`chat-1280.png` |
| LOCAL-UI-003 | 提示卡下、chip 只读固定文案 | **PASS** | 探针 `L2_home_chip_hint`/`L2_chat_composer`（F1 修复后） |
| LOCAL-UI-004 | 六图标+版本 footer+「模型」标题 | **PASS** | 探针 `L3_settings`；`settings-1280.png` |
| LOCAL-UI-005 | 常驻/覆盖层标题「工作区文件」+断言同步 | **PASS** | 探针 `L5_file_titles`；B15 E2E US6/file-panel 断言 |
| LOCAL-UI-006 | L4/L6 不修：会话行无新增时间/状态文案；1024 非预览聊天 440 保持且无叠压 | **PASS（防回归）** | 探针 `L1_pill_and_L4_session_row`（timeNodes=0、行文本=标题）、`L6_1024_chat440_t050`（440、overflow=0、无交叠、scrollWidth=1024） |

## 预算与 PII

- 迭代截图 7 张：1280×5 + 1920×1（四栏例外，`current.evidence.screenshot_width_exceptions`）+ 960×1；总 405,975B（≤20MB）；manifest sha256/尺寸 7/7；目视无 home/用户名/邮箱路径。
- DOM PII 探针：body 文本不含 home 路径/本机用户目录前缀/邮箱正则。

## 汇总

- FR-036(c)/037(h)/038(b)/039(a)(e)(f) 全 **PASS**；LOCAL-UI-001..006 全 **PASS**；L4/L6 防回归 **PASS**；无 FAIL/BLOCKED。
- 已知 LOW 残留（不阻断，backlog）：`zhCN.models.sectionHint` 旧文案。
