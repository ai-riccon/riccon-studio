# riccon-studio 架构事实源

> 本项目唯一架构事实源（R-DOC-01）。`specs/NNN/` 派生快照必须引用本文档章节，不得矛盾。架构决策以独立 ADR 写入 `.sdd/adr/`，本文档只链接不内嵌。

## 系统上下文

```
┌─────────────────────────── 企业内网 / 开发者本机 ───────────────────────────┐
│                                                                          │
│  ┌─────────────────────┐        SDK/HTTP        ┌────────────────────┐   │
│  │ 桌面客户端 (Electron) │ ◄──────────────────► │ opencode server     │   │
│  │  main / preload /     │   @opencode/client   │  · 本地实例（内置）  │   │
│  │  renderer (React)     │   SSE 事件流          │  · 外部实例（配置）  │   │
│  └─────────┬───────────┘                       │  · 云端实例（P2）    │   │
│            │                                   └────────────────────┘   │
│            │ HTTPS（P2：登录/模型网关/云工作空间/知识库）                      │
│  ┌─────────▼──────────────────────────────┐    ┌────────────────────┐   │
│  │ 企业服务端 (Java 21 + Spring Boot)      │───►│ 模型 Provider 上游   │   │
│  │  身份/RBAC/模型网关/限流/审计/云实例     │    │ (OpenAI 兼容等)     │   │
│  │  RAGFlow 适配层 + MCP 检索（P3）        │───►│ RAGFlow (P3)       │   │
│  └─────────▲───────────────▲──────────────┘    └────────────────────┘   │
│            │               │                                             │
│  ┌─────────┴───────┐  ┌────┴─────────────┐                               │
│  │ 管理后台 (Web)   │  │ 云 opencode 实例  │                               │
│  │ React+AntD (P2) │  │ (容器/进程, P2)   │                               │
│  └─────────────────┘  └──────────────────┘                               │
└──────────────────────────────────────────────────────────────────────────┘
```

- **部署形态**：单企业私有化（ADR-005），Docker Compose 交付企业服务端与依赖（MySQL/Redis）；桌面客户端独立安装（安装包内置 opencode 二进制）。
- **边界声明**：P1 无服务端参与（纯本地，游客模式）；P2 起引入企业服务端与管理后台；P3 引入 RAGFlow。opencode 为上游引擎（不 fork，ADR-003）。
- **外部依赖**：opencode server（本地/外部/云端）、模型 provider 上游（经企业网关或游客自备 Key）、RAGFlow（P3）、客户端更新源、opencode 版本发布源。

## 模块划分

### P1 · apps/desktop（Electron）

| 模块 | 职责（一句话） | 对外接口 | 依赖模块 | 边界约束 |
|---|---|---|---|---|
| main/engine | opencode 引擎管理：二进制定位/版本谓词/探活/拉起/重启、外部 server 连接 | EngineService（IPC 暴露状态与操作） | shared | 主进程唯一可 spawn 进程的模块 |
| main/chat | opencode 传输网关：会话/消息/权限命令 + SSE 事件订阅/重连/批处理/未知事件日志 | ChatGateway / EventBridge（IPC 暴露） | shared, main/engine | 唯一持有 renderer 引擎连接的模块；renderer 不直连引擎 |
| main/files（004） | 只读文件网关：本地 fs（stat/部分读取/realpath）与引擎 fs API（外部模式）统一为 `files:*` IPC | FileService（IPC 暴露） | shared, main/workspace, main/chat（连接） | 只读；仅活动工作空间相对路径；不写盘、不订阅文件变化 |
| main/models（003） | provider/credential/integration-OAuth/模型与 Agent 目录聚合与脱敏；默认模型注入 | ModelsGateway（IPC 暴露 models:*） | shared, main/chat | 凭证与 OAuth attempt 仅主进程；credential.list 明文永不出 main |
| main/workspace | 工作空间持久化（最近列表/活动空间/各空间选中会话）与目录校验 | WorkspaceService（IPC 暴露） | shared | 只读写 userData 配置文件 |
| main/settings | 应用设置（更新源/隐私/外部 server/引擎基线选择）持久化 | SettingsRepo | shared | 同上 |
| main/updater | 客户端更新检查/下载/安装；openode 二进制升级下载 | UpdateService | engine, settings | 唯一网络下载入口 |
| main/ipc | IPC 通道注册与白名单路由、错误规范化 | typed handlers | 以上全部 | 所有 renderer→main 通信必须经此注册 |
| preload | contextBridge 暴露类型化 API | window.riccon | ipc | 禁止直接暴露 ipcRenderer/Node API |
| renderer/app-shell | 窗口布局、工作空间切换器、右栏「上下文/工作区文件」视图切换、文件预览主视图状态 | — | shared-ui, renderer/files | 不展示未实现入口 |
| renderer/sessions | 会话列表/生命周期/消息流式/事件状态机/中断/composer | opencodeClient（经 IPC/HTTP） | renderer/events | SSE 订阅与快照刷新收敛于单一 store |
| renderer/events | SSE 事件族解析、规范化、分发（text/reasoning/tool/step/usage/permission/pty…） | event bus | shared | 事件类型新增必须同步 shared 映射表与测试 |
| renderer/permissions | 权限审批卡片与已保存规则管理 | — | events | — |
| renderer/models | provider/credential/模型列表/默认模型/会话级切换 | — | events | 凭证展示仅掩码 |
| renderer/files（004） | 工作区文件面板：右栏文件树（懒加载/文件名搜索）与中央画布预览（文本/图片/截断） | — | shared, app-shell | 只读，不提供编辑 |
| renderer/insight | 用量（cost/tokens）展示 | — | events | — |
| renderer/m2/* | 终端(pty)/git/命令面板/MCP/skill/inbox/revert/fork | — | events | M2 里程碑 |
| packages/shared | opencode 事件类型映射与规范化、IPC 契约类型、企业 API 契约类型（P2）、常量 | TS 类型/纯函数 | — | 零运行时依赖（除类型） |

### P2 · apps/server（Java 21 + Spring Boot 模块化单体）

| 模块 | 职责 | 对外接口 | 依赖模块 | 边界约束 |
|---|---|---|---|---|
| identity | 登录/登出、JWT 双令牌、刷新轮换、吊销、用户管理、OIDC 抽象 | REST /api/auth/**、/api/users/** | rbac, audit | 密码/令牌哈希存储；不可被其他模块直读表 |
| rbac | 权限点注册、角色管理、角色-权限分配、权限查询 | REST /api/roles/**、/api/permissions | identity, audit | 权限点由各模块启动时注册（集中清单） |
| modelgateway | OpenAI 兼容代理（流式+usage）、网关凭证签发/吊销、按用户×模型限流、用量记录 | REST /v1/**（OpenAI 兼容）、/api/gateway/** | identity, audit | 网关不直读 identity 表，经接口取用户上下文 |
| admin | 管理 API 编排（模型/限流策略/报表/审计查询） | REST /api/admin/** | identity, rbac, modelgateway, audit, workspace | 全部操作记审计 |
| workspace | 云 opencode 实例生命周期、短期凭证签发/轮换、实例状态 | REST /api/workspaces/cloud/** | identity, audit | 凭证哈希存储；实例进程与凭证生命周期绑定 |
| audit | append-only 审计日志写入与查询 | AuditService（内部）+ REST 查询（经 admin） | — | 只插入不更新删除；保留期任务归档 |
| knowledge（P3） | RAGFlow HTTP API 适配（库/文档/解析）、MCP 检索 server | REST /api/knowledge/** + MCP | identity, audit | 不重复实现 RAG；RAGFlow 是唯一知识库引擎 |
| shared | 公共基座（异常/错误码/分页/安全配置） | — | — | ArchUnit 强制模块边界 |

### P2 · apps/admin（React 19 + Vite + AntD 5）

| 模块 | 职责 | 边界约束 |
|---|---|---|
| auth | 登录、令牌刷新、权限码加载 | 按权限码渲染菜单/按钮 |
| users/roles | 用户与角色权限管理 | — |
| models | provider 密钥、模型发布/停用、默认模型 | 密钥仅提交不回显 |
| policies | 限流策略与告警阈值配置 | — |
| usage/audit | 用量报表、审计查询 | 只读 + 导出 |
| knowledge（P3） | 知识库与文档管理 | — |

## 数据模型

### P2 · 企业服务端（MySQL 8.4，Flyway 迁移）

| 实体 | 关键字段 | 归属模块 | 持久化方式 | 迁移策略 |
|---|---|---|---|---|
| User | id, username, password_hash, display_name, status, created_at | identity | 表 user | Flyway |
| RefreshSession | id, user_id, token_hash, expires_at, revoked_at, user_agent, created_at | identity | 表 refresh_session | Flyway |
| Role | id, code, name, builtin | rbac | 表 role | Flyway（内置角色种子） |
| Permission | id, code, type(menu/action), name, module | rbac | 表 permission | Flyway（权限点种子随模块版本） |
| RolePermission | role_id, permission_id | rbac | 表 role_permission | Flyway |
| UserRole | user_id, role_id | rbac | 表 user_role | Flyway |
| ProviderCredential | id, provider, credential_type(key/oauth/external), encrypted_blob, status, created_at | modelgateway | 表 provider_credential | Flyway；AES-GCM 加密（主密钥环境注入） |
| ModelEntry | id, provider_id, model_code, display_name, enabled, is_default, capabilities_json | modelgateway | 表 model_entry | Flyway |
| RatePolicy | id, scope(user/model), user_id?, model_code?, rpm, tpm, daily_quota, warn_threshold, enabled | modelgateway | 表 rate_policy | Flyway |
| GatewayCredential | id, user_id, token_hash, expires_at, revoked_at, created_at | modelgateway | 表 gateway_credential | Flyway |
| UsageRecord | id, user_id, model_code, tokens_in, tokens_out, cost, status, requested_at | modelgateway | 表 usage_record（按月分区策略 P2 细化） | Flyway |
| AuditLog | id, actor_id, action, target_type, target_id, detail_json, created_at | audit | 表 audit_log（只插入） | Flyway；保留期任务 |
| CloudWorkspace | id, user_id, name, instance_ref, status, credential_hash, expires_at, created_at | workspace | 表 cloud_workspace | Flyway |

### P1 · 桌面客户端本地持久化（userData 目录）

| 数据 | 关键字段 | 归属 | 持久化方式 |
|---|---|---|---|
| Settings | updateChannel/updateSource, telemetryOptIn(false), externalServer{url,credential}, engineBaseline, models.defaultModel{providerID,id}（003，默认 null） | main/settings | JSON（userData/settings.json，原子写） |
| Workspaces | list[{path, name, lastOpenedAt}]（≤10 去重） | main/workspace | JSON（userData/workspaces.json，原子写） |
| UIState | activeWorkspacePath, activeSessionByWorkspace（002 新增） | main/workspace | JSON（userData/ui-state.json，原子写） |
| FilePanelView | mode(context/files)、expandedPaths、FilePreviewState.target（004，仅内存） | renderer/files | 内存（不持久化；会话内） |
| 凭据 | 模型 Key 由 opencode credential API 存储（引擎托管）；客户端不落地明文 | main/engine | opencode server 存储 |

会话/消息数据由 opencode server 自管（客户端不建本地库）。

## 技术选型

| 维度 | 选择 | 版本基线 | 理由 | ADR |
|---|---|---|---|---|
| 桌面壳 | Electron + electron-builder | Electron 最新 LTS（P1 锁定具体版本） | 复用 Node 服务层与本地进程管理；跨平台打包成熟 | ADR-001 |
| 客户端 UI | React 19 + TypeScript 5 + Vite + Ant Design 5（zh_CN） | 随 opencode SDK 兼容 | 团队既有 React/AntD 资产；组件覆盖表单/树/表格 | ADR-002 |
| 状态管理 | Zustand + 事件驱动 store | — | 轻量、适合 SSE 高频增量 | — |
| Agent SDK | @opencode/client | 2.4.x（与内置 opencode server 同协议） | 强绑定 opencode，SDK 官方维护 | ADR-003 |
| opencode 引擎 | 官方开源二进制（按平台内置分发） | 兼容谓词内基线 + 应用内升级 | 开箱即用 + 可升级 | ADR-003 |
| 测试 | Vitest + Testing Library + Playwright（Electron） | — | 单测快、E2E 可驱动 Electron | — |
| 企业服务端 | Java 21 + Spring Boot 4.1 模块化单体 | 同 riccon-projects 基线 | 团队与部署资产复用；ArchUnit 边界 | ADR-004 |
| 数据存储 | MySQL 8.4 + Flyway；Redis（限流计数） | — | 私有化标准栈 | ADR-004 |
| 认证 | Spring Security + JWT（access/refresh） | — | 满足过期/刷新/吊销 | ADR-006 |
| 模型网关 | WebFlux/WebClient 流式代理，OpenAI 兼容 | — | opencode 以 openai-compatible provider 接入 | ADR-006 |
| 管理后台 | React 19 + Vite + AntD 5 | — | 与客户端同栈，独立 Web 部署 | ADR-002 |
| 契约 | OpenAPI 3（springdoc）+ openapi-typescript 生成 TS 类型 | — | 前后端契约一致，shared 复用 | ADR-004 |
| 部署 | Docker Compose（server/mysql/redis/admin 静态资源） | — | 单企业私有化 | ADR-005 |
| 知识库（P3） | RAGFlow（HTTP API 适配）+ MCP 检索 | 开源版 | 不重复造轮子 | ADR-007 |

## UI/UX 设计基线（Qoder Desktop 参照）

> 来源：Qoder Desktop 0.5.21 实窗截图（本地参考，不入库）+ 官方文档（overview/task-management/conversation-input/settings）。只借鉴布局、信息密度、交互模式与色系，**不使用 Qoder logo、图标或素材**；品牌与 accent 使用 riccon 自有。

### 布局

- **三栏工作台**：左侧栏（工作空间/会话）｜中间对话画布｜右侧可折叠上下文面板。
- 尺寸：侧栏 288px（min 240，可收起）；上下文面板 340px（min 300，可折叠）；对话区 min 640px；窗口 min 960×640。
- 断点：≥1280px 三栏常显；1024–1279px 上下文面板默认折叠；<1024px 侧栏可收起为窄轨/抽屉。用户手动折叠在当前会话内记忆，不跨重启持久化（YAGNI）。
- 顶栏：应用菜单/窗口控制（40px）；对话头部：面包屑路径 + 右侧状态 pill（绿点 + 文案）+ 操作图标组；右侧面板头部使用灰色 pill 标题 + 计数。
- 右栏视图（004）：上下文面板与「工作区文件」二选一；文件面板宽度 360–400px（沿用右栏折叠规则）；文件预览在中央画布打开（面包屑 + 行号），返回恢复对话；入口为对话头部图标/应用菜单 + `CmdOrCtrl+Shift+E`。

### 视觉 tokens（浅色暖纸基线）

| Token | 值 | 用途 |
|---|---|---|
| `--ric-canvas` | `#FBFAF5` | 应用画布/顶栏下层 |
| `--ric-topbar` | `#EBEBC7` | 顶栏（Qoder 实窗采样） |
| `--ric-sidebar` | `#E1E4D2` | 侧栏底色（采样） |
| `--ric-sidebar-active` | `#E4E6CF` | 侧栏选中 pill（采样） |
| `--ric-surface` | `#FFFFFF` | 对话画布/卡片/右侧面板 |
| `--ric-surface-subtle` | `#F5F6F2` | 次级面板/悬停 |
| `--ric-bubble-user` | `#F2F4F2` | 用户消息气泡（采样） |
| `--ric-text` | `#1F2328` | 主文本 |
| `--ric-text-secondary` | `#6B7280` | 次要文本/元信息 |
| `--ric-text-tertiary` | `#9CA3AF` | 占位/禁用 |
| `--ric-border` | `#E7E5DA` | 卡片/输入边框 |
| `--ric-divider` | `#F0EFE8` | 分隔线 |
| `--ric-accent` | `#0E9F6E` | riccon 品牌绿（状态/进度/焦点；呼应 Qoder 绿但不复制） |
| `--ric-accent-soft` | `#DDF3E9` | 选中/成功浅底 |
| `--ric-action-strong` | `#1F2328` | 主发送按钮（深色圆形，参照 Qoder 实窗） |
| `--ric-section-title` | `#6B7280` | 右侧面板分区标题/元信息 |
| `--ric-danger` | `#D14343` | 错误/拒绝 |
| `--ric-warning` | `#B7791F` | 警告/重试提示 |

- 字体：系统 UI 栈（Segoe UI/PingFang SC/Microsoft YaHei）；字号 12/13/14/16/20；正文 14/1.6，侧栏 13/1.4，标题 16/600；代码 12.5 等宽。
- 间距：4/8/12/16/20/24/32；圆角：控件 8、卡片 12、气泡/Composer 16；阴影：`0 1px 2px rgba(20,24,18,.04)`（可用时）+ 细边框分层。
- 动效：160ms ease-out；尊重 `prefers-reduced-motion`；不做弹跳/炫光。

### 组件规范

- **侧栏**：顶部工作空间切换器 + 「新建会话」主操作；导航项（搜索/已归档/设置）；分组标题（置顶/工作区）；会话行 34–36px，选中态为 pill，未读/运行/待审批角标；底部仅设置/帮助/关于/用户信息；**不展示未实现能力入口**（知识库/Repo Wiki/站点/自动化等留后续）；紧凑、低对比。
- **消息**：assistant 为扁平布局（头像 + 名称 + 可折叠「已处理」/工具活动行），不使用气泡；user 为右对齐浅灰绿气泡（圆角 16，最大宽 640）；Markdown 正文不套卡片。
- **运行态**：生成中显示「正在执行中 · 1m09s」+ 细 spinner；工具活动行用绿色对勾/红色错误图标 + 省略号折叠计数；完成后收敛为「已处理」。
- **工具/文件卡**：白底、细边框、12px 圆角；左侧彩色图标 badge（类型色），标题 + 类型副标题，右侧省略号；可折叠；状态 chip（running/success/error）不只靠颜色。
- **Composer**：底部白色浮动卡片（圆角 16、细边框、内边距 12）；多行自增高；底部工具条左侧 `+` 附件、queue/steer 控件，右侧会话状态提示与**深色圆形发送按钮**；生成中显示停止按钮；队列消息在输入框上方；Enter/Shift+Enter；焦点环 2px accent。**不提供模型切换/自动审批模式选择**（003/后续），不展示未实现入口。
- **右侧上下文面板**：白色；分区标题（12px 灰色 + 线性图标 + 右侧计数/`+`），紧凑行（28–30px，图标 + 名称 + 副文本），无重卡片；分区映射 002 数据：会话概览（状态/工作空间）、待处理权限、工具活动、附件、来源（工作空间路径）；滚动条使用 accent 细条；顶部有折叠/展开图标。
- **工作区文件面板（004）**：标题 + 「筛选文件…」输入 + 懒加载树；行高 28–30px、类型图标、选中态 accent-soft；右键菜单复制路径/相对路径/资源管理器显示/系统打开（仅本地）；中央预览代码等宽 12.5 + 行号不折行，图片 contain；二进制/超限态说明；不展示编辑/新建/删除入口。
- **对话头部**：面包屑路径 + 右侧状态 pill（绿点 + 文案 + 下拉）与操作图标组（打开/快捷操作/面板开关）；运行中显示计时。
- **权限卡**：白卡 + 操作/资源/说明；once/always/reject 按钮主次分明；危险拒绝使用 danger 色；待处理角标同时出现在会话行与工作空间切换器。
- **设置**：沿用抽屉容器但统一 tokens；左侧页签 + 右侧表单；分组标题/说明/控件间距 8/12/16；001 既有设置页同步换肤。
- **空态/加载/错误**：留白 + 线性图标 + 一句引导 + 主操作；加载用骨架/细 spinner，不用大面积遮罩。

### 可访问性与响应式

- 键盘：Tab 顺序与 DOM 一致；焦点可见 2px；Enter/Shift+Enter、Esc 关闭浮层；对话框/浮层焦点陷阱。
- 对比度：正文/次要文本满足 WCAG AA；状态不只靠颜色（图标 + 文案）。
- 响应式：1024–1279 右栏折叠；<1024 侧栏可收起；Composer 与消息区不横向破版。
- 视觉验收：1280×800、1024×768、960×640 三档截图；UX checklist 0 CRITICAL/0 HIGH。

## ADR 索引

| 编号 | 标题 | 状态 | 日期 |
|---|---|---|---|
| ADR-001 | 桌面壳选型：Electron | 接受 | 2026-12-01 |
| ADR-002 | 前端技术栈与 monorepo 布局 | 接受 | 2026-12-01 |
| ADR-003 | opencode 集成方式：SDK + 薄业务层、内置基线 + 升级 | 接受 | 2026-12-01 |
| ADR-004 | 企业服务端：Java 21 + Spring Boot 模块化单体 | 接受 | 2026-12-01 |
| ADR-005 | 单企业私有化部署（无 tenant 维度） | 接受 | 2026-12-01 |
| ADR-006 | 认证与模型网关：双层 Token（JWT + 网关凭证） | 接受 | 2026-12-01 |
| ADR-007 | RAGFlow 集成：HTTP API 服务端适配 + MCP 检索 | 接受 | 2026-12-01 |
| ADR-008 | 云工作空间拓扑：客户端直连云端 opencode | 接受 | 2026-12-01 |
| ADR-009 | 文件访问通道与安全边界：本地 fs + 引擎 fs API 混合、只读 | 接受 | 2026-12-02 |

## 变更记录

| 日期 | 特性 | 变更摘要 | 原因 |
|---|---|---|---|
| 2026-12-01 | inception | 初版：系统上下文、模块划分（P1/P2/P3）、数据模型、技术选型、ADR 索引 | 项目启动 |
| 2026-12-02 | 002-workspace-chat-core | 新增 main/chat 传输网关（SDK 命令 + SSE 事件桥）；main/workspace 职责扩展为活动空间/选中会话；本地持久化新增 UIState（ui-state.json） | 002 plan：renderer 不直连引擎，会话/事件经 main 统一传输；G1 决议重启恢复粒度 |
| 2026-12-02 | 002-workspace-chat-core | 新增 §UI/UX 设计基线：Qoder Desktop 参照的暖纸浅色三栏工作台、tokens、组件规范、响应式与可访问性 | 门②修改意见：参照 Qoder 桌面版优化 UI/UX；用户确认全局视觉基线/暖纸浅色/三栏/riccon 品牌 |
| 2026-12-02 | 003-model-and-usage | 模块表新增 main/models（目录聚合与脱敏、models:* IPC）；落实 renderer/models 与 renderer/insight 职责；本地持久化 Settings 增加 models.defaultModel | 003 plan：凭证/OAuth 仅主进程；默认模型客户端本地存（config 只读）；用量右栏展示 |
| 2026-12-02 | 004-workspace-file-panel | 模块表新增 main/files（只读文件网关）；renderer/files 落实为右栏文件视图 + 中央画布预览；数据模型新增 FilePanelView（会话内内存）；UI/UX 基线新增文件面板与预览；ADR-009 | 004 plan：本地 fs/引擎 fs API 双后端、只读安全边界、Qoder 截图对齐 |
