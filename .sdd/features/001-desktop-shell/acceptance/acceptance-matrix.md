# 验收矩阵：001-desktop-shell

- 执行 HEAD：`c14720fe4459f9a3a41b65fa9a38c7d88b92c015`（代码 HEAD；验收证据提交后 L3 在证据提交 HEAD 执行，见 l3-evidence.md）
- 环境：真实 Electron（electron-vite 构建 `out/`）+ 真实 opencode 引擎 2.4.3（独立临时 userData + XDG_STATE_HOME + 随机 RICCON_ENGINE_PORT）；引擎更新使用 localhost mock 清单 + 可运行假引擎包（2.4.8，仅测试口径）；E2E 隔离 fixtures
- 日期：2026-12-02 ｜ 执行人：spec-auditor（sessionId 9cfd7de9-4a6d-5689-a412-0b3837973cc7）
- 截图：`screenshots/`（40 张，1280×745，总量 3.4MB）｜ 运行日志：`acceptance-run-log.txt`

| ID | 来源 | 类型 | 操作步骤（真实用户动作） | 期望结果 | 证据 | 判定 |
|---|---|---|---|---|---|---|
| FR-001 | spec | UI | 启动应用 → 观察主窗口/空态；`Menu.getApplicationMenu()` 结构；点击菜单「关于」→「关于 Riccon Studio」 | 单窗口、工作空间空态、菜单含 文件/编辑/视图/窗口/关于；抽屉打开并选中「关于」页签 | screenshots/FR-001-1-shell-ready.png、FR-001-2-menu-about.png、FR-001-3-about-details.png、FR-001-4-about-tab.png；acceptance-run-log.txt（menu labels [文件,编辑,视图,窗口,关于]，aboutTabSelected=true） | PASS |
| FR-002 | spec | UI | 启动→就绪徽标；杀引擎进程→等待自动恢复；移除二进制启动→错误卡→点「重试」 | 就绪显示版本；自动重启 1 次后恢复（restarts 递增、PID 变化）；缺失时明确错误+重试，无白屏 | screenshots/FR-002-1-engine-ready.png、FR-002-2-kill-recovery.png、FR-002-3-missing-engine.png、SC-002-1-before-kill.png、SC-002-2-after-recovery.png；acceptance-run-log.txt（beforePid=41352→afterPid 变化，recovered=true；retryStillError=true） | PASS |
| FR-002（复用） | spec | 命令 | 预启动 opencode（同一 XDG_STATE_HOME/端口）→ 启动应用 | 复用同一引擎实例（PID/URL 不变） | converge-evidence/audit-r1-all.txt 场景 C（beforePid=afterPid=31136，reused=true；R2 未改动 locate/ensure 路径）；r2-e2e-us1.txt | PASS |
| FR-003 | spec | UI | 设置→引擎：查看版本/兼容；检查更新→安装 2.4.8→观察重启；回滚；清单含 2.9.0 检查；坏哈希安装 | 可用版本/兼容窗口展示；安装后自动重启至 v2.4.8；回滚后重启回 v2.4.3；2.9.0 标「不可安装」+升级客户端提示；坏哈希拒绝且保留旧版本 | screenshots/FR-003-1-engine-section.png、FR-003-2-update-check.png、FR-003-3-update-installed.png、FR-003-4-rollback.png、FR-003-5-incompatible.png、FR-003-6-hash-mismatch.png；acceptance-run-log.txt（安装后 running=2.4.8，回滚后 running=2.4.3，hashMismatch activeBefore/After=2.4.3）；r2-e2e-us2.txt（PID 变化断言）；r2-l2.txt（update-restart：2.4.3→2.4.8→2.4.3） | PASS |
| FR-003（安全） | spec | 命令 | L2：HTTPS/localhost 例外、SHA256 校验、清单 schema、未完成下载清理 | 非 HTTPS 拒绝（localhost 例外）；哈希不符拒绝；tmp 清理 | r2-l2.txt（engine-update 3 用例）；r2-unit-targeted.txt（manifest 校验） | PASS |
| FR-004 | spec | UI | 设置→引擎→外部 server：填 URL/用户名/口令→测试连接→保存并切换；观察更新入口；填非 opencode 服务与 9.9.9；切回内置 | 真实引擎 Basic 连接成功；切换后不再使用内置引擎；更新/回滚灰置+原因；非 opencode/不兼容给出可读原因；切回内置恢复 | screenshots/FR-004-1-external-form.png、FR-004-2-connection-success.png、FR-004-3-external-mode.png、FR-004-4-update-disabled.png、FR-004-5-identity-error.png、FR-004-6-incompatible-error.png、FR-004-7-back-bundled.png；running state external URL=外部引擎；externalGating 三按钮 disabled=true、reasonVisible=true；r2-e2e-us2.txt（场景 8） | PASS |
| FR-004（凭证） | spec | UI/命令 | 查看口令输入（掩码）；读取 settings 视图 | 明文不回显、不回传；hasSecret=true 且无 secretRef | screenshots/FR-004-1-external-form.png（password 掩码）；acceptance-run-log.txt（externalServer.hasSecret=true，无 secretRef 字段）；r2-e2e-us2.txt | PASS |
| FR-019 | spec | UI | 设置→更新：切换更新通道（已禁用/官方）→保存→检查；观察 dev 提示；模拟下载完成事件→点击「立即重启并安装」 | 通道可配置；disabled 提示「更新已禁用」；dev 提示「仅安装包版本支持自动更新」；下载完成出现安装按钮，点击走 update:apply（dev 返回可读错误） | screenshots/FR-019-1-update-settings.png、FR-019-2-update-disabled.png、FR-019-3-app-check-dev.png、FR-019-4-apply-button.png、FR-019-5-apply-dev-error.png；acceptance-run-log.txt（applyDevError=true）；r2-unit-targeted.txt（app-update 18 用例：quitAndInstall(false,true)、disabled/dev 守卫） | PASS（注：真实安装包安装属打包环境；dev 以按钮状态+IPC 单测覆盖，见风险） |
| FR-019（official） | spec | 命令 | `RICCON_UPDATE_URL=<mock>` 启动→official 通道检查；未配置时检查 | 配置后返回可用版本（引擎清单 `<base>/opencode/manifest.json`）；未配置返回可读提示且不联网 | converge-evidence/r2-audit-all.txt 场景 C（available=true，latest=2.4.5）与场景 A（未配置提示）；r2-unit-targeted.txt | PASS |
| FR-020 | spec | UI | 新装 userData 打开隐私页；切换遥测/崩溃开关 | 默认均 false；开关可见、可改并持久化；本地日志说明可见 | screenshots/FR-020-1-privacy-defaults.png、FR-020-2-privacy-toggled.png、SC-005-1-privacy-defaults.png；acceptance-run-log.txt（defaults false/false）；r2-e2e-us3.txt（场景 10） | PASS |
| FR-021（spec-local） | spec | UI | 缺失引擎启动；外部身份/兼容失败；坏哈希安装 | 用户可读中文错误 + 下一步（重试/设置/日志）；不以堆栈为主内容 | screenshots/FR-021-1-error-card.png、FR-002-3-missing-engine.png、FR-004-5-identity-error.png、FR-004-6-incompatible-error.png、FR-003-6-hash-mismatch.png | PASS（长哈希细节见 UX 评审 LOW） |
| FR-022（spec-local） | spec | UI | 启动/失败/更新进度/切换状态观察 | loading/ready/failed/disabled 可见且界面可响应 | screenshots/FR-022-1-ready-state.png、FR-022-2-failure-state.png、FR-022-3-progress-state.png、FR-004-4-update-disabled.png；r2-e2e-us1.txt（starting→ready） | PASS |
| SC-001 | spec | UI | 冷启动：应用 spawn → 工作空间入口可见且引擎非 starting | ≤3s | screenshots/SC-001-1-cold-start.png；acceptance-run-log.txt（coldStartMs=781） | PASS |
| SC-002 | spec | UI/命令 | 杀引擎进程→观察自动重启与界面恢复 | 一次自动重启内恢复，无数据丢失 | screenshots/SC-002-1-before-kill.png、SC-002-2-after-recovery.png、FR-002-2-kill-recovery.png；acceptance-run-log.txt（recovered=true，PID 变化）；r2-e2e-us1.txt 场景 3 | PASS |
| SC-003 | spec | UI | 检查→安装→回滚；坏哈希失败路径 | 正常网络秒级完成（≤2min）；失败不导致不可用（旧版本保留） | screenshots/SC-003-1-update-check.png、SC-003-2-update-installed.png、SC-003-3-rollback.png、FR-003-6-hash-mismatch.png；r2-e2e-us2.txt（场景 6 用时 3.1s）；r2-l2.txt | PASS |
| SC-010 | spec | UI | 设置更新通道（可禁用/可配置）→ 检查更新；全新 userData 检查隐私默认值 | 更新源可配置/禁用；遥测与崩溃上报默认关闭且设置页可见 | screenshots/FR-019-2-update-disabled.png、FR-020-1-privacy-defaults.png、SC-005-1-privacy-defaults.png；acceptance-run-log.txt | PASS |
| SC-004（spec-local） | spec | 命令 | 同 userData 重复启动应用 10 次 | 10/10 聚焦已有窗口，无第二实例 | acceptance-run-log.txt（10/10 exitCode=0、focused=true、windowCount=1）；r2-e2e-us1.txt 场景 2 | PASS |
| SC-005（spec-local） | spec | UI | 全新 userData 检查隐私默认值 | 遥测/崩溃上报均关闭（100% 检查通过） | screenshots/SC-005-1-privacy-defaults.png；acceptance-run-log.txt（false/false）；r2-e2e-us3.txt 场景 10 | PASS |
| SC-006（spec-local） | spec | UI | 有效外部 server 一次连通；不可达/凭据错误/非 opencode/不兼容配置测试 | 有效一次成功；无效 100% 可读失败原因 | screenshots/SC-006-1-external-connect.png、SC-006-2-invalid-reason.png、FR-004-5-identity-error.png、FR-004-6-incompatible-error.png；r2-l2.txt（external-server 4 用例） | PASS |

## 汇总

- FR 覆盖：**全局 6/6**（FR-001~004/019/020）＋ **spec-local 横切 2 项**（FR-021/022：错误可读性/三态响应；**不是** `.sdd` 全局 FR-021/022 终端/分叉）｜ SC 覆盖：**全局 4/4**（SC-001~003/010）＋ **spec-local 3 项**（SC-004~006：单实例/隐私默认/外部 server；**不是** `.sdd` 全局 SC-004~006 工作空间/流式/权限）
- **编号澄清（2026-12-02 交付后）**：001 spec 的 FR-021/022 与 SC-004~006 均为 spec-local，不占全局编号；全局 FR-021/022、SC-004~006 分属后续/002，仍按全局状态。G3 未捕获该编号冲突，已入 L016 与 v2.1.5 规则补丁。
- PASS / FAIL / BLOCKED：23 行 / 0 / 0
- 截图：40 张（`screenshots/`，单图 1280×745，总量 3.4MB；R-E2E-08 预算内）
- 备注：
  - 引擎更新采用 localhost mock 清单 + 可运行假引擎包（2.4.8）验证自动重启与版本切换；生产清单为 HTTPS（L2/单测覆盖）。
  - FR-019 真实安装包安装需打包环境与更新源；本矩阵以「下载完成按钮 + dev 可读提示 + quitAndInstall 单测 + NSIS 安装/启动/卸载 smoke」覆盖，端到端自更新安装属投产 CI（风险记录，不阻断本特性）。
  - 菜单为原生菜单（不在 renderer 截图中），以菜单结构 JSON + 「关于」动作结果截图作为证据。
  - 多用户/错架构/端口占用/锁损坏等边界按 R2 converge 报告 §6 标注（设计路径存在，本机单用户未实测）。
