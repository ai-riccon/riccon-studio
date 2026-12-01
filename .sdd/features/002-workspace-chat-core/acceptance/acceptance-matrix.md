# 验收矩阵：002-workspace-chat-core（终局 E2E 验收）

- 执行 HEAD：`bcee4bba49f106ef303173f7742c05ecafacf494`（R2 审计 HEAD；审计期间 lead 未提交）
- 环境：Windows 10/11 x64 ｜ Electron 45.5.0 ｜ 真实 opencode 引擎 v2.4.3（仓库二进制）｜ 模型上游 = 本地 mock OpenAI 兼容 provider（被测对象仍为真实引擎）
- 隔离：每场景独立临时 `--user-data-dir` + `XDG_STATE_HOME` + 随机 `RICCON_ENGINE_PORT` + 临时工作空间；原生目录/文件对话框以 preload 注入替代（E2E 约定），其余全部真实 UI 操作
- 日期：2026-12-02 ｜ 执行人：spec-auditor（sessionId 57ec7257-da5a-5e8c-ab0e-a11e2e20a2ef）
- 证据根：`.sdd/features/002-workspace-chat-core/acceptance/`（截图见 `screenshots/`；命令证据见 `../converge-evidence/`）
- 运行记录：验收脚本逐检查点日志 `converge-evidence/acceptance-r2-exec-log.txt`；002 全套 E2E `converge-evidence/e2e-acceptance-002-suite-r2.txt`（8/8，1.9m）

## 覆盖矩阵

| ID | 来源 | 类型 | 操作步骤（真实用户动作） | 期望结果 | 证据 | 判定 |
|---|---|---|---|---|---|---|
| FR-005 | spec | UI | 打开应用 → 侧栏顶部「打开」注入两个目录 → 查看最近列表；再注入不存在目录 | 空间出现在最近列表并置顶/可移除；切换器在侧栏顶部；无效目录被拒（WORKSPACE_INVALID）且不入列表 | screenshots/FR-005-1.png；exec-log `invalid-dir code = WORKSPACE_INVALID`；us1 2/2（L5 8.5s/6.3s） | PASS |
| FR-006 | spec | UI | 两个空间各建会话 → 切换空间 → 搜索「验收会话 B」→ 搜索无结果词 | 列表按目录隔离；搜索按标题过滤；无结果空态；切换空间加载对应列表 | screenshots/FR-006-1.png、FR-006-2.png、FR-006-3.png；us1 搜索断言 | PASS |
| FR-007 | spec | UI | 菜单重命名（弹窗确认）→ 归档当前会话 → 查看「已归档」筛选 → 取消归档 → 删除（二次确认，取消） | 重命名即时生效；归档后从主列表移除并自动选中同空间下一会话；已归档可查看/恢复；删除需确认；引擎端不存在时提示并刷新列表（T052） | screenshots/FR-007-1.png、FR-007-2.png、FR-007-3.png、FR-007-4.png；us1 2/2；session-actions 23/23（含 404 透传/缺失回退）；T052 接线复核 | PASS |
| FR-008 | spec | UI | 发送消息 → 查看历史消息行 → 重开会话查看历史 | user「你」/assistant「助手」/system「系统」角色标识 + 消息级本地时间 HH:mm；多部分内容渲染 | screenshots/FR-008-1.png；1280-us2-history.png（system 已中断 05:54）；us2 断言 user/assistant role+time 可见 | PASS |
| FR-009 | spec | UI | 发送慢速流式消息 → 观察步骤状态与流式文本 → 生成结束 | text/reasoning 增量渲染；step 状态可见（步骤开始/进行中/完成/失败 chip）；终态快照收敛 | screenshots/FR-009-1.png（data-phase=started）；1280-us2-streaming-step.png（步骤开始 + 生成中 + 正在思考）；us2 通过 | PASS |
| FR-010 | spec | UI | 发送工具调用（成功 echo）→ 展开工具卡；发送未知工具触发真实失败 → 展开失败卡 | 工具卡可折叠；状态 streaming→running→completed/error；失败含可读错误；2.4.3 实测 shell 非零退出为 completed + Exit code 输出（引擎语义） | screenshots/FR-010-1.png（完成+输出 audit-tool-ok）；FR-010-2.png（失败+错误行）；FR-011-1.png（错误全文可见）；us2 工具卡断言 | PASS |
| FR-011 | spec | UI | 生成中点击「中断」→ 观察收敛 | 中断后收敛为「已中断」，无悬挂 loading；实测收敛 **201ms**（≤3s） | screenshots/FR-011-1.png（系统 已中断 06:05）；exec-log `interrupt convergence ms = 201`；us2 通过 | PASS |
| FR-012 | spec | UI | Enter 发送；Shift+Enter 换行；生成中默认排队发送 → 切「插话」发送；IME 组合态 Enter | Enter 发送/Shift+Enter 换行/IME 不误发；queue 默认、可切 steer；queue 在当轮结束递送 | screenshots/FR-012-1.png（排队中 chip）、FR-012-2.png（插话态/投递）；exec-log `shift-enter newline ok`；us3 1/1 | PASS |
| FR-013 | spec | UI | 触发 shell 权限 → 允许一次；再触发 → 总是允许；设置「权限规则」查看 → 撤销（确认）；再次触发 → 拒绝 | 卡片含操作/资源/说明；三种决策送达；always 规则可查看/撤销；撤销后重新询问；卡片时延 **89ms**（≤1s） | 1280-permission.png；screenshots/FR-013-1.png、FR-013-2.png（规则 shell echo *）、FR-013-3.png（撤销确认）；exec-log `permission card ms = 89`；us4 1/1（含跨会话/跨空间角标） | PASS |
| FR-018 | spec | UI | 杀本测试引擎 → 观察横幅 → 自动重启恢复 → 消息无重复；二次杀引擎 → 引擎失败错误卡 + 重试 | 断线状态 ≤1s 可见（实测 **72ms**，reconnecting）；恢复 ≤10s（实测 **1099ms**）；引擎不可用给出可操作错误 | screenshots/FR-018-1.png（正在重连·第1次）、FR-018-2.png（恢复后）；1280-error.png（引擎失败+重试）；exec-log；us5 1/1 | PASS |
| FR-030 | spec | UI | 导入 1000 条消息种子会话 → 打开 → 上滚分页 → 输入/滚动 | 打开 ≤2s（实测 **38ms**）；上翻 cursor 分页；输入不阻塞（fill **13ms**、滚动 0.1ms）；虚拟滚动 | 1280-long-session.png；L5 us6 控制台数字（import 792ms / open 38ms / type 13ms）；us6 通过 | PASS |
| FR-031 | spec | UI | 选择工作空间内文件 → chip 展示 → 随消息发送；选择 11 个文件 → 拦截；选择 >20MB 文件 → 拦截 | 合法附件随消息送达并可见；超数量/超大小 100% 拦截并提示 | screenshots/FR-031-1.png（chip）、FR-031-2.png（最多 10 个附件）、FR-031-3.png（不得超过 20MB）；us3 1/1 | PASS |
| FR-032 | spec | 命令 | 注入未知事件类型/非法载荷（单测/集成）→ 检查映射丢弃与诊断日志 | 未知/非法载荷安全忽略、不进入 IPC；`userData/logs/chat-events.log` 可查类型（限频/滚动） | converge-evidence/sc016-unknown-events-r2.txt（shared 28/28 + event-bridge 10/10，含真实文件写入/滚动断言） | PASS |
| FR-033 | spec | UI | 查看主界面/空态/权限/工具/错误各状态 | 暖纸画布/鼠尾草侧栏/白色卡片/浅灰绿用户气泡/扁平 assistant/绿色 accent；riccon 品牌，无 Qoder logo/素材 | 1280-main.png、1280-empty.png、1280-permission.png、1280-tool-running.png、1280-error.png、1024/960 系列 | PASS |
| FR-034 | spec | UI | 1280/1024/960 三档查看三栏与右栏折叠/展开 | 三栏（侧栏/对话/右栏 5 分区）；1024–1279 右栏折叠但保留窄轨展开入口；<1024 侧栏收起；无横向破版 | 1280-main.png、1024-main.png、1024-context-open.png、960-main.png、960-context-open.png | PASS |
| FR-035 | spec | UI | 键盘 Tab/Enter/Shift+Enter/Esc；检查焦点环与对比度；窗口缩放 125%/150% | 主流程键盘可达、焦点可见（首焦点「收起侧栏」2px 环）、Esc 关闭浮层、对比度 AA（us7 实测 ≥4.5）、缩放无横向溢出 | screenshots/FR-035-1.png；us7 键盘/对比度断言；exec-log `first tab … outline 2px`；zoom 1.25/1.5 scrollWidth=innerWidth | PASS |
| SC-004 | spec | UI | 打开目录→新建会话→切换空间→重命名/归档/删除→重启恢复 | 列表隔离；重命名/归档/删除 2 次点击内完成；重启后状态保持（100%） | us1 2/2（L5 8.5s/6.3s）+ screenshots/FR-007-1..4.png | PASS |
| SC-005 | spec | UI | 发送消息测首个增量；工具状态；中断收敛 | 首个增量 ≤1s（实测 **110–126ms**，三次）；工具卡状态与引擎一致；中断 3s 内收敛（**199–215ms**） | exec-log 三次运行 `first-delta ms`；us2 通过 | PASS |
| SC-006 | spec | UI | 敏感操作权限卡 → once/always/reject | 卡片出现（**89ms** ≤1s 于验收脚本；us4 复测 <1s）；三决策生效；always 可撤销 | 1280-permission.png；FR-013-1/2/3.png；us4 1/1 | PASS |
| SC-009 | spec | UI | 杀引擎 → 状态提示 → 恢复 → 快照补齐 | 断开 1s 内可见（**72ms**）；恢复后 10s 内补齐（**1099ms**）；无重复/丢失 | FR-018-1.png、FR-018-2.png；exec-log；us5 1/1 | PASS |
| SC-013 | spec | UI | 1000 条消息会话打开/滚动/输入 | 打开 2s 内可滚动（**38ms**）；输入不阻塞（**13ms**）；分页链正确 | 1280-long-session.png；L5 us6 数字；us6 通过 | PASS |
| SC-014 | spec | UI | 权限请求到达至卡片可见；三决策送达 | ≤1s（**89ms** 验收脚本；us4 <1s）；决策成功率 100% | exec-log；us4 1/1；FR-013-1.png | PASS |
| SC-015 | spec | UI | 合法附件发送；超限拦截 | 合法 100% 送达（消息内 file part 可见）；超限 100% 拦截并提示 | FR-031-1/2/3.png；us3 1/1 | PASS |
| SC-016 | spec | 命令 | 注入未知事件/非法载荷 | 渲染不中断；诊断日志可查该类型 | sc016-unknown-events-r2.txt（28/28 + 10/10） | PASS |
| SC-017 | spec | UI | 三档截图 + UX checklist 评审 | 0 CRITICAL/0 HIGH；MEDIUM ≤5；1280/1024/960 无破版 | ux-review.md（0C/0H/1M/3L）；三档截图系列 | PASS |
| SC-018 | spec | UI | 键盘主流程/Tab/焦点/对比度；状态覆盖 | 键盘可完成主流程、焦点可见、AA；loading/empty/error/disabled 齐全 | FR-035-1.png；us7 通过；状态截图（empty/error/loading 断言/disabled 发送） | PASS |

### 边界/横切补充（非独立 FR/SC 行）

| 项目 | 操作/证据 | 判定 |
|---|---|---|
| 删除引擎端不存在会话（spec Edge） | session-actions 404 透传 + 缺失回退用例；App handleDelete 重载接线复核 | PASS（T052） |
| 搜索无结果/无效目录/列表为空等空态 | FR-006-2/3、FR-005-1、exec-log | PASS |
| 系统缩放 125%/150% | zoom 1.25/1.5 实测 `scrollWidth == innerWidth`（无横向溢出） | PASS |
| 未知事件诊断日志 | 见 SC-016 行 | PASS |
| 长 system/synthetic 注入折叠（T048②） | 1280-permission.png 系统行单行摘要 + 展开 | PASS |
| 1000 条种子 | 见 SC-013 行 | PASS |

## 汇总

- FR 覆盖：**16/16**（FR-005~013、018、030~035；空行 0）｜SC 覆盖：**9/9**（SC-004/005/006/009/013~018；空行 0）
- PASS / FAIL / BLOCKED：**25 / 0 / 0**
- 截图：36 张（acceptance/ 根 12 + screenshots/ 24），总计 **2.62 MB**（≤100 张、≤20 MB）
  - 说明：acceptance/ 根 12 张由 Playwright E2E 套件输出，Windows 150% DPI 下为 1920×1200 物理像素（CSS 视口 1280×800）；screenshots/ 24 张使用 `scale:'css'` 为 1280×800 物理像素。宽度为 DPI 渲染产物，非布局破版；体积预算合规。
- 关键时延（本 HEAD 实测）：首增量 110–126ms；中断收敛 199–215ms；权限卡 89ms；断线可见 72ms；恢复 1099ms；1000 条打开 38ms/输入 13ms/导入 792ms
- 备注：无失败项；无追加任务；R1 三项（T050/T051/T052）证据见 `../converge-report.md` R2 段
