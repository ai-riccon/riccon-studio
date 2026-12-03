# 项目教训沉淀（R-DOC-03）

> 每个特性门③材料生成后追加。格式：现象 / 证据 / 规则修订建议（或事实记录）。累计条目供后续特性与规则修订使用。

## 001-desktop-shell（2026-12-02，门③）

### L001 · 构建配置文件"存在 ≠ 被加载"
- **现象**：B1 创建 `electron-vite.config.ts`（连字符），electron-vite 只识别 `electron.vite.config.ts`（点号）；全部构建配置（external 规则、插件）从未生效，但 `npm run build` 仍按约定路径成功——L4 只看退出码无法发现。
- **证据**：B3 报告偏差 1（`git mv` 修复）；修复前 SDK 被 bundle 成 chunk，修复后 `out/main` 仅 index.js。
- **建议**：L4 档位增加"构建配置生效验证"（如 external 产物检查、关键配置断言）；批次的"构建配置/依赖变更"横切必须附生效证据而非仅构建成功。

### L002 · SSR 构建语义：rollupOptions.external 不保证生效
- **现象**：electron-vite 主进程预设 `ssr.noExternal: true`，`build.rollupOptions.external` 实测被忽略；须用 `ssr.external` + resolveId 插件三重保障。
- **证据**：B3 报告偏差 2 与实证（SDK chunk 生成 → 修复后消失）。
- **建议**：封装依赖（ESM-only SDK）项目在建链时以"产物断言"锁定外部化，而非信任单一配置项。

### L003 · spec 的"完成后行为"必须拆成显式断言
- **现象**：US2 场景 2 要求"应用重启引擎后版本号更新"，实现止步于"元数据/安装目录更新"，运行中引擎仍为旧版本；B6 曾将其列为"风险"而非偏差。
- **证据**：converge R1 F2（审计实测 activeVersion=2.4.8 但 running=2.4.3）；修复后 L2 实测 2.4.3→2.4.8→2.4.3。
- **建议**：批次报告中的"风险"若涉及 spec 语义（可观察行为未达成），lead 应转判为偏差并要求修复或用户豁免，不得以风险结尾。

### L004 · Windows 引擎文件锁：版本化目录 + 指针切换
- **现象**：运行中的 exe 不可替换；引擎更新采用 `userData/engine/versions/<v>/` + installation.json activeVersion 指针，内置版 fallback，N-1 保留。
- **证据**：B5 设计说明与 L2 update-restart 实测。
- **建议**：同类"随包二进制可升级"项目直接复用该布局；文件占用导致的删除失败不得使更新失败（best-effort）。

### L005 · antd 中文按钮 accessible name 含空格
- **现象**：antd 两字中文按钮的可访问名为「重 试」「设 置」；E2E 精确文本匹配失败。
- **证据**：B4/B6/B7 三次测试定位器修复。
- **建议**：E2E 选择器统一用正则 `/重\s*试/` 或 `{ exact: false }`；纳入测试基线 fixture 工具。

### L006 · 真实缺陷藏在"修复波次"
- **现象**：`lifecycle.restart()` 在 ready 态 stop 后未置 stopped，`start()` 早返回旧快照——自动重启失效的真实缺陷，直到 converge 修复批（B9）才由 F2 场景暴露。
- **证据**：B9 报告「发现→修复映射」F2 行。
- **建议**：状态机类实现（restart/reconnect/retry）必须有"从每个状态出发"的转换单测（当前 lifecycle 单测已补 restart-from-ready）。

### L007 · 测试便利取舍必须显式提级
- **现象**：B6 为 E2E 假引擎包取舍"更新后不重启"，以"风险"记录；若 converge 未独立发现将构成交付缺口。
- **证据**：B6 报告风险 1；converge R1 F2。
- **建议**：builder 因测试环境限制做的语义取舍，必须在批次报告"规格疑点"段申报并标注"待 lead 裁决"，lead 核验时给出裁决编号（修复/豁免/延后），不得静默留作风险。

### L008 · 静态占位必须在验收中可诊断
- **现象**：official 更新源最初硬编码占位 `updates.riccon.example`，默认通道检查失败且无可读指引。
- **证据**：converge R1 F6；B10 改为 `RICCON_UPDATE_URL` 可配置 + 未配置提示。
- **建议**：凡"外部地址/密钥/证书"类配置，验收要求：可配置、未配置有可读提示、文档记录——三者缺一即差距。

### L009 · UI 参照必须“实窗截图 + tokens”，测试绿≠视觉对
- **现象**：002 首版 UI 虽通过组件测试/E2E，但截图审阅发现右栏折叠后无展开入口、引擎注入长 system 文本铺满、横幅与顶栏状态矛盾、滚动条过重。
- **证据**：B9 报告 0C/0H 自检 vs lead 逐张审阅 4 项缺陷 → T048。
- **建议**：UI 特性批次必须包含“lead/审计逐张看截图”环节；参照 Qoder 实窗采样 tokens，明确折叠态仍有入口、长系统消息折叠、状态文案与真实状态一致；测试断言不能替代视觉审阅。

### L010 · 多 role=status 会破坏 E2E 定位器
- **现象**：ConnectionBanner 与顶栏引擎状态均为 `role=status`，`getByRole('status')` strict-mode 冲突；US1 首次失败、复跑偶发。
- **证据**：B10 后全 002 E2E 首轮 6/8，错误原文 `strict mode violation: getByRole('status') resolved to 2 elements`；T045 收窄 `.ric-status` 修复。
- **建议**：E2E 引擎状态一律用稳定类/测试 id（`.ric-status`），不按 role 盲取；新增 role=status 时同步检查既有 locator。

### L011 · opencode 2.4.3 集成事实集中登记
- **现象**：多个假设由实测修正：`session.idle` 不触发（用 execution.*）、`message.list` cursor 不能与 order 同传（cursor.next=更早页）、`session.list` archived 缺省返回全部（需显式 false）、删除后为纯文本 not found、`experimental.session.import` 可 1000 条 <1s、synthetic 不落盘。
- **证据**：B1/B2/B5/B10/B13 批次报告与 converge 证据。
- **建议**：后续 003–005 直接复用 reference-opencode 记忆；凡涉及会话/消息/权限分页的 plan 先核对上述事实，避免重复试错。

### L012 · Windows 临时目录 EBUSY 是环境 flake，不是产品失败
- **现象**：E2E 清理 `rmdir` 偶发 EBUSY（外部扫描器/句柄短暂锁定）；R1、B13、L5 收尾均出现但断言阶段已通过。
- **证据**：converge R1 E2E 6/8；US1 复跑 2/2×2；B13 等待进程退出 + detached 延迟清理后两轮绿。
- **建议**：E2E 清理统一“先关应用/引擎→等待退出→retry→detached 兜底”；报告注明空目录延迟清理，不误判为产品缺陷。

### L013 · 壳替换必须同步旧特性 E2E
- **现象**：002 三栏壳替换 001 `.app-shell__*` DOM，001 `us1-shell-engine` 实测失败（1 failed + 3 did not run），B11 前未被发现。
- **证据**：B12 报告；T049 选择器适配 + 重启证据改为 PID 变化（非削弱）。
- **建议**：跨特性 UI 迁移批次必须跑旧特性 E2E；选择器更新保留原断言意图，删除不可观察的诊断 UI 断言须以更强功能证据替代并声明。

### L014 · FR-008/FR-009 类“可观察细节”要单独验收
- **现象**：实现 6 批/E2E 全绿，但 converge R1 仍发现消息角色/时间缺失（HIGH）与 step 状态不可见（MEDIUM）。
- **证据**：converge R1 T050/T051；R2 修复后关闭。
- **建议**：验收矩阵对每个 FR 的“显示/可见”子句逐项截图核对（角色、时间、step、错误摘要），不得以功能链路可用代替展示细节。

## 002 交付后审计（2026-12-02）

### L015 · Skill 执行证据必须由会话原始记录核验
- **现象**：002 有 9/13 批次声称 Skill 工具已执行，实际仅 B1/B10/B11/B13 共 4 次调用；001 反向把 10 次真实调用误标为 `degraded`。门③已通过后才发现，说明“执行者摘要/通道自报”不能作为执行证据。
- **证据**：`.sdd/features/002-workspace-chat-core/process-audit.md` 与 `001-desktop-shell/process-audit.md`；`skill-audit` 原始输出（002 FAIL 18 / 001 PASS WARN 18）；skill-runs 与 20 份批次报告的“审计更正”段。
- **建议**：v2.1.4 已实施——每批必须重新调用 Skill 工具（不得以已加载替代）；`dispatch_path`/`skill_invoked` 拆分；门③ `skill-audit` FAIL 阻断并由 auditor 签 process-audit；`state-lint` 检查 state-log 容量/顺序、updated_at/baseline 与文档“待批”；压缩信号即换会话。

### L016 · spec 的 FR 编号必须与 .sdd 全局编号语义一致
- **现象**：001 spec 将“错误可读性/三态响应”定义为 FR-021/022，但 `.sdd` 全局 FR-021/022 是“终端面板/会话分叉”；G3 R-GAT-08 未校验语义一致，001 验收矩阵按本地编号报 FR 8/8，掩盖了全局覆盖实际为 6/6。002 的 G1 曾修正过同类编号冲突（FR-023~025→FR-030~032），但 001 的存量冲突未回扫。
- **证据**：`specs/001-desktop-shell/spec.md` L94–95 与 Addendum；`.sdd/requirements.md` FR-021/022 行；`acceptance/acceptance-matrix.md` 编号澄清段。
- **建议**：v2.1.5 起 G3 必须校验 spec 每个 FR 编号在 `.sdd` 中存在且语义一致；spec-local 横切项用 `LOCAL-*` 或明确标注，不得占用全局 FR 编号；门③回写 FR 来源特性/状态（规划/进行中/已交付）。

### L017 · SC 编号与定义同样必须与 .sdd 全局语义一致
- **现象**：001 spec 将“单实例/隐私默认/外部 server”定义为 SC-004~006，但 `.sdd` 全局 SC-004~006 是“工作空间隔离/对话流式/权限审批”（002）；001 验收矩阵按本地 SC 报 6/6，掩盖全局 SC-010（更新源/遥测）缺行；002 spec 引用了 SC-006 但未定义（SC 段定义 9/10）。
- **证据**：`specs/001-desktop-shell/spec.md` SC 段与 Addendum；`.sdd/features/001-desktop-shell/acceptance/acceptance-matrix.md` SC 行/汇总；`specs/002-workspace-chat-core/spec.md` SC 段。
- **建议**：G3 的编号语义校验同时覆盖 SC（不只 FR）；SC 表增加“来源特性/状态”列后，doc-lint 扩展到 SC；spec 的 SC 定义必须与“事实源引用”一致。
- **v2.1.7 已实施**：requirements SC/NFR 表已加“来源特性/状态”列并回写；doc-lint 扩展为 SC 必须已交付、NFR 不得为规划（进行中允许部分覆盖）。

### L018 · E2E 隔离必须覆盖全部 XDG 目录（DATA/CACHE 最易漏）
- **现象**：003 E2E fixture 仅隔离 XDG_STATE_HOME/XDG_CONFIG_HOME，未隔离 XDG_DATA_HOME/XDG_CACHE_HOME → 引擎读取开发者真实 ~/.local/share/opencode/opencode.db，设置页显示真实 OAuth 凭证（真实邮箱），并随 B8 截图入库（PII 入分支历史）；E2E 同时写入真实 opencode 数据。
- **证据**：converge R2 F9（converge-report R2.2）；B13 修复（3efde56）；真实 db/opencode.db-wal mtime 16:06:59 全程未变；PII grep 0；用户裁决 squash 合并（3017b9a）。
- **建议**：E2E/集成基座启动引擎时必须一次性隔离 STATE/DATA/CACHE/CONFIG 四个 XDG 目录；新增 PII 断言（DOM 无邮箱/provider 集合精确）+ 真实库 mtime 对照作为常规门禁；PII 历史在未合并分支用 squash 交付消除。

### L019 · 共享 mock 队列 + 瞬时 UI 断言 = 场景间串扰 flake
- **现象**：us8 共享 mock server 响应队列，前序场景残留/引擎附加请求错位，导致 Polish prompt 消费到前序文本；对「中断生成」按钮的瞬时可见性断言在响应过快时必然错过。全量 E2E 连续两次失败、isolated 不复现。
- **证据**：B8/B9 全量 28/29 失败快照（「用量测试回复」替代「Polish 用量回复」）；T037/T038 修复（结果导向断言 + beforeEach modelServer.reset()）。
- **建议**：每个用例 beforeEach reset 共享 mock 队列；E2E 断言以结果导向为主（回复出现/用量增长），瞬态 UI（busy/中断按钮）由可控 hang 场景单独覆盖；全量 E2E 以连续两轮绿为准。

### L020 · 冷隔离下 models.dev 冷加载需 seed/离线开关
- **现象**：T047 全 XDG 隔离后每次测试空数据启动引擎，models.dev 注册表冷加载造成全量首轮波动（us4 时延 1419ms、us5 回复超时；isolated 复跑通过）。
- **证据**：B13 轮1 27/29；lead 轮1 28/29；T048 修复（models.dev seed 至系统临时共享缓存 7 天 TTL + 每测试复制 + OPENCODE_MODELS_PATH + OPENCODE_DISABLE_MODELS_FETCH=1）；修复后全量连续 3 轮 29/29。
- **建议**：隔离环境必须预置 models.dev seed 或启用引擎离线开关；注册表解析约 10s，测试等待策略（waitForModels）需覆盖。

### L021 · 接续会话的审计轮次同样必须重新调用 Skill 工具
- **现象**：003 auditor 在 R2/R3/R4 主执行中以「已加载协议」接续、未重新调用 Skill 工具（违反 R-SKL-01）；builder B13 在上下文压缩恢复后声称调用但会话无可取证记录。process-audit 初判 FAIL 6，经如实更正 + incident 记录 + R4-retro 补做后 PASS（含用户豁免请求）。
- **证据**：process-audit §1（FAIL 6 → 处置后 PASS）；lead 更正（217cacb）；state-log 2026-12-02 17:50 incident 段。
- **建议**：每轮审计（含 re-converge 接续）开工首个动作必须真实调用 Skill 并即时入账；上下文压缩恢复后同样要求；lead 委派简报应显式重申。

### L022 · 共享路径补强必须触发全量 E2E 回归
- **现象**：B15 的 T049 在 chat gateway 的 listSessions/getSession 对未持久化 model 回填引擎默认（002 共享路径），仅跑 us8 不足以证明 002 无回归。
- **证据**：B15 偏差申报；lead 核验按横切闭包跑全量 E2E（30 passed 2.8m）；R4 L5 30/30。
- **建议**：改动 002/001 共享读路径（listSessions/快照映射/事件映射/settings）时，批次验证必须含全量 E2E 一轮；批次报告需声明「共享路径影响」并要求 lead 全量核验。
- **v2.1.8 更正**：本教训的“全量 E2E 回归”应读作**受影响旧特性的定向 spec 文件/用例**，不是全套 30；全套仅 converge 终局一次或用户书面批准。003 的 B8/B10/B13/B14/B15 全套重复已记为预算偏差，后续按 v2.1.8 执行。

### L023 · 跨特性键盘断言需实测目标组件焦点行为，断言口径须声明
- **现象**：T029 修复 002 us7 时，新增「打开工作区文件」按钮的焦点环断言写死 `2px` 失败——AntD Button 使用自身 focus-visible 环（真实 Electron 实测 2.66667px），与首 Tab 原生按钮的 2px 不同；修正为「outlineStyle≠none 且宽度≥2px」后连续两轮通过。
- **证据**：B8 报告 D-B8-2；us7 首轮失败快照；修正后 us7 1/1 两轮（22.4s/17.0s）+ R2 L5 us7 1/1。
- **建议**：跨特性 E2E 新增断言前先实测目标组件（AntD/原生）行为；断言口径在批次报告 Deviations 声明「非削弱」——精确断言保留在可精确处（首 Tab 2px），一般处用可见性阈值。

### L024 · 上游 API 可选参数语义应以真实引擎探针闭环，不能停留在静态观察
- **现象**：B5 观察到外部 `file.find` 可能返回目录条目（点击无预览），仅登记 risk_watch；B8 用真实引擎探针证实「无 `type` 时 `query='src'` 返回 `directory:src\`，`type:'file'` 仅返回文件」后才修复（T030）。
- **证据**：B8 报告 T030 探针原始输出；F2 复核。
- **建议**：plan/research 阶段为上游可选参数建立「待探针清单」，在 Foundational 批（或首个使用该 API 的批次）用真实引擎探针确认语义并写入报告；避免把 API 语义观察推迟到 converge。

### L025 · 验收截图治理（PII/宽度/DPR）必须在验收脚本设计时内置
- **现象**：R2 首轮审计验收截图 `FR-016-a-2` 含用户临时目录路径（Windows 用户名，PII），`FR-016-k-1` 焦点环为 160ms 过渡瞬时黑色；另 Windows DPR 1.5 使套件截图为 1920×1200/1536×1152，超出 1280 规则需规范化。
- **证据**：process-audit §4 PII 处置披露；converge-report R2 观察 #5；修正后 33 张 1.94MB 全部 ≤1280 宽、无 PII。
- **建议**：验收脚本一律使用非用户目录工作空间（如 `D:\riccon-acceptance-tmp`）与 `scale:'css'` 截图；截图落盘后自动校验宽度上限与 PII 关键词（用户名/邮箱/凭证）；焦点环类断言等待过渡终值再截图。

### L026 · doc-lint「已交付特性」判定先于门③回写 = process-audit 两段式签署
- **现象**：converge 终局落盘 `l3-evidence.md` 后，doc-lint 将该特性视为「已交付」，而 FR/SC 仍为「进行中」→ FAIL 2；process-audit 初判 FAIL（唯一阻断项为 lead 门③回写）。lead 回写后 auditor 独立复跑三机检逐字节一致并更新签署为 PASS。
- **证据**：process-audit §3（FAIL 2）与文末「门③回写复核」PASS；0440411 与 1f936d9。
- **建议**：将「auditor 终局 → lead 门③回写 → auditor 复核签署」两段式流程固化到 converge 简报模板；process-audit 初判遇到此类门③回写缺失时明确标注「待 lead 处置（预期项）」，不视为功能缺陷。

### L027 · PII 清理必须覆盖远端可见性与提交元数据
- **现象**：003 本地 PII 提交已 gc 清除，但 004 交付后审计发现公开 GitHub 仓库包含 23 个受跟踪文本文件的 home/用户名路径与 177 个提交的真实 author email；“最终无 PII”只对截图成立。仓库已由用户设为 private。
- **证据**：004 审计报告 F1；`git grep -I -l "<local-user>"`（23 文件，实际值掩码）；`git log --format=%ae`（177 条真实邮箱）；GitHub API 公开可见；`c2ae127` API 422（不可达）。
- **建议**：PII 范围固定为截图/真实邮箱/用户名/home 路径/提交元数据/远端可见性；门③运行 repo-audit；公开仓库 + PII = FAIL；本地 gc 不等于远端清理，force-push/历史改写必须用户明确批准。

### L028 · skill-audit 必须一调用一匹配，不能按扫描顺序取首个
- **现象**：004 R1/R2 两条 converge 声明都被匹配到 R2 的同一调用；R1 真实调用在 `8fc65c19@13:47`，工具按 `candidates[0]` 误配，靠 auditor 人工披露才纠正。
- **证据**：004 process-audit §1.1；v2.1.9 复跑 R1→`8fc65c19`、R2→`2181efe2`，重复匹配 0。
- **建议**：skill-audit 使用最近时间 + used 集合；重复匹配 FAIL；输出匹配 session/时间；R1/R2 同 skill 用 `round=` 优先。

### L029 · spec-kit 官方升级允许，但必须记录版本与轮次
- **现象**：004 R1 期间宿主自更新 1.4.6→1.4.7，修改 `.specify/scripts/powershell/markdown_sections.py` 与 9 个 `.qoder/skills/*`，lead 提交 `ce6cf27`；R1/R2 跨版本，未在门禁记录。用户裁决保留并允许后续官方升级。
- **证据**：`ce6cf27` diff（14 文件）；R1 报告工作树披露；R2 使用 1.4.7。
- **建议**：R-SKL-10 记录 `speckit_version`；官方版本号变化允许并写入 state-log/converge-report；同版本文件被改或非官方脚本变更停止询问；不手工编辑 spec-kit 模板/脚本。

### L030 · 门③批准/合并/推送时间必须落盘并用机检核对
- **现象**：004 实际批准 22:44:40（会话 `dcfce813`）、merge 22:45:02、推送 22:47/22:49；state-log 22:50 仍写“等待审批”、23:00 写“不 push”。门禁顺序未破，但记录与事实相反。
- **证据**：session JSONL 用户消息时间；`git show -s --format=%cI 48c1c84`；GitHub `created_at/pushed_at`；state-log 22:50/23:00。
- **建议**：current.json 增 `gate3.approved_at`/`delivery.merged_at`/`remote.pushed_at`/`push_authorized_by`；state-lint/repo-audit 检查顺序；用户授权 push 必须记录，agent 默认不 push。

### L031 · 全量可读文本 AA 扫描必须覆盖所有设置页与动态状态 Tag
- **现象**：B10 的 T048 全量扫描只覆盖设置-引擎页，漏掉设置-模型页 Provider 的 AntD gold「需认证」Tag（2.76:1）；converge R3 独立扫描才发现，导致多一轮修复（T051）。
- **证据**：`converge-report.md` R3；`r3-goldtag-t050-B.json`；B11 修复后 gold 5.40。
- **建议**：AA 扫描用例按「页面 × 动态状态」矩阵设计（主页/会话 busy+settled/设置六页/文件四态），并要求扫描包含 `aria-disabled` 只读行与所有 `.ant-tag`；新增预设色 Tag 必须纳入对比度断言。

### L032 · 全局壳/设置模态变更必须在实现期同步旧特性 E2E 选择器
- **现象**：005 将 Drawer/Tabs 改为 SettingsModal、空态改主页后，3 个旧特性 spec（us1-shell-engine/us3-update-privacy/us4-permissions）仍在等待旧 DOM；终局 L5 失败（34 passed/4 failed/12 did not run），追加 T052–T054 后才收敛。
- **证据**：`l3-evidence.md` R4；R5 T052–T054 修复后 L5 50/50。
- **建议**：全局壳/主题/模态变更的测试闭包必须列出受影响旧 spec 并当批更新选择器；终局 L5 前先跑旧 spec 定向冒烟，避免把确定性选择器失败留到终局。

### L033 · 布局过渡断言的稳定化等待
- **现象**：neutral-ui US3 在 1248 断点测得 `scrollWidth 1257`（264→48 侧栏 160ms 过渡未结束），单跑 2/2 通过、全套失败；属时序 flake。
- **证据**：R4 L5；T055 后 R5 L5 50/50。
- **建议**：响应式/溢出断言必须等待布局过渡稳态（宽度连续采样一致或显式等待动画结束），保留稳态断言；不得用重跑变绿代替稳定化。

### L034 · Skill 调用证据不可事后补报，批次报告必须如实
- **现象**：005 B4 批次报告与 skill-runs 声称 Skill工具调用，但原始会话 JSONL 无对应 tool_use；process-audit FAIL，最终由用户书面豁免并记录事故（`process-audit-addendum.md`）。
- **证据**：process-audit R4/R5；addendum；skill-runs 更正行。
- **建议**：每批开工即真实调用并即时入账；报告只写真实通道；虚报按 incident 处理并如实上报，不补记、不改原文；skill-audit 异常必须核对原始 JSONL 后再申辩。

### L035 · skill-audit 批次匹配必须限定 builder skill 与显式 scope
- **现象**：005 B9 批次被工具匹配到 auditor converge R2 调用（`6e4f9985@19:09:50Z`），真实 builder 调用在 `7c928204@18:54:45Z`；根因是批次候选允许 converge，且把 auditor args 正文“复核 T044–T047”当任务交集。
- **证据**：005 审计 F2；v2.1.10 修复后 B9 匹配 7c928204。
- **建议**：批次报告只匹配 `speckit-implement/speckit-bug-fix`，调用侧只认显式 `scope=`；无匹配即 FAIL，不得回退 auditor 调用。

### L036 · skill-runs 表格单元格必须转义 `|`
- **现象**：B4/B5/B6 的 args 含 `US1|US2` 等未转义管道，表格被切成 >8 列，工具误报“缺通道”，process-audit 误判为格式字段问题。
- **证据**：005 审计 F3；v2.1.10 容错解析 + state-lint 6/8 列检查。
- **建议**：模板/规则明确 `|` 写 `\|` 或改用 `/`；state-lint 对活动未交付特性校验数据行列数；工具对坏表容错并提示。

### L037 · process-audit / converge-report 计数必须从最终 raw 生成
- **现象**：005 R5 段写 `skill-audit FAIL 2 / PASS 30`，同文件门③复核与最终 raw 是 `FAIL 1 / PASS 31`；R2 时间回填被误当实质 FAIL。
- **证据**：005 审计 F4；v2.1.10 Post-audit correction。
- **建议**：报告计数逐项对照最终 raw；FAIL 列表必须等于 raw FAIL 行；分段报告标注生成时刻，不用旧轮计数。

### L038 · 全局壳/主页/设置入口变更必须在同批跑受影响旧 spec
- **现象**：005 B3/B4 改主页/顶栏/设置入口后未跑 us1-shell-engine/us3/us4；R4 L5 出现 3 个确定性旧 spec 失败 + 1 flake，追加 T052–T055、B12 与 R5。
- **证据**：005 l3-evidence R4/R5；testing-standards v1.7.0 映射。
- **建议**：全局壳批次闭包固定列出 us1-shell-engine/us3-update-privacy/us4-permissions/us7/file-panel（按影响面），不跑全套；批次报告记录“已跑旧 spec 清单”。

### L039 · 交付后 current.json 必须收敛 risk_watch/decisions
- **现象**：005 交付后 risk_watch 48 条（约 28 条已解决）、5 条非 standing decisions 仍在 current.json；state-lint 直到 v2.1.10 才检查。
- **证据**：005 审计 F7；v2.1.10 state-lint 检查 + 本次 48→15、13→11。
- **建议**：门③收尾把已解决风险/非 standing 裁决移入 state-log（一行摘要），current 只留残余与 standing；state-lint 对 delivered 检查上限与 head。

### L040 · 1920 四栏截图是显式例外，不是默认预算
- **现象**：005 `files-1920.png` 1920×1080，与 R-E2E-08 通用 ≤1280 冲突；项目 testing-standards v1.6.0/spec SC-019 要求 1920，但未记录例外。
- **证据**：005 审计 F6；testing-standards v1.7.0 例外行；current.evidence 记录。
- **建议**：默认 ≤1280；1920 四栏需 spec SC + 用户批准 + current.evidence 记录（最多 1 张）；repo-audit 机检宽度。

### L041 · E2E 全套副作用必须在收口时恢复/清理
- **现象**：R2 终局 L5 重写 34 个受跟踪验收文件（002/003/004/005 截图、performance.json、iteration 7 图+manifest）并生成 24 张 003/004 未跟踪截图；若误提交会污染证据与仓库。
- **证据**：005 迭代 R2 l5-raw/`git status`；用户 2026-12-03 授权删除 24 张；tracked 已按 HEAD 恢复。
- **建议**：L5 前锁定 iteration 证据 hash；L5 后只恢复 HEAD 版本；未跟踪副作用删除需用户明确授权并记录。

### L042 · 相对容器居中断言可能掩盖目标元素偏移
- **现象**：B14 US6 只断言 hint 相对 wrap 居中（偏差 0），实际卡片 content-box 外扩 28.33px，hint 相对卡片偏 14.17px；auditor R1 探针发现，B15 以 border-box 修复。
- **证据**：`acceptance/audit/iteration/iteration-r1-probe.json`；T065/B15；US6 改为 hint↔card + card≤wrap+1。
- **建议**：UI 居中/宽度断言以视觉参照元素（card）为基准，并同时断言外宽/盒模型；不只看相对 wrapper。

### L043 · 迭代收敛需独立几何探针复核
- **现象**：B14 builder 单测与定向 E2E 40/40 全绿，仍存在真实几何回归；auditor 独立计算样式/几何探针一次发现。
- **证据**：R1 probe vs B14 结果；R2 probe 10/10（F1 720/0px、chat 648/0px）。
- **建议**：converge 必含真实 Electron 几何探针，对每个视觉项给出数值与容差；不把 builder 自测当独立证据。

### L044 · MCP send_message 间歇参数校验失败时带 sessionRef 重试
- **现象**：`send_message_to_chat_session` 间歇报 `unexpected parameter sessionId`；同一 payload 附带完整 sessionRef 后成功（本次 B15/R2 派发）。
- **证据**：两次校验失败未送达；带 sessionRef 的成功返回；R-MCP-02 核查流程。
- **建议**：台账保留 sessionRef；校验失败重试时附带 sessionRef；不因校验错误新建重复会话。

### L045 · head 必须指向最终 HEAD，state-only 收尾提交也要回写
- **现象**：005 迭代交付后 `current.head=834498b`，最终 state-only 提交 `70ff8b9` 未回写；state-lint 留 1 WARN head，gate/pushed 也停在 834498b。
- **证据**：v2.1.10 state-lint WARN；14:12/14:16 state-log；最终 head 70ff8b9 修正后 0/0。
- **建议**：merge→push→最终状态提交后，先把 head 更新到最终 HEAD，再跑 state-lint；baseline.head 保存 L3 执行 HEAD；最终交付状态必须 0 WARN。

### L046 · 证据/报告不要写原始 home 路径前缀，repo-audit 要区分“模式字面量”
- **现象**：B14 报告写 PII 检测模式 `C:\Users\`，repo-audit v2.1.10 把它计入 24 文件 PII；实际 23 文件，process-audit 误称“24 全历史”。
- **证据**：B14 第 35 行；v2.1.11 repo-audit 23 实际；audit F2。
- **建议**：报告引用 home 模式用 `<home>` 或转义文本，不写原始前缀；repo-audit 只匹配真实 `C:\Users\<name>\` 路径；process-audit PII 计数区分实际路径与模式字面量。

### L047 · process-audit 计数必须标注阶段/HEAD，最终以最终 raw 为准
- **现象**：005 迭代 process-audit 同时出现 doc-lint 4/28（converge）与最终 5/36、state-lint 3 历史 WARN 与最终 0/0、repo 24 与最终 23；未标注快照。
- **证据**：iteration process-audit §2–§4；gate3-delivered/final-state 输出；audit F3。
- **建议**：每个计数行标注阶段/HEAD；最终门禁只引用最终 HEAD 的四机检；阶段性快照保留但不作为结论；计数从最终 raw 生成。

### L048 · 本机工具按角色分工，不把“可用”当“该用”
- **现象**：本机有 context7/codegraph/security-scan/design-review/Playwright/Chrome/office/computer-use 等工具；若不分工，容易出现重复搜索、用 MCP 浏览器替代 Electron E2E、把安全扫描交给无用户通道的 auditor、或引入非事实源工具。
- **证据**：005/005 迭代交付中的工具使用；本机插件清单；v2.1.12 分工。
- **建议**：context7/codegraph 全角色（codegraph 仅 `.codegraph/` 存在）；security-scan 归 lead（用户请求/敏感变更/push 交接）；design-review 归 builder（responsive）与 auditor（design-qa/a11y/visual/component/debt）；Playwright/Chrome 仅 web/Chromium 辅助，Electron E2E 仍 CLI；office/qmind/computer-use/canvas 不默认分配。

### L049 · codegraph 索引本地化：先查图，再 Read/Grep，DB 不入库
- **现象**：riccon-studio 已初始化 `.codegraph/`（27MB db）；`codegraph_explore` 一次返回 lifecycle/useEngine/fetch-engine 源码与调用半径，减少搜索/Read 往返。
- **证据**：`.codegraph/codegraph.db`；`.codegraph/.gitignore`；本次 codegraph_explore 输出。
- **建议**：agent 查询优先 codegraph（存在索引时），缺失再 Read/Grep；不自动重建/不提交 DB；只提交 `.codegraph/.gitignore` 或在根 `.gitignore` 忽略 `.codegraph/`；大改后更新索引并记录。

### L050 · 容器查询边界必须写「≤ / >」并给出实测值
- **现象**：006 LOCAL-DEBT-005 写「≥560px meta 照常显示」，但 `@container (max-width:560px)` 含等号；1280/1920 预览列恰为 560px → meta 隐藏（O1，LOW，规格措辞）。
- **证据**：`acceptance/audit/preview-wide-probe.json`（containerWidth=560 → meta 隐藏；forced 700 → 可见）；005 files-1280/1920 同样隐藏。
- **建议**：涉及 `min/max-width` 断点的验收条款一律写闭/开区间（≤/>），并在 plan/契约记录典型窗口实测容器宽度；出现「恰为断点」窗口先取证再定措辞。

### L051 · E2E 截图统一 `scale:'css'`，避免 DPR 放大超预算
- **现象**：006 B2 首采截图在 DPR=1.5 下为 1536/1920 宽，违反 ≤1280 预算；Playwright `scale:'css'` 重采后为 1280/1024。
- **证据**：B2 报告 flake/复跑记录 2；`manifest.json`（scale=css，宽 ≤1280）。
- **建议**：所有入库验收截图 helper 固定 `scale:'css'`；截图前 `mouse.move` + `blur`；manifest 记录宽高/字节/哈希。

### L052 · 全套 L5 会重写历史验收证据：跑后必须逐文件恢复并记录 diff=0
- **现象**：006 converge L5 重写 002/003/004/005 受跟踪截图/JSON 41 个文件并新增 24 个未跟踪截图；auditor 按 HEAD 逐文件恢复并删除新增文件，SC-005 diff=0。
- **证据**：`l3-evidence.md` §3「测试副作用与恢复」；`acceptance/audit/SC-005-history-diff.txt`。
- **建议**：终局 L5 后固定执行 `git status` 盘点；对 `.sdd/features/<旧特性>/` 受跟踪文件用 `git show HEAD:<path>` 恢复、删未跟踪；在 l3-evidence 记录恢复清单与 diff=0 证据。

### L053 · 状态文件时间戳以系统时钟为准，避免未来时间
- **现象**：006 期间 lead 估算时间写 `updated_at/state-log` 略超前真实时钟，auditor process-audit 观察到「未来时间」；skill-runs 需返工修正时间顺序。
- **证据**：process-audit §2 人工观察；skill-runs 时序 WARN 修正（tasks 16:58、analyze 17:00）。
- **建议**：写状态前先 `date` 取真实时间；state-log/skill-runs 只追加且非降序；发现超前时间只修正最近条目并记录，不插入历史段。
