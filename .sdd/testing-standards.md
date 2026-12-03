# riccon-studio 分层测试标准（v1.7.0）

> 由 spec-lead 依模板建立，经用户确认后生效。硬性不变式（不可豁免）：**批次 = L1 全量 + L2 闭包定向；终局 = L3 全量一次 + E2E**。任何档位豁免须用户书面批准并记录。
> **E2E 预算（v1.7.0，沿用 v1.5.0 语义）**：实现期只跑受影响 spec/旅程；**跨特性闭包只跑受影响旧特性的定向 spec 文件/用例，不跑全套**；全套 E2E 只在 converge 终局执行一次；连续两轮全套仅用于 flake 判定或用户书面批准；**tasks 不得写“全量 E2E/全套两轮”**，全量复跑须用户批准并记录 state-log。
> **截图宽度（v1.7.0）**：默认 ≤1280px；**1920×1080 四栏证据**仅当 spec SC 明确要求且用户书面批准，记录于 `current.json.evidence.screenshot_width_exceptions`；每特性最多 1 张；其余截图 ≤1280。总预算仍为 ≤100 张 / ≤20MB。

## 0. 档位定义

| 档位 | 内容 | 命令（P1 桌面端） | 参考耗时 |
|---|---|---|---|
| L0 | 静态检查：TypeScript strict、ESLint、Svelte/Vue 无（React） | `npm run typecheck && npm run lint` | 秒级 |
| L1 | 全部单元测试（renderer stores/组件、preload、main 服务、shared 映射） | `npm run test:unit`（Vitest） | ~1 分钟 |
| L2 | 集成测试（定向选择集）：IPC 契约、引擎进程管理、SSE 事件映射、真实 server 桥接 | `npx vitest run --config vitest.integration.config.ts <选择集>` | 每类数十秒 |
| L3 | 全量回归（L1 + L2 全部，免 clean 优先） | `npm run test:all` | 分钟级 |
| L4 | 构建与运行时加载：`vite build` + Electron 启动探针（隔离 userData/XDG，Playwright `_electron` 断言首窗与引擎就绪） + electron-builder 打包 smoke（构建/分包/依赖变更时） | `npm run build -w @riccon/desktop` + 启动探针（批次临时脚本，见 002 quickstart §L4） | 分钟级 |
| L5 | E2E：Playwright 驱动真实 Electron + **真实 opencode 引擎**（禁 mock 被测对象）+ 临时工作空间目录 | `npm run test:e2e` | 分钟级 |

P2 服务端（Java）档位映射：L0 = `mvn -q compile` + ArchUnit；L1 = 模块 `*Test`；L2 = `*IT`（Testcontainers MySQL/Redis）定向；L3 = `mvn verify` 全量；L4 = `docker compose build` + 健康探针；L5 = Playwright（管理后台 + 客户端对真实服务端）。P2 启动时本节细化并升版本。

## 1. 时机矩阵

| 时刻 | 档位 | 执行者 | 备注 |
|---|---|---|---|
| 每个实现批次收尾 | L1 全量 + L2 闭包选择集（命中 L4 追加） | spec-builder | **禁止跑 L3 全量**；E2E 只跑受影响 spec/旅程 |
| 每批核验 | 重跑该批 L2 选择集 + 抽查 L1 数字 | spec-lead | 独立执行同一集合即满足独立性；**不跑全套 E2E** |
| converge 终局 | L3 全量 + L4（如命中）+ L5 全套 E2E | spec-auditor | **各一次**，在最终代码 HEAD；L3 是最后一次全量回归 |
| 门③ | 复用 converge 结果 | spec-lead 核验 | 条件：数字与原始输出一致、其后无产品/测试/构建变更（仅 `.sdd/` 证据/状态可后置） |
| 构建配置/依赖/打包变更 | L4（批次内即触发） | spec-builder | 构建绿 ≠ 运行时绿；纯源码批次可不跑 L4 build |
| E2E 稳定性复跑 | 一次性失败复跑 ≥2 次；或用户书面批准 | builder/auditor | **不得作为常规“两轮全套”预置进 tasks** |
| 跨特性 E2E 闭包 | 受影响旧特性的定向 spec 文件/用例（如 `us1-shell-engine.spec.ts`） | builder | **不跑全套 E2E**；全套仅终局或用户批准 |
| bug 修复 | fix 批次同批次规则；test 阶段复现 + 回归 | builder / auditor | 复现必须真实执行 |

## 2. 横切变更清单（机械对照，命中即加宽）

逐项对照本批变更文件清单，命中任一 → L2 闭包加宽（受影响模块级）+ 标记 converge 必查；**不触发中途 L3**：

- [ ] IPC 通道/契约变更（主进程-渲染进程边界）
- [ ] opencode 事件映射表变更（`packages/shared` 事件族）
- [ ] 安全敏感：凭证/密钥处理、safeStorage、CSP、Electron 安全配置
- [ ] 打包配置 / 依赖清单 / electron-builder / 二进制分发与升级逻辑
- [ ] 引擎版本谓词 / service 注册逻辑
- [ ] 共享测试基座 / fixture / 清理序
- [ ] 跨模块共享类型（`packages/shared` 任意变更）
- [ ] P2：数据库迁移 / 安全矩阵 / ArchUnit / 模型网关流式与限流

## 3. 闭包映射表（L2 选择集生成规则）

原则：L2 选择集 = 变更文件映射到的测试 ∪ 受影响的共享基座/夹具的**依赖闭包**。维护责任人：spec-lead；新增教训时追加行。

| 变更路径/模式 | 必选测试（映射） | 闭包追加（共享基座依赖） |
|---|---|---|
| `apps/desktop/src/main/**` | 对应 `*.test.ts`（main） | IPC 契约测试全集 + 受该通道影响的 renderer store 测试 |
| `apps/desktop/src/main/chat/**` | chat-gateway/event-bridge 集成测试（fake SDK/HTTP + 真实引擎桥接冒烟） | IPC 契约全集 + `renderer/events/**` 测试 + 受影响 chat E2E 冒烟 |
| `apps/desktop/src/main/models/**`（003） | models-gateway/oauth 集成测试（fake SDK + 真实引擎桥接冒烟） | IPC 契约全集（含脱敏断言）+ `renderer/models/**` 测试 + settings store 测试 + chat E2E 冒烟 |
| `apps/desktop/src/renderer/models/**`（003） | 组件/store 单测 | `renderer/events/**` 测试 + chat E2E 冒烟（切换/默认模型） |
| `apps/desktop/src/main/settings/**`（003 扩展） | settings store 单测（normalize/迁移/默认模型） | 设置 IPC 契约 + 002 设置抽屉组件测试 |
| `apps/desktop/src/main/workspace/**` | workspace service 单测（含 005 scratch 创建/索引/上限/路径越界/损坏回退） | IPC 契约（`workspaces:*`）+ 受影响 chat E2E + neutral-ui scratch 定向 |
| `apps/desktop/src/main/files/**`（004） | file-service/path-guard/mime/local-backend/engine-backend 单测（fake client） | IPC 契约全集（`files:*`）+ `renderer/files/**` 测试 + file-panel E2E 定向 |
| `apps/desktop/src/renderer/files/**`（004/005） | 树/预览/搜索/错误态组件与 store 单测；005 状态栏/预览守门 | `app-shell` 测试 + file-panel E2E 定向 + neutral-ui 四栏/拦截 + 1280/1024 截图 |
| `apps/desktop/src/renderer/settings/**`（005） | 设置模态/导航/Provider 行组件测试 | settings 视觉测试 + us8 定向 + neutral-ui 设置截图 |
| `apps/desktop/src/renderer/home/**`（005） | 主页/建议卡/Composer 状态单测 | `app-shell`/sessions 测试 + neutral-ui 主页/scratch 定向 |
| `apps/desktop/src/main/menu/**`（004 扩展） | 菜单模板单测（打开工作区文件/快捷键） | `app-shell` 测试（导航事件）+ IPC 事件契约 |
| `apps/desktop/src/preload/**` | preload 契约测试 | IPC 契约测试全集 + typecheck |
| `apps/desktop/src/renderer/**` | `vitest related <files>` | 事件流全局 store/Provider 变更时 → 冒烟 E2E |
| `apps/desktop/src/renderer/events/**` | 事件映射/归并 reducer 单测全部 | 所有消费该事件族的组件/store 测试 + chat E2E 冒烟 |
| `apps/desktop/src/renderer/permissions/**` | 权限卡片/角标组件测试 | 事件 store 测试 + 权限 E2E（真实引擎） |
| `apps/desktop/src/renderer/theme/**` / `app-shell/**` | theme/布局组件测试；005 断点纯函数六档边界 + 主页/顶栏/覆盖树 | 1280/1024/960 三档视觉 E2E + 1920 四栏（例外记录）；us7 定向 + neutral-ui；**全局壳/主题/路由/主页/设置入口变更 → 同批执行受影响旧特性定向 spec：至少 us1-shell-engine、us3-update-privacy、us4-permissions、us7、file-panel（按影响面选择），不跑全套 E2E；全套仅终局或用户批准** |
| `packages/shared/**` | shared 单测 | **全部引用该包的测试**（desktop main/renderer 全量相关） |
| 引擎管理（engine/updater/service 探测） | 引擎集成测试 | 含 spawn/探活的全部集成测试（隔离 XDG 状态目录） |
| `electron-builder.*` / 打包脚本 / 原生依赖 | 打包 smoke | L4 启动探针 + 目标平台矩阵 smoke |
| E2E 基座（fixtures/global-setup） | 基座自检 | **全部使用该基座的 E2E 套件**（冒烟全跑） |
| P2 `apps/server/**` | 模块内 `*Test`/`*IT` | ArchUnit 全部 + 依赖模块 IT |
| P2 `**/db/migration/**` | 迁移测试 | 全部依赖 DB 基座的 IT |

映射缺失时的兜底：按模块级保守选择（该模块全部相关测试），并在 `current.json` 记录兜底原因。

## 4. 反脆弱测试设计规则

1. 禁止硬编码易腐化事实（事件类型总数、迁移版本号、provider 数量等）；用动态断言。
2. 测试清理/隔离集中基座实现：E2E 每测试独立临时工作空间目录；引擎集成测试使用独立 `XDG_STATE_HOME`/用户数据目录，**不得污染真实 service.json 与会话数据**。
3. 断言行为而非实现细节：优先用户可见结果与契约（SSE 事件→UI 状态），避免锁死内部调用次数。
4. 共享夹具必须支持并行隔离（每 worker 独立 userData/端口），禁止依赖执行顺序。
5. 修改既有测试属灰区操作：批次报告声明理由与非削弱性质，由 spec-lead 裁决。
6. 受控异步：等待事件用 `expect.poll`/事件断言，禁用固定 sleep；SSE 断线用可控故障（杀引擎/断代理）注入。
7. E2E 前置隔离：opencode server 由测试自管（独立状态目录 + 随机端口），不得依赖开发者机器既有实例。
8. L0 覆盖测试代码（`tsconfig.tests` 纳入 typecheck 范围），防止测试文件逃逸检查。

## 5. 失败、flake 与复跑

- 一次性失败禁止「重跑变绿」放行；至少复跑 2 次判定 flake/缺陷，结论写入报告。
- flake 登记表（附录）：

| 现象 | 首次出现 | 判定 | 处置 | 责任人 |
|---|---|---|---|---|
| US1 临时工作空间 `rmdir` EBUSY | 002 B10 lead 独立 E2E | 环境 flake（Windows 文件句柄滞后） | 清理前关闭应用/引擎；`retryCleanup` 重试至 18s | builder |
| US5 杀引擎后 5s 内未见 ConnectionBanner | 002 B10 lead 独立首轮 | 环境/时序 flake（单跑 16.8s + 后续两轮全套均通过） | converge 观察；无产品改动 | builder |
| neutral-ui US3 1248 断点溢出断言（scrollWidth 1257） | 005 R4 终局 L5 | 时序 flake（侧栏 264→48 的 160ms 过渡未结束；稳态 1248） | 断言前等待 `.ric-sidebar` 宽度连续 2 次为 48；R5 L5 50/50 | builder B12 |

- 测试结束清理进程、临时目录；报告确认无残留（无遗留 opencode 进程/端口）。

## 6. 报告格式（所有测试结论）

必须包含：档位标注（定向（列出选择集）或全量）+ 命令 + 通过数/分母 + 新增测试明细 + flake 复跑结论 + 残留清理确认。缺一项视为未完成。

## 7. 全量与 E2E 执行特权

全量（L3）只允许在 converge 终局由 spec-auditor 执行一次；其他任何角色/时点执行全量视为违规（除用户明确指示的诊断场景，须记录裁决）。**全套 E2E（L5）同样只在 converge 终局执行一次；实现期只跑受影响 spec/旅程；跨特性闭包只跑受影响旧特性的定向 spec 文件/用例，不跑全套；连续两轮全套仅用于 flake 判定或用户书面批准，且须在 state-log 记录；tasks 不得预置“全量 E2E”。**

## 8. 变更记录

| 日期 | 版本 | 变更摘要 | 批准 |
|---|---|---|---|
| 2026-12-01 | v1.0.0 草案 | 建立桌面端档位/映射/反脆弱规则；P2 服务端档位预留 | 门①通过（2026-12-01） |
| 2026-12-02 | v1.1.0 | 002 增补：main/chat、main/workspace、renderer/events、renderer/permissions、chat E2E fixture 的 L2 闭包映射 | 门②通过（2026-12-02） |
| 2026-12-02 | v1.1.1 | L4 命令与 002 B11 实跑对齐（build + Electron 启动探针）；登记 US1 EBUSY / US5 banner flake | 002 B11 核验通过（2026-12-02） |
| 2026-12-02 | v1.2.0 | 002 交付后复盘：E2E 预算（实现期仅受影响 spec；全套仅终局一次；两轮仅 flake/用户批准）；闭包增加“全局壳/主题/路由→既有特性 E2E”；L4 触发对齐构建配置/依赖/打包变更 | 用户 2026-12-02 批准（按审计建议优化） |
| 2026-12-02 | v1.3.0 | 003 增补：main/models、renderer/models、settings（默认模型）的 L2 闭包映射；IPC 事件映射/settings schema 变更命中横切清单（converge 必查 002 E2E） | 门②通过（2026-12-02） |
| 2026-12-02 | v1.4.0 | 003 交付后复盘：E2E 预算细化——跨特性闭包只跑受影响旧特性定向 spec，全套仅终局一次；tasks 不得写“全量 E2E/两轮”；全量复跑须用户批准并记录；文件标题版本对齐 v1.3.0→v1.4.0 | 用户 2026-12-02 批准（按 003 审计建议） |
| 2026-12-02 | v1.5.0 | 004 增补：`main/files/**`、`renderer/files/**`、`main/menu/**`（打开工作区文件）的 L2 闭包映射；IPC `files:*` 契约与 AppShell 视图变更命中横切清单（converge 必查 002 壳/会话定向 E2E） | 门②通过（2026-12-02） |
| 2026-12-02 | v1.6.0 | 005 增补：workspace scratch（`main/workspace/**`）、`renderer/app-shell/**` 六档断点/主页/顶栏、`renderer/settings/**` 模态、`renderer/home/**`、`renderer/files/**` 预览中栏/状态栏的映射；新增 `neutral-ui` E2E 定向；us1 重启断言按 Q11-B 更新（非削弱声明）；1920 四栏截图 | 门②通过（2026-12-02） |
| 2026-12-03 | v1.6.1 | T055 flake 登记：neutral-ui US3 1248 过渡断言等待侧栏宽度稳定；005 R5 L5 50/50 验证（无产品变更） | 门③通过（2026-12-03） |
| 2026-12-03 | v1.7.0 | 005 交付后审计：1920×1080 四栏截图显式例外（spec + 用户批准 + current.evidence 记录，最多 1 张）；全局壳/主页/设置入口变更的同批旧 spec 闭包明确列出 us1-shell-engine/us3-update-privacy/us4-permissions/us7/file-panel；截图默认 ≤1280 | 用户 2026-12-03 批准（005 审计建议） |
