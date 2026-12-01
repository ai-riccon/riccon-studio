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
