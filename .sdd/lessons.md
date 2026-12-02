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
