# Research — 005-neutral-minimal-ui

> Phase 0 结论。输入：spec（含 Clarifications）、`.sdd` FR-036~041/SC-019~022/NFR-013/014、design-decisions Q1–Q12、architecture 方案 A、ADR-010。所有结论均已落地到 plan/data-model/contracts。

## R1 · 四栏布局与断点算法

- **Decision**: 新建纯函数 `computeWorkbenchLayout(width, state)`（`renderer/app-shell/layout.ts`）返回 `{ sidebarMode: 'full'|'rail'|'hidden', contextOpen, previewWidth: number|null, fileTreeMode: 'column'|'overlay'|'hidden', canPreview }`；AppShell 以 `resize` 事件（rAF 节流）驱动，纯函数覆盖全部边界单测。
- **Rationale**: 现有 `computeResponsiveLayout` 仅 sidebar/context 两布尔；四栏需要预览宽、文件树模式与 <1000 拦截。纯函数可在 Vitest 中覆盖 1784/1560/1464/1248/1000/1024 边界，避免 E2E 才暴露。
- **Alternatives**: CSS 媒体查询单独实现（难以与手动开合、覆盖树、预览拦截组合，测试不可直接断言）；ResizeObserver（可用但无必要）。
- **边界口径**: `width >= 1784` 四栏；`1560 <= width < 1784` 文件树收起；`1464 <= width < 1560` 同上；`1248 <= width < 1464` 侧栏 rail；`1000 <= width < 1248` 侧栏 hidden、预览 `clamp(360, width-640, 560)`；`width < 1000` 禁止预览。非预览态沿用 002：≥1280 context full、1024–1279 rail、<1024 sidebar hidden + rail。主页 context 默认 rail。

## R2 · scratch 工作空间（ADR-010）落地

- **Decision**: `main/workspace/service.ts` 增加 `scratch-workspaces.json`（`{schemaVersion:1, entries:[{path,scratchId,createdAt,lastOpenedAt}]}`，上限 `MAX_SCRATCH_WORKSPACES=20`）；新增 `createScratchWorkspace()`：`randomUUID()` → `mkdir(<userData>/scratch/<YYYY-MM-DD>/<scratchId>, {recursive:true})` → 索引 unshift/裁剪 → `activeWorkspacePath=path`；`getState()` 返回 `scratchWorkspaces`；`removeWorkspace`/`setActiveWorkspace`/`setActiveSession` 同时识别 real/scratch。
- **Rationale**: 与真实 `workspaces.json` 分离避免临时会话挤掉 10 个真实配额；UUID 目录保证一会话一目录；`mkdir recursive` 只在 app 数据目录内，安全边界清晰。
- **Alternatives**: 混入 workspaces.json（配额冲突，淘汰真实目录）；每会话复用同一 scratch 目录（违反 Q10-C 隔离与标题映射，且无法多会话并行）。
- **安全**: 索引路径必须 resolve 后位于 `<userData>/scratch` 下；非 UUID/越界条目丢弃；remove 不删除目录内容；错误规范化为 `WORKSPACE_INVALID`/`WORKSPACE_NOT_FOUND`/`WORKSPACE_SCRATCH_FAILED`。

## R3 · 启动回主页与 scratch 会话聚合

- **Decision**: `restoreWorkspace` 改为只恢复 `WorkspaceStateView` 与会话列表，返回 `activeSessionID=null`；引擎 ready 后的 `loadWorkspaceSelection` 不再自动选会话。App 增加 scratch 模式：当 `activeWorkspacePath` 为 scratch 或 null 时，并行 `chat.listSessions({directory})` 聚合全部 scratch 会话（≤20 并行），按 `updatedAt` desc、路径稳定排序，每个目录取最新一条；真实目录保持 002 单目录列表。
- **Rationale**: Q11-B 要求启动回主页；scratch 每目录一会话，聚合只需 N 次既有 IPC，无需新增 chat 契约；≤20 并行可控。
- **Alternatives**: main 聚合（新 chat IPC/契约，超出最小范围）；启动预创建空会话（Q11-B 明确拒绝）。
- **测试影响**: `us1-workspace-sessions` 重启断言改为「回主页 + 列表仍在 + 可手动打开」；`session-actions` 单测同步更新并在批次报告声明非削弱。

## R4 · 主题双源迁移策略

- **Decision**: `tokens.css` 保留既有变量名（`--ric-canvas/sidebar/surface/...`）并改值为方案 A；新增 `--ric-bg-subtle`、`--ric-hover`、`--ric-active`、`--ric-primary`、`--ric-border-soft`、`--ric-border-strong`、`--ric-glyph-bg/fg`、`--ric-scroll-thumb`；`--ric-action-strong` 映射 `#131316`；`--ric-topbar` 改为 `#FFFFFF`（顶栏白底 + 发丝线）。`theme.ts` 的 `RICCON_TOKENS` 同步新值并补 primary；AntD token `colorPrimary` 仍为 accent（焦点/运行），主按钮使用 `--ric-primary`/自定义 class。
- **Rationale**: 现有 `styles.css` 大量引用旧变量名；保留名字改值可把改动集中在 tokens 与少量组件 CSS，避免全量重写导致回归。
- **Alternatives**: 全量重命名变量（churn 大、回归面广）；仅改 AntD token（CSS 变量与 AntD 观感分叉）。

## R5 · 设置模态与 Provider 行

- **Decision**: `SettingsDrawer` 改为 `SettingsModal`：AntD `Modal`（`width=1024`、`footer=null`、`centered`）+ CSS `height:640px; max-width:calc(100vw-96px); max-height:calc(100vh-96px)`；左侧 `nav` 六项按钮（引擎/更新/模型/隐私/权限规则/关于），右侧内容滚动；`SettingsTab` 共享类型与 `app:navigateSettings` 事件不变。Provider 行改为「连接方式」一行（方法标签，仅一次）+「凭证」一行（脱敏 + 激活/删除）+ 头部操作（添加 Key/外部/重新认证），移除分散的重复按钮区。
- **Rationale**: 保持六项功能/IPC 不变；Modal 标准焦点陷阱与 Esc 行为；CSS 高度约束满足 1024×768/960×640 内部滚动。
- **Alternatives**: 自定义全屏模态（焦点管理成本高）；保留 Drawer 仅换皮（违背 FR-038）。

## R6 · 文件预览中栏、覆盖树与状态栏

- **Decision**: AppShell 增加 `preview` 独立列（560，`flex:none`），`previewActive` 时 chat 列保持挂载（`display:flex`，不隐藏）；`fileTreeMode!=='column'` 时右栏不占列，顶栏面板按钮打开 `FileTreeOverlay`（绝对定位在预览列右侧 320，覆盖预览，不遮 chat；Esc/外点关闭；focus 返回触发按钮）。预览打开守门：`canPreview=false` 时 `useFiles.openFile` 前置拦截并 `message.warning`。预览头改为路径 + 体积/修改时间 + 刷新/复制/外部打开；状态栏由 `FilePreviewView` 派生：语言（扩展名映射）、UTF-8、EOL（内容首个换行判定 CRLF/LF）、只读。
- **Rationale**: 直接修正 004「预览隐藏对话」；覆盖树满足 <1784 的会话宽度底线；状态栏字段可从现有 FilePreviewView 派生，无需 main 契约变更。
- **Alternatives**: 预览时抽屉/浮层（仍遮会话）；把文件树压到 40 rail（1464 宽度下会话 600，破底线）。

## R7 · 主页 Composer 与会话创建

- **Decision**: 新增 `renderer/home/HomeView.tsx` + `suggestions.ts`（固定四卡）；主页 Composer 复用展示型 `Composer`，发送流程：
  1. 有活动会话 → 不应出现主页；
  2. 活动工作空间为真实目录 → `createSession({directory})` → `sendPrompt`；
  3. 无真实目录 → `workspaces.createScratch()` → `createSession({directory: scratch.path})` → `sendPrompt`；创建失败回显错误并保留草稿。
  主页附件：无活动工作空间时禁用附件（tooltip 提示发送首条后可用）；有真实目录可用。模型 chip 在主页显示默认模型只读；无启用模型时禁用发送并引导「设置 → 模型」。建议卡填标题并 focus。
- **Rationale**: 不新增 chat IPC；复用 `createSession`/`sendPrompt`；避免「预创建空会话」。
- **Alternatives**: 主页单独实现发送（重复逻辑）；启动即建会话（违背 Q11-B）。

## R8 · PII 与截图

- **Decision**: scratch 显示名 = 会话标题（无标题时「临时工作空间 · MM-DD HH:mm」）；侧栏/切换器/上下文「来源」对 scratch 不渲染绝对路径；E2E 验收使用 `D:\riccon-acceptance-tmp` 类非用户目录 + `scale:'css'`；1920×1080 四栏截图用 `setContentSize(1920,1080)` + `scale:'css'`，落盘后校验 IHDR 宽高与 PII 关键词。
- **Rationale**: 遵守 R-SEC-02/L025/L027；1920 四栏需要大窗口，`scale:'css'` 规避 DPR 放大。
- **风险**: Windows 小屏可能限制窗口尺寸；批次先探测，若无法设置 1920 则在报告中披露并以 1600×1000 补充，但门③需用户书面豁免（尽量不免）。

## R9 · 测试闭包与 E2E 预算

- **Decision**: testing-standards v1.6.0 新增映射：`main/workspace/**`（scratch 单测 + IPC 契约 + scratch E2E）、`renderer/app-shell/**`+`theme/**`（布局/token 单测 + us7 + neutral-ui 定向）、`renderer/settings/**`（settings 视觉/组件 + us8 定向）、`renderer/home/**`/`sessions` 主页（home 单测 + neutral-ui）、`renderer/files/**` 预览（file-panel 定向 + neutral-ui）。实现期只跑受影响 spec，全套 E2E 仅 converge 终局一次。
- **Rationale**: 全局壳/主题变更命中横切清单（IPC/共享类型/全局 UI 契约），但按 v2.1.8 只跑受影响旧特性定向 spec，不跑全套。
- **测试变更**: us1 重启断言、us7 顶栏/侧栏选择器与 Tab 顺序、settings 视觉测试（Modal 替代 Drawer）、visual Composer 单停止；均需批次报告声明非削弱。

## R10 · 数据迁移与兼容

- **Decision**: `scratch-workspaces.json` 新增，无需迁移；`WorkspaceStateView` 增加 `scratchWorkspaces` 字段（渲染层 nullable 兼容：缺失按 []）；`ui-state.json` 结构不变；`workspaces.json` 结构不变。`activeWorkspacePath` 允许 scratch 路径；启动时若 scratch 路径已不存在则回退 null（不阻塞）。
- **Rationale**: 最小侵入、旧数据可读；shared 类型编译期强制所有消费方处理新字段。
- **Alternatives**: 迁移 workspaces.json 加 kind（旧数据混合，迁移面大）。

## R11 · 性能与加载

- **Decision**: scratch 聚合仅 scratch 模式执行，`Promise.all` ≤20 次 `listSessions`；骨架 loading；失败单条跳过并汇总提示；布局计算纯函数 O(1)；主题切换无运行时开销（CSS 变量）。
- **Rationale**: 20 次本地 IPC 在数百毫秒内；不引入虚拟化/缓存复杂度。
- **Alternatives**: 主进程聚合/缓存（新增契约，YAGNI）。

## R12 · 菜单与设置入口

- **Decision**: 应用菜单「设置」（含快捷键项如既有）继续发送 `app:navigateSettings`；侧栏底部齿轮调用同一 `setSettingsOpen`。移除顶栏设置按钮；不新增快捷键。
- **Rationale**: 单一入口 + 菜单兜底；不改变 001 菜单契约。
- **Alternatives**: 命令面板入口（未实现，超范围）。

## R13 · 视觉验收与偏差清单

- **Decision**: UX 评审以 A-home/A-chat/A-files/A-settings 截图为基准；允许 AntD 组件差异（如 Select/Tag 内部样式）逐项记录「偏差 + 理由」，MEDIUM ≤5；WCAG AA 用现有对比度探针扩展中性 tokens；无 Qoder 素材/外部字体。
- **Rationale**: 用户要求逐项偏差交书面确认；截图与探针是唯一证据。
- **Alternatives**: 像素级复刻（AntD 限制不可控，成本高）。

## R14 · UX backlog 迭代（2026-12-03）

- **Decision**: M1/L1/L2/L3/L5 均以 renderer 层最小变更实现，不引入新依赖/状态。
- **Rationale**: 原型真源（`plan-a/shared/base.css`、`shared/app.js`）已给出计算样式与 DOM 顺序；现有 DOM/testid 可复用。
- **Alternatives**: 重写组件/新增配置项 → 拒绝（超出 YAGNI 与本次范围）。

### R14.1 建议卡布局（M1）

- **Decision**: `.ric-home__suggestion` 改 CSS grid 两列（icon 列 + 文本列），icon 30×30 且跨两行；padding 14×15、gap 11；不拆 DOM。
- **Rationale**: 现有 icon/title/description 三个子元素可用 grid-area 定位；保留 button 语义与点击行为，改动仅在 CSS。
- **Alternatives**: 包一层文本 div（DOM 变更、测试/可访问性扰动）→ 不采用。

### R14.2 顶栏胶囊位置（L1）

- **Decision**: pill 移入 `ric-topbar__left` 面包屑之后；`ric-topbar__actions` 只保留面板开关/展开按钮。
- **Rationale**: 原型 `app.js:75` 顺序；DOM 顺序即视觉顺序，CSS 最小。
- **Alternatives**: 绝对定位/`order` 调换 → 可访问性阅读顺序与视觉不一致。

### R14.3 Composer 提示与 chip（L2）

- **Decision**: 提示移到 `.ric-composer-wrap` 内、卡片之后并居中；主页 chip 固定文案「Riccon Agent · 默认」只读；无模型时文案不变。
- **Rationale**: 原型 `.composer__hint`（margin 7px auto 0）；FR-039(e)(f) 只约束只读与禁用引导。
- **Alternatives**: 仅在主页加 prop → 与原型/聊天态分叉，增加测试面。

### R14.4 设置导航与版本（L3）

- **Decision**: `NAV_ITEMS` 增 icon 字段（AntD 线性图标：engine=ControlOutlined、update=SyncOutlined、models=ThunderboltOutlined、privacy=SafetyCertificateOutlined、permissions=KeyOutlined、about=InfoCircleOutlined；装饰性 `aria-hidden`）；nav 底部渲染 `Riccon Studio v<appVersion>`（`app:getInfo`，失败隐藏）；模型页标题「模型」，ModelList 标题「可用模型」。
- **Rationale**: 原型 `app.js:419–452`；AboutSection 已有版本来源；避免同页重复标题。
- **Alternatives**: 新增设置 IPC/版本注入 → 违反“无新 IPC”。

### R14.5 文件面板标题（L5）

- **Decision**: 覆盖层与常驻列标题/aria-label 统一「工作区文件」；`zhCN.layout.fileTree` 值改为「工作区文件」并由 AppShell 引用；开关动作保留「切换文件树」；FileTree 内部 aria-label「工作区文件树」不变。
- **Rationale**: 原型 `app.js:310`；FR-037(h)；减少硬编码重复。
- **Alternatives**: 保留「文件树」→ 与原型/事实源冲突。

### R14.6 测试闭包与 E2E（迭代）

- **Decision**: 批次 L1 全量 + L2 定向；E2E 定向集合按影响面选 `neutral-ui`/`us7`/`us8`/`file-panel`/`us1-shell-engine`/`us3`/`us4`；converge 全套一次。
- **Rationale**: testing-standards §2 全局壳/设置入口变更规则；R-TST-01 E2E 预算。
- **Alternatives**: 提前全套 → 违反预算。
