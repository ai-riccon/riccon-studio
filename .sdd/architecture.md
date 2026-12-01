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
| main/workspace | 工作空间持久化（最近列表/活动空间/各空间选中会话）与目录校验 | WorkspaceService（IPC 暴露） | shared | 只读写 userData 配置文件 |
| main/settings | 应用设置（更新源/隐私/外部 server/引擎基线选择）持久化 | SettingsRepo | shared | 同上 |
| main/updater | 客户端更新检查/下载/安装；openode 二进制升级下载 | UpdateService | engine, settings | 唯一网络下载入口 |
| main/ipc | IPC 通道注册与白名单路由、错误规范化 | typed handlers | 以上全部 | 所有 renderer→main 通信必须经此注册 |
| preload | contextBridge 暴露类型化 API | window.riccon | ipc | 禁止直接暴露 ipcRenderer/Node API |
| renderer/app-shell | 窗口布局、工作空间切换器、路由/视图状态 | — | shared-ui | — |
| renderer/sessions | 会话列表/生命周期/消息流式/事件状态机/中断/composer | opencodeClient（经 IPC/HTTP） | renderer/events | SSE 订阅与快照刷新收敛于单一 store |
| renderer/events | SSE 事件族解析、规范化、分发（text/reasoning/tool/step/usage/permission/pty…） | event bus | shared | 事件类型新增必须同步 shared 映射表与测试 |
| renderer/permissions | 权限审批卡片与已保存规则管理 | — | events | — |
| renderer/models | provider/credential/模型列表/默认模型/会话级切换 | — | events | 凭证展示仅掩码 |
| renderer/files | 文件面板（浏览/预览/搜索） | — | — | 只读，不提供编辑 |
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
| Settings | updateChannel/updateSource, telemetryOptIn(false), externalServer{url,credential}, engineBaseline | main/settings | JSON（userData/settings.json，原子写） |
| Workspaces | list[{path, name, lastOpenedAt}]（≤10 去重） | main/workspace | JSON（userData/workspaces.json，原子写） |
| UIState | activeWorkspacePath, activeSessionByWorkspace（002 新增） | main/workspace | JSON（userData/ui-state.json，原子写） |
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

## 变更记录

| 日期 | 特性 | 变更摘要 | 原因 |
|---|---|---|---|
| 2026-12-01 | inception | 初版：系统上下文、模块划分（P1/P2/P3）、数据模型、技术选型、ADR 索引 | 项目启动 |
| 2026-12-02 | 002-workspace-chat-core | 新增 main/chat 传输网关（SDK 命令 + SSE 事件桥）；main/workspace 职责扩展为活动空间/选中会话；本地持久化新增 UIState（ui-state.json） | 002 plan：renderer 不直连引擎，会话/事件经 main 统一传输；G1 决议重启恢复粒度 |
