# converge-R1 独立行为探针（spec-auditor）

- 执行时间：2026-12-03（约 02:47–02:52 +08:00）
- 执行 HEAD：`dbd51c8`（工作树仅 `.qoder/repowiki` 主机临时目录未跟踪）
- 应用形态：真实 Electron + 真实 opencode 引擎（v2.4.3，应用内状态显示「引擎就绪（v2.4.3）」）
- 隔离：每探针独立临时 userData + 独立 `XDG_STATE_HOME/XDG_DATA_HOME/XDG_CACHE_HOME/XDG_CONFIG_HOME` + 随机引擎端口；models.dev 注册表 seed（缓存自 E2E 基座）避免网络抖动
- 模型后端：仅模型 provider 使用本地 OpenAI 兼容 mock（引擎真实运行；宪法 V 允许 mock 非被测对象）
- 探针代码：临时目录 `apps/desktop/.audit-tmp/`（运行后删除，未入库）；命令：
  - `cd apps/desktop && npx playwright test --config .audit-tmp/playwright.config.ts probe.spec.ts`
  - `cd apps/desktop && npx playwright test --config .audit-tmp/playwright.config.ts probe2.spec.ts`
  - `cd apps/desktop && npx playwright test --config .audit-tmp/playwright.config.ts probe3.spec.ts`
- 原始结果（已脱敏：home → `<HOME>`，临时 userData → `<USERDATA>`）：
  - `probe1-scratch-new-session.json`：无工作空间「新建会话」静默无操作；scratch 内「新建会话」复用当前目录（1 条索引 / 引擎 2 个会话）
  - `probe2-layout-settings.json`：四栏/断点实测（1920/1560/1464/1024 精确；1248 过渡期瞬时 1257 后稳态 1248）、计时 `运行中 · 0m00s`、单停止/queue/steer、720 列、设置唯一 dialog/六项/Provider 行、960 设置滚动、AA 采样 ≥4.5、深色系统主题仍白底
  - `probe3-settings-esc-overflow.json`：齿轮/菜单打开设置后焦点停留触发按钮、直接 Esc 不关闭；预览态展开侧栏横向溢出（1280→1464、1024→1288）
- 说明：本目录仅 converge 阶段证据；Converged 后的正式验收证据另行生成于 `acceptance/audit/`（本轮因追加任务而停止）。
