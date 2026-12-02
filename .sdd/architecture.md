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
| main/workspace | 工作空间持久化（最近列表/活动空间/各空间选中会话）、目录校验与 005 默认临时工作空间（scratch 创建/索引/移除） | WorkspaceService（IPC 暴露 workspaces:*） | shared | 只读写 userData 配置文件；scratch 目录仅限 `<userData>/scratch/**` |
| main/settings | 应用设置（更新源/隐私/外部 server/引擎基线选择）持久化 | SettingsRepo | shared | 同上 |
| main/updater | 客户端更新检查/下载/安装；openode 二进制升级下载 | UpdateService | engine, settings | 唯一网络下载入口 |
| main/ipc | IPC 通道注册与白名单路由、错误规范化 | typed handlers | 以上全部 | 所有 renderer→main 通信必须经此注册 |
| preload | contextBridge 暴露类型化 API | window.riccon | ipc | 禁止直接暴露 ipcRenderer/Node API |
| renderer/app-shell | 窗口布局（三栏/四栏）、主页宿主、工作空间切换器、右栏上下文/文件树视图切换、覆盖式文件树与设置模态宿主 | — | shared-ui, renderer/files | 不展示未实现入口；预览态会话保持挂载可见 |
| renderer/sessions | 会话列表/生命周期/消息流式/事件状态机/中断/composer；005 主页建议卡与无会话自动建会话；scratch 会话聚合（未选真实目录时） | opencodeClient（经 IPC/HTTP） | renderer/events | SSE 订阅与快照刷新收敛于单一 store |
| renderer/events | SSE 事件族解析、规范化、分发（text/reasoning/tool/step/usage/permission/pty…） | event bus | shared | 事件类型新增必须同步 shared 映射表与测试 |
| renderer/settings（005 重构） | 设置模态：左侧纵向导航（引擎/更新/模型/隐私/权限规则/关于）+ 单列内容；Provider 行式布局 | — | models, permissions, app-shell | 六项功能与既有 IPC 不变 |
| renderer/permissions | 权限审批卡片与已保存规则管理 | — | events | — |
| renderer/models | provider/credential/模型列表/默认模型/会话级切换 | — | events | 凭证展示仅掩码 |
| renderer/files（004；005 扩展） | 工作区文件面板（右栏文件树/覆盖树、懒加载/文件名搜索）与独立中栏文件预览（编辑器式头部/状态栏；文本/图片/截断） | — | shared, app-shell | 只读，不提供编辑；<1000 禁止打开预览 |
| renderer/home（005） | ChatGPT 式主页：问候、4 张建议卡、居中 Composer；启动默认主页，不自动打开上次会话 | — | sessions, app-shell | 无目录时由 scratch 工作空间兜底 |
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
| ScratchWorkspaces（005） | list[{path, scratchId, createdAt, lastOpenedAt}]（独立配额，不计入 MAX_WORKSPACES；path=`<userData>/scratch/<YYYY-MM-DD>/<scratchId>`；每个 scratch 目录仅一个会话，展示名取会话标题） | main/workspace | JSON（userData/scratch-workspaces.json，原子写） |
| UIState | activeWorkspacePath, activeSessionByWorkspace（002 新增；005 起启动回主页，仅恢复活动空间与列表，不自动打开上次会话） | main/workspace | JSON（userData/ui-state.json，原子写） |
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

## UI/UX 设计基线（方案 A · 中性极简，005 取代暖纸基线）

> 来源：用户拍板方案 A + 仓库外高保真原型 `plan-a/{home,chat,files,settings}.html`、`theme.css`、`shared/base.css` 与截图 `shots/A-*.png`（只读设计依据，不入库）；四栏文件预览参照 Qoder Desktop 实窗。禁止搬运原型 HTML/JS，不使用 Qoder logo/素材。决策见 `.sdd/features/005-neutral-minimal-ui/design-decisions.md`。

### 布局与模式

- **常规三栏**：侧栏 264px（窄轨 48px）｜会话画布（内容列 max 720 居中，min 640）｜上下文面板 320px（收起轨 40px）。
- **四栏文件**：侧栏｜会话（≥640）｜文件预览 560px｜文件树 320px；预览打开时会话保持挂载与可见，绝不隐藏。
- 顶栏 52px：仅面包屑 + 会话状态胶囊 + 面板开关；品牌/引擎状态/设置入口位于侧栏（品牌头部、底部引擎行齿轮）。
- 主页：问候 + 4 张建议卡 + 居中 Composer；右栏默认 40px 窄轨；启动回主页，不自动打开上次会话。
- 设置：居中模态约 1024×640（max-width `calc(100vw - 96px)`），左侧 216px 纵向导航（引擎/更新/模型/隐私/权限规则/关于）+ 单列内容；Provider 行式布局，认证方式仅出现一次；入口为侧栏底部齿轮 + 应用菜单。
- 文件预览：独立中栏，编辑器式头部（路径/体积/修改时间/刷新/复制绝对路径/在外部打开）+ 代码区 + 底部状态栏（语言/编码/换行/只读）；相对路径复制保留在树/搜索右键菜单。
- 会话状态统一「圆点 + 柔和胶囊」；运行中绿色 `accent-soft` 底 + `accent-ink` 文字 + 计时；空闲中性灰。
- 窗口最小 960×640；预览最小宽 360；**<1000 禁止打开预览**并提示扩大窗口。

### 断点矩阵（预览打开时）

| 视口宽度 | 布局 |
|---|---|
| ≥1784 | 264 + 会话≥640 + 预览 560 + 文件树 320（完整四栏） |
| 1560–1783 | 264 + 会话≥736 + 预览 560；文件树收起（顶栏面板开关 → 320 覆盖层） |
| 1464–1559 | 264 + 会话 640–735 + 预览 560；文件树收起 |
| 1248–1463 | 侧栏 48 窄轨 + 会话≥640 + 预览 560；文件树收起 |
| 1000–1247 | 侧栏隐藏 + 预览 `clamp(360, viewport−640, 560)` + 会话≥640；文件树收起 |
| <1000 | 禁止打开预览；非预览态沿用 <1024 既有降级（侧栏收起） |

- 非预览态：≥1280 上下文面板 320；1024–1279 收 40 轨；<1024 侧栏收起 + 上下文 40 轨（沿用 002）。
- 覆盖式文件树（<1784）：覆盖预览列右侧 320px，不遮挡会话；Esc/点击外部关闭；选中文件后关闭并刷新预览；焦点回到触发按钮。
- 手动开合在当前会话内记忆，不跨重启持久化（YAGNI）。

### 视觉 tokens（方案 A 浅色）

| Token | 值 | 用途 |
|---|---|---|
| `--ric-canvas` | `#FFFFFF` | 应用画布/预览 |
| `--ric-sidebar` | `#F7F7F8` | 侧栏底色 |
| `--ric-surface` | `#FFFFFF` | 卡片/面板 |
| `--ric-bg-subtle` | `#F4F4F5` | 次级底/代码块 |
| `--ric-hover` | `#ECECEE` | 悬停 |
| `--ric-active` | `#E7E7E9` | 选中 pill |
| `--ric-bubble-user` | `#F3F3F4` | 用户气泡 |
| `--ric-text` | `#111113` | 主文本 |
| `--ric-text-secondary` | `#5F6066` | 次要文本 |
| `--ric-text-tertiary` | `#93949B` | 占位/元信息 |
| `--ric-border` | `#E6E6E9` | 控件/卡片边框 |
| `--ric-divider` | `#EFEFF1` | 发丝分隔线 |
| `--ric-border-strong` | `#D7D7DB` | 强调边框 |
| `--ric-primary` | `#131316` | 主操作（发送/允许一次/主按钮） |
| `--ric-accent` | `#0E9F6E` | 仅运行/成功状态、焦点 |
| `--ric-accent-ink` | `#0A7353` | accent 文字 |
| `--ric-accent-soft` | `#E3F5EC` | accent 浅底 |
| `--ric-danger` | `#D14343` | 错误/拒绝 |
| `--ric-warning` | `#A8690F` | 警告 |
| `--ric-glyph-bg/fg` | `#F0F0F2` / `#3A3B40` | 图标底座 |
| `--ric-scroll-thumb` | `#DCDCE0` | 滚动条 |

- 圆角：控件 8、卡片 14、气泡 18、Composer 24、模态 16；间距 4/8/12/16/20/24/32。
- 阴影：卡片 `0 1px 2px rgba(16,17,20,.04)`；Composer `0 14px 34px rgba(16,17,20,.08), 0 2px 8px rgba(16,17,20,.04)`；模态 `0 24px 90px rgba(10,10,12,.24)`。
- 字体：系统 UI 栈（Segoe UI/PingFang SC/Microsoft YaHei）；正文 14/1.6、侧栏 13、标题 16/600、主页标题 26/600；代码 12.5 等宽。
- 动效：140–160ms ease-out；尊重 `prefers-reduced-motion`；无弹跳/炫光。
- 仅浅色；深色 tokens 预留不实现。

### 组件规范

- **侧栏**：头部品牌（R mark + Riccon Studio，无副标题）+ 收起按钮；新建会话主操作；搜索；分组「运行中/最近」；已归档；行高 33px、选中 pill；底部工作空间卡 + 引擎状态圆点 + 设置齿轮。
- **顶栏**：52px；面包屑「工作空间 / 会话」+ 状态胶囊 + 右侧面板开关；无品牌/设置/引擎。
- **消息**：assistant 扁平（头像/名称/时间/已处理 + 工具活动折叠）；user 右对齐气泡（#F3F3F4、圆角 18、max 520）；正文 720 列。
- **权限卡/工具卡**：白底、14 圆角、细边框；权限三决策（拒绝 ghost danger / 总是允许 outline / 允许一次 primary）；工具状态圆点+文案，不只靠颜色。
- **Composer**：浮动大圆角 24 + 阴影；单行工具排；附件 + 模型/Agent chip；busy 时圆形区仅停止，排队/插话切换保留，Enter 按当前递送模式提交；焦点环 2px accent。
- **上下文面板**：320px；分区标题 11.5px 灰色 + 线性图标 + 计数；紧凑行；状态 chip。
- **文件树/预览**：树行 29px、选中 pill；预览头部编辑器式 + 状态栏 30px；代码行号不折行；图片 contain；二进制/超限说明；只读。
- **主页**：问候标题 26/600 + 副标题 + 2×2 建议卡（白卡 14 圆角，hover 浅灰）+ 居中 Composer；建议卡填标题并聚焦。
- **设置**：左导航 216px 灰底 + 内容单列；Provider 行式（连接方式/凭证各一行，认证方式只出现一次）；六项功能与 IPC 不变。
- **空态/加载/错误**：留白 + 线性图标 + 一句引导 + 主操作；骨架/细 spinner，不遮罩。
- **状态**：圆点 + 柔和胶囊；running/success 用 accent，warning/danger 用对应软底；文案必备。

### 可访问性与响应式

- 键盘：Tab 顺序与 DOM 一致；焦点可见 2px；Enter/Shift+Enter、Esc 关闭浮层/覆盖树/预览；对话框/浮层焦点陷阱。
- 对比度：正文/次要文本/占位态分层实测 WCAG AA；状态不只靠颜色。
- 响应式：按上表；预览打开时会话 ≥640（视口 ≥1000）；无横向溢出。
- 视觉验收：主页/会话/设置 1280×800、文件四栏 1920×1080、1280×800 预览降级态；UX checklist 0 CRITICAL/0 HIGH、MEDIUM ≤5。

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
| ADR-010 | 默认临时工作空间：按会话目录 + 独立索引 + 最近会话聚合 | 接受 | 2026-12-02 |

## 变更记录

| 日期 | 特性 | 变更摘要 | 原因 |
|---|---|---|---|
| 2026-12-01 | inception | 初版：系统上下文、模块划分（P1/P2/P3）、数据模型、技术选型、ADR 索引 | 项目启动 |
| 2026-12-02 | 002-workspace-chat-core | 新增 main/chat 传输网关（SDK 命令 + SSE 事件桥）；main/workspace 职责扩展为活动空间/选中会话；本地持久化新增 UIState（ui-state.json） | 002 plan：renderer 不直连引擎，会话/事件经 main 统一传输；G1 决议重启恢复粒度 |
| 2026-12-02 | 002-workspace-chat-core | 新增 §UI/UX 设计基线：Qoder Desktop 参照的暖纸浅色三栏工作台、tokens、组件规范、响应式与可访问性 | 门②修改意见：参照 Qoder 桌面版优化 UI/UX；用户确认全局视觉基线/暖纸浅色/三栏/riccon 品牌 |
| 2026-12-02 | 003-model-and-usage | 模块表新增 main/models（目录聚合与脱敏、models:* IPC）；落实 renderer/models 与 renderer/insight 职责；本地持久化 Settings 增加 models.defaultModel | 003 plan：凭证/OAuth 仅主进程；默认模型客户端本地存（config 只读）；用量右栏展示 |
| 2026-12-02 | 004-workspace-file-panel | 模块表新增 main/files（只读文件网关）；renderer/files 落实为右栏文件视图 + 中央画布预览；数据模型新增 FilePanelView（会话内内存）；UI/UX 基线新增文件面板与预览；ADR-009 | 004 plan：本地 fs/引擎 fs API 双后端、只读安全边界、Qoder 截图对齐 |
| 2026-12-02 | 005-neutral-minimal-ui | UI/UX 基线整体替换为方案 A 中性极简（tokens/布局/四栏断点矩阵/主页/设置模态/组件规范）；renderer/app-shell 与 sessions 职责扩展（四栏、主页、scratch 聚合）；main/workspace 新增 scratch 工作空间创建/索引；数据模型新增 ScratchWorkspaces；ADR-010 | 005 立项（门①通过 2026-12-02）：用户拍板方案 A + 默认临时工作空间（Q10-C/Q11-B/Q12-A） |
