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

## converge-R2（2026-12-03，HEAD 00ef5fe）

- T044–T047 修复复核（真实 Electron+真实引擎）：
  - `r2-fix-A.json`：T047 首启新建按钮 disabled+原因、scratch 后恢复；T045 scratch 内新建 → 独立目录（1→2 条索引、每目录 1 会话、重启聚合 2 条）
  - `r2-fix-B.json`：T044 两入口焦点入对话框、直接 Esc 关闭、焦点回齿轮（1280/960）；T046 1280/1024 展开入口 disabled+强制点击无溢出（scrollWidth=视口、会话 ≥640）、1560 收起/展开正常、stale manual 回退 rail；回归抽查（计时/单停止 queue·steer/720/四栏 1920=264·776·560·320、1560=736、1464=640、1248=48、1024=384；覆盖树 Esc 焦点；<1000 自动关闭/拦截；设置六项/Provider 行/单一 dialog；AA 采样）
- R2 新发现（→ T048–T050）：
  - `probe4-aa-sweep.json`：全量可见文本 AA 扫描——message meta/usage、用户作者、上下文计数/状态 chip、Composer 模型/Agent 标签、tool 省略号等 11 处 3.02:1（tertiary #93949B）
  - `probe5-composer-1024.json`：1024 非预览 + 文件面板（聊天 440）Composer 工具栏 selectors `scrollWidth 274 > clientWidth 199`（第二选择器伸入 hint 区域）；上下文工具状态实测为正文色 18.86（无问题）
  - `../acceptance-run.json` 与 `../scratch-recent-1280.png`/`files-1024.png`：真实工作空间激活时切换器临时空间条目回退为「临时工作空间 · 12-03 03:18」×2，而引擎标题存在（FR-040(c)）
- 结论：R2 = Tasks appended（T048–T050），未进入终局 L3/L4/L5；本目录截图/run.json 为修复前证据，R3 将重拍最终验收。

## converge-R3（2026-12-03，HEAD c1ce384）

- `r3-aa-t050-A.json`：独立严格 AA 扫描（逐层合成半透明背景/opacity、不跳过背景图）——home/chat（scratch/真实/busy/settled）/设置-引擎/文件 1920/文件 1024 **0 违规**；**设置-模型页 1 违规：AntD gold Tag「需认证」2.76:1**（`rgb(212,136,6)` on `rgb(255,251,230)`，12px）。T049：真实目录激活时切换器标签=引擎标题（R3 临时乙/甲）、无路径、重命名同步。
- `r3-goldtag-t050-B.json`：T050 非预览文件面板 1024（聊天 440）——hint `display:none`、工具栏 wrap、selectors `330=330`、子元素无交叠、模型/Agent 下拉均可打开、`scrollWidth=1024`；Tag 复测：gold 2.76 / 蓝 5.5 / 默认 18.07。
- `r3-regression-C.json`：四栏 1920=264/776/560/320、1560=264/736/560、1464=264/640/560、1248=48/640/560、1024=0/640/384（均无溢出）；覆盖树 Esc 焦点返回；<1000 自动关闭+拦截；设置齿轮/菜单直接 Esc；计时/单停止/queue·steer。
- 结论：R3 = Tasks appended（T051，gold Tag AA）；未进入终局。

## converge-R4（2026-12-03，HEAD 5e0a992；Converged）

- `r4-verify.json`：T051 复核 + 全量回归（独立扫描）——home 20/0、chat busy 83/0、settled 77/0、设置-引擎 28/0、设置-模型 40/0、文件 1280 34/0；gold Tag 5.40、blue 5.50、默认 18.07；四栏/断点/覆盖树/<1000/设置 Esc/计时/720/仅浅色/reduced-motion/fonts/PII 全通过。**注**：该文件 `aaProviderList` 的 20 条为扫描器从 provider-list 起点误遍历后续兄弟节点（禁用模型卡）的伪影，已由 `r4-provider-rows.json` 修正范围复核取代；禁用模型卡在 `aria-disabled` 内且为 WCAG 非活动组件，不属于 R4 口径「Provider 行可读文本」。
- `r4-provider-rows.json`：修正范围（仅 root.firstChild 子树）——ProviderList includeDisabled=true 扫描 **17 条 0 违规**；ModelList 默认口径 13 条 0 违规；modal 默认 40 条 0。
- 最终验收（独立重拍）见 `../final/`（11 张 + `acceptance-run.json`）。
- 结论：R4 = **Converged**；终局 L3/L4/L5 与 process-audit 见 `l3-evidence.md` / `process-audit.md`。
