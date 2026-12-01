# converge 审计报告：001-desktop-shell（R1）

- 审计会话：spec-auditor 委派会话（源会话 c11359a9-338e-4e8e-b858-5a3a60ed20d7；本会话 id 未暴露），轮次 R1（新开）
- 执行 HEAD：`cdd3c4459776e8b7f8173fb044108f2bcb637693`（开工记录；结束时复核一致：是）
- 分支：`001-desktop-shell`
- 任务范围：converge 行为审计（E2E 验收与终局 L3 按规则推迟至 Converged 后的最终 HEAD）

## 1. converge 结果

- skill 真实执行：**是**（Skill 工具 `speckit-converge` 调用成功；`check-prerequisites.ps1 -Json -RequireSpec -RequireTasks -IncludeTasks` 以 `SPECIFY_FEATURE_DIRECTORY=specs/001-desktop-shell`、`SPECIFY_FEATURE_NO_PERSIST=1` 钉住 → `FEATURE_DIR=D:\Development\riccon-studio\specs\001-desktop-shell`；`.specify/extensions.yml` 的 `hooks: {}` → no-op）
- skill-runs 记录：`.sdd/state/skill-runs/001-desktop-shell.md` 第 19 行
- 终态：**Tasks appended（9 项：T036–T044，`## Phase 7: Convergence`）**
  - tasks.md append-only 证据：`git diff --numstat` = `12 0`（12 insertions / 0 deletions）；原 35 行逐字节未变；追加前 sha256 `cc5172773100e20d7fc155b614b526314284fc45ed4a23878517a52a07bcb7be`，追加后 `d6a161eda50636cbda46bf094f910e692e6386c6389aedf7317ecd58604b39e1`
- 行为复核摘要（**实测**，非勾选推断）：
  - 满足：单实例 10/10（SC-004）；冷启动 767ms ≤3s（SC-001）；杀引擎后自动重启 1 次并恢复（SC-002）；已运行引擎复用（PID 前后一致）；SHA256+HTTPS 清单/下载；N-1 回滚元数据；外部 server Basic 连通与切换；隐私默认 false；缺二进制错误卡+重试；模式切换 loading。
  - 未满足/部分满足：应用菜单缺“关于”（F1）；安装/回滚不重启引擎、运行版本不刷新（F2）；external 模式更新入口未灰置且 `update:check` 可用（F3）；客户端更新缺安装步骤（F4）；连通测试不校验服务身份/版本（F5）；official 占位源不可用（F6）；NSIS 安装包未验证（F7）；external 切换无进行中更新守卫（F8）；安装前无磁盘空间预检（F9）。

### 发现明细

| # | severity | gap type | 发现 | 证据（文件:行 / 命令输出） | 追加任务 |
|---|---|---|---|---|---|
| F1 | HIGH | partial | 应用默认菜单仅 File/Edit/View/Window，无“关于”；关于页仅存在于设置抽屉 | 实测 `Menu.getApplicationMenu().items` = [File, Edit, View, Window]；`apps/desktop/src/main/index.ts:80`（autoHideMenuBar，无 Menu.setApplicationMenu）；`src/renderer/settings/SettingsDrawer.tsx:23`（关于页签） | T036 |
| F2 | HIGH | partial | 引擎更新安装/回滚后不重启引擎：`activeVersion=2.4.8` 但运行 version=2.4.3、PID/URL 不变；回滚仅改元数据 | audit-r1-all.txt 场景 A：beforeInstallPid=afterInstallPid=36048，state.version 恒为 2.4.3；`src/main/ipc/update.ts:222`（void install，无重启接线）、`:245`（回滚返回当前状态）；`src/renderer/settings/EngineSection.tsx:249-250`（done 仅 refresh） | T037 |
| F3 | HIGH | partial | external 模式“检查更新”可点、`update:check` 返回 available=true，且无灰置原因说明；仅 install/rollback 后端拒绝 | audit-r1-all.txt 场景 B：`uiButtons.checkEnabled=true`、`checkInExternalMode.available=true`、`externalModeReasonVisible=false`；`EngineSection.tsx:317-337`；`src/main/ipc/update.ts:139-156`（check 无 external 守卫） | T038 |
| F4 | HIGH | partial | 客户端更新只下载不安装：`installUpdate()` 仅 `downloadUpdate()`；`autoInstallOnAppQuit=false` 且无 `quitAndInstall`，UI “重启后安装”不成立 | `src/main/updater/app-update.ts:152`（autoInstallOnAppQuit=false）、`:182-204`（installUpdate 仅 download）；接口无 quitAndInstall（`:24-31`）；B7 批次报告偏差/风险 3 自述 | T039 |
| F5 | HIGH | partial | 外部 server 连通测试不校验 opencode 服务身份与版本兼容：非 opencode 200 → ok:true；version=9.9.9 → ok:true | audit-r1-all.txt 场景 A：`testConnectionNonOpencode={ok:true}`、`testConnectionIncompatible={ok:true,version:"9.9.9"}`；`src/main/engine/external.ts:137-155` | T040 |
| F6 | MEDIUM | partial | official 通道为占位 URL（updates.riccon.example），app-update.yml 未配置；默认 official 检查失败 | audit-r1-all.txt 场景 A：`officialCheck=UPDATE_CHECK_FAILED/拉取清单失败: fetch failed`；`src/main/ipc/update.ts:36-37`；`src/main/updater/app-update.ts:22,163-164`；`electron-builder.yml` publish:null | T041 |
| F7 | MEDIUM | partial | T035 描述“win nsis 打包”，实际 pack-smoke 使用 `--win --dir`（仅免安装目录），NSIS 安装包未构建/验证 | `scripts/pack-smoke.mjs:226-227`；B8 报告风险 2 自述 | T042 |
| F8 | LOW | missing | 切换 external 模式前不检查未完成引擎更新任务（data-model 校验规则未实现） | `data-model.md:27`；`src/main/ipc/engine.ts:123-180`（setMode 无进行中安装检查） | T043 |
| F9 | LOW | missing | 引擎更新安装前无磁盘可用空间校验与提示（spec Edge Case） | `src/main/updater/engine-update.ts:301-320`（下载/校验/安装流程无空间预检） | T044 |

## 2. FR / SC 行为核查（实测）

| 项 | 结论 | 证据 |
|---|---|---|
| FR-001 单窗口/单实例/菜单/入口 | 部分（菜单缺关于 → F1） | E2E US1 场景 2：10/10、窗口数=1；audit A：工作空间入口可见、菜单标签 [File,Edit,View,Window] |
| FR-002 引擎启动/探活/重试/复用/自动重启 | 满足 | E2E US1 场景 1/3；audit C：复用 PID 31136 前后一致；L2 engine-lifecycle 12s 内 ready→kill→自动恢复→无残留 |
| FR-003 版本谓词/检查/安装/回退/回滚/SHA/HTTPS | 部分（安装后不重启 → F2；official 占位 → F6） | L2 engine-update：安装/回滚/SHA256 不符拒绝；audit A：install accepted、activeVersion 2.4.8、运行时仍 2.4.3 |
| FR-004 外部 server/凭证/更新禁用/掩码 | 部分（未灰置 → F3；身份/兼容 → F5） | L2 external-server：Basic 连通/不可达原因/先测后停；audit B：external 模式不启动内置引擎、凭证仅 hasSecret；E2E B8 断言 secretRef 不出现 |
| FR-019 客户端更新可控 | 部分（缺安装 → F4；official → F6） | E2E US3 场景 9：disabled 0 请求、dev 降级不联网；单测 app-update：disabled/dev/feed；代码路径见 F4 |
| FR-020 隐私基线 | 满足 | audit A 默认值 false；E2E US3 场景 10：默认 false、开关持久化、可撤销；单测 privacy |
| FR-021 可读错误+下一步 | 满足 | E2E US1 场景 4：错误卡文案+重试按钮；RError.action 映射 |
| FR-022 三态可响应 | 满足 | UI loading/ready/failed/starting 分支；E2E 首启与失败态 |
| SC-001 首启 ≤3s | 满足 | E2E 775ms；audit A 767ms（spawn→入口+就绪） |
| SC-002 崩溃一次操作恢复 | 满足 | E2E US1 场景 3：kill→自动重启 1 次→ready（restarts=1，新 PID） |
| SC-003 更新/回滚 ≤2min、失败保旧 | 满足（F2 影响“版本生效”语义） | audit A：install+rollback 秒级；L2：哈希失败 activeVersion 不变 |
| SC-004 单实例 10/10 | 满足 | E2E US1 场景 2：10/10 聚焦、无第二实例 |
| SC-005 隐私默认关闭 | 满足 | audit A + E2E US3 场景 10 |
| SC-006 外部连通/无效可读原因 | 部分（非 opencode/不兼容误判成功 → F5） | L2 有效/不可达；audit A 非 opencode 与 9.9.9 均 ok:true |

边界项：磁盘空间预检缺失（F9）；断网/校验失败保旧=满足（L2）；哈希不符=满足；多用户隔离=按用户 userData 设计（本机单用户未实测，推断）；错架构=启动报错路径存在（未构造实测）；单实例锁损坏恢复=Electron 内置锁（未实测）；启动超时/端口占用=20s 超时+重试 2 次代码路径（L1 覆盖，未实测端口占用）；外部非 opencode=未覆盖（F5）。

## 3. 终局全量回归 / E2E 验收（本轮不执行）

- 终局 L3（`npm run test:unit` + `npm run test:integration`）与 L5 全量 E2E **未执行**：硬规则要求仅在一次 Converged 后的最终 HEAD 执行一次；本轮 Tasks appended，修复将改变 HEAD，提前执行会造成证据失效。本轮仅执行 converge 行为审计所需的 L2 定向（12 passed + 1 skipped）与 E2E 定向（US1 4/4、US3 3/3），原始输出见证据路径。
- acceptance 矩阵/截图/ux-review **未执行**：规则为仅 Converged 后执行；当前判定为 Diverged（Tasks appended）。

## 4. 证据路径

- 本报告：`.sdd/features/001-desktop-shell/converge-report.md`
- 行为审计原始输出：
  - `.sdd/features/001-desktop-shell/converge-evidence/audit-r1-all.txt`（真实 Electron + 真实引擎 + 本地 mock 清单；场景 A/B/C/D 全部 JSON）
  - `.sdd/features/001-desktop-shell/converge-evidence/l2-r1.txt`（L2：12 passed + 1 skipped，4 files）
  - `.sdd/features/001-desktop-shell/converge-evidence/e2e-us1-r1.txt`（US1 4/4；SC-001 775ms）
  - `.sdd/features/001-desktop-shell/converge-evidence/e2e-us3-r1.txt`（US3 3/3）
- 构建：`npm run build -w apps/desktop` PASS（electron-vite 三进程产物）。

## 5. 35 任务勾选核验

- 勾选状态视为声明、不作为证据：逐项核对 tasks.md 引用文件均存在（T001–T035），行为核验见 §1/§2。
- 唯一任务口径偏差：T035 文本“win nsis 打包” vs 实际 `--win --dir`（F7/T042）。
- 其余任务与实现范围一致（35/35 文件与接线存在）。

## 6. risk_watch 逐项结论

1. **引擎安装/回滚后未自动重启**：**差距成立**（实测 F2；US2/AC2 明确“应用重启引擎后版本号更新”）。→ T037
2. **official 更新源占位 / 仅 mirror 可用**：**差距成立**（实测 official 检查 fetch failed；mirror 可用）。→ T041（MEDIUM，投产前必须真实源）
3. **settings patch 作用域校验（加载不重验 sourceUrl）**：**安全语义未受损**。实测：直写 settings.json 的 `http://example.com/` 可加载，但 `update:check` 被清单层拒绝（“远程 URL 必须为 HTTPS”）；下载层同样 `assertAllowedRemoteUrl`。属“加载宽容 + 使用层强制”的设计取舍，记为观察项，不追加任务。
4. **external 模式无持续健康监控**：**实测成立**（杀掉外部 server 6.5s 后 state 仍 ready）。但 001 spec/SC 无持续监控要求（连接状态/重连属 FR-018/002 特性）；记为 002 风险，不追加任务。
5. **mac/linux 未打包、NSIS 未验证、默认图标、672MB**：mac/linux 与图标为投产项（NFR-006 明确投产必须出包；T033 已配置目标）；NSIS 是 T035 口径偏差 → T042；体积与图标记风险，不追加任务。
6. **L2/E2E 依赖 fetch-engine 产物（不入库）**：**属实**（README/quickstart 已记录前置；本机 `resources/engine/win32-x64/opencode.exe` 2.4.3 存在）。环境前置，非代码差距，不追加任务。
7. **单实例焦点断言依赖 Windows 前台语义**：**实测通过**（本机 10/10）；跨平台 CI 需复验，记风险。
8. **npm 11 allowScripts 未执行**：本机 build/pack smoke 已通过（B8 证据 + 本轮 build）；CI 环境需关注，记风险。

## 7. 自检

- 未修改产品/测试/事实源/spec/plan：是（仅 tasks.md 追加 12 行、本报告、evidence、skill-runs）
- 未执行修复：是
- 结论区分实测/推断：是（推断项已标注）
- 未夸大：是（partial/blocked/未执行均明示）
- 残留清理：本仓库引擎进程=0；本仓库 Electron 进程=0；系统 opencode 进程总计 6（=用户既有桌面应用基线 6，未误杀）；审计临时目录已清理。

---

# R2 重新收敛（2026-12-02）

- 审计会话：spec-auditor 委派会话（接续 R1；源会话 c11359a9-338e-4e8e-b858-5a3a60ed20d7），轮次 R2
- 执行 HEAD：`c14720fe4459f9a3a41b65fa9a38c7d88b92c015`（代码 HEAD `011b5ca` + 状态；开工/结束复核一致：是）
- 分支：`001-desktop-shell`
- skill 真实执行：**是**（Skill 工具 `speckit-converge`；check-prerequisites 钉住 `SPECIFY_FEATURE_DIRECTORY=specs/001-desktop-shell` + `NO_PERSIST=1` → ok；`.specify/extensions.yml` `hooks: {}` → no-op；skill-runs 第 22 行）
- 终态：**Converged** — `tasks.md` 逐字节未变（sha256 `7f4a60c477b3cbc808207656d19a6ca0cd0a88e46f4044b77c7e1a5bb3648660`，审计前后一致；未追加 Phase 8）

## R2.1 F1–F9 闭环复核（全部实测）

| 发现 | 复核结论 | 证据 |
|---|---|---|
| F1 菜单缺关于 | **已闭环**：菜单 [文件,编辑,视图,窗口,关于]；点击「关于」→ 设置抽屉「关于」页签选中（应用版本可见） | converge-evidence/r2-audit-all.txt 场景 A；r2-e2e-us3.txt（T036 用例）；screenshots/FR-001-2-menu-about.png、FR-001-3-about-details.png |
| F2 安装/回滚不重启引擎 | **已闭环**：L2 update-restart 实测 2.4.3→2.4.8→2.4.3（真实生命周期+可运行假引擎）；E2E 场景 6 断言运行版本与 PID 变化；lifecycle.restart ready 态缺陷修复后 US1 启动/杀进程恢复回归通过 | r2-l2.txt（update-restart 1 用例）；r2-e2e-us2.txt（场景 6，3.1s）；r2-e2e-us1.txt（场景 1/3）；acceptance-run-log.txt（安装后 running 2.4.8、回滚后 2.4.3） |
| F3 external 更新未灰置 | **已闭环**：三按钮 disabled + 原因 Alert；后端 `update:check` external 返回 available=false + note（不联网） | r2-e2e-us2.txt（场景 8 断言）；acceptance-run-log.txt（externalGating 全部 true）；screenshots/FR-004-4-update-disabled.png |
| F4 客户端更新缺安装步骤 | **已闭环（实现/单测/UI 状态）**：`update:apply` 通道 + `quitAndInstall(false,true)` + 下载完成按钮；dev 下可读提示；单测覆盖下载前拒绝/参数/守卫 | r2-unit-targeted.txt（app-update 18 用例）；acceptance-run-log.txt（applyDevError=true）；screenshots/FR-019-4-apply-button.png、FR-019-5-apply-dev-error.png；packaged 端到端安装属投产 CI（风险） |
| F5 连通测试不校验身份/版本 | **已闭环**：非 opencode 200 → EXTERNAL_UNREACHABLE「目标不是可用的 opencode 服务」；9.9.9 → ENGINE_INCOMPATIBLE；真实 2.4.3 → ok | converge-evidence/r2-audit-all.txt 场景 A；r2-l2.txt（external-server 4 用例）；screenshots/FR-004-5-identity-error.png、FR-004-6-incompatible-error.png |
| F6 official 占位源 | **已闭环**：移除占位常量；`RICCON_UPDATE_URL` 配置时 official 引擎检查 available=true（2.4.5），未配置时返回可读提示且不联网；README 记录 | converge-evidence/r2-audit-all.txt 场景 A/C；r2-unit-targeted.txt（update 19 用例） |
| F7 NSIS 未验证 | **已闭环**：`node scripts/pack-smoke.mjs --nsis` PASS（installer 225.4 MB；静默安装→引擎 2.4.3 就绪→静默卸载→无残留） | converge-evidence/r2-nsis.txt |
| F8 external 切换无更新守卫 | **已闭环**：慢下载安装进行中切换 external → 拒绝（可读原因），模式保持 bundled；安装结束锁释放 | converge-evidence/r2-audit-all.txt 场景 B |
| F9 无磁盘空间预检 | **已闭环**：下载前 statfs 预检（阈值 2GB，可注入）；不足拒绝且旧版本不受影响；探测失败不阻塞 | r2-unit-targeted.txt（engine-update 12 用例含 disk space precheck）；`src/main/updater/engine-update.ts` T044 实现 |

## R2.2 回归抽样（原满足项）

| 项 | 结论 | 证据 |
|---|---|---|
| SC-001 冷启动 ≤3s | PASS（750 / 781ms） | r2-e2e-us1.txt；acceptance-run-log.txt |
| SC-002 杀引擎一次恢复 | PASS（自动重启 1 次、PID 变化） | r2-e2e-us1.txt 场景 3；acceptance-run-log.txt（recovered=true） |
| SC-004 单实例 10/10 | PASS（10/10 exit 0 + focused，窗口数 1） | r2-e2e-us1.txt 场景 2；acceptance-run-log.txt |
| 隐私默认关闭 | PASS（false/false，开关持久化） | r2-e2e-us3.txt 场景 10；acceptance-run-log.txt |
| SHA256/HTTPS、N-1 回滚 | PASS | r2-l2.txt；r2-unit-targeted.txt |
| 引擎复用 | PASS（R1 实测 PID 不变；R2 未改动相关路径） | converge-evidence/audit-r1-all.txt 场景 C |

## R2.3 E2E 验收

- acceptance-matrix：**FR 8/8、SC 6/6，PASS 22 / FAIL 0 / BLOCKED 0**（`acceptance/acceptance-matrix.md`）
- 截图：40 张（`acceptance/screenshots/`，1280×745，3.4MB，预算内）；运行日志 `acceptance/acceptance-run-log.txt`
- UX 评审：CRITICAL 0 / HIGH 0 / MEDIUM 1 / LOW 7（`acceptance/ux-review.md`）；**不阻断门③**
- 验收环境：真实 Electron + 真实 opencode 2.4.3；引擎更新用 localhost mock 清单 + 可运行假引擎 2.4.8（E2E 口径）

## R2.4 终局全量回归（交付 HEAD `0c73deb`）

- 执行 HEAD：`0c73deb86ef532e35c727f126a70f107954a89c9`（验收证据提交后；代码 HEAD `011b5ca`）
- L0：`npm run typecheck` + `npm run lint` → PASS（exit 0/0）
- L3：`npm run test:unit` **179/179（19 files）** + `npm run test:integration` **13 passed / 1 skipped（5 files）**
  - skip = `describe.skipIf(hasEngineBinary)` 的「缺二进制守护」用例（二进制存在时跳过），非失败/非伪造
- L5：`npm run test:e2e` **13/13 passed（34.5s）**；SC-001 859ms
- L4：`node scripts/pack-smoke.mjs`（--dir）**PASS**（672.1MB，引擎 2.4.3 就绪，无残留）；`node scripts/pack-smoke.mjs --nsis` **PASS**（installer 225.4MB，安装→就绪→卸载→无残留）
- flake：无（终局一次通过，无需复跑）；资源清理：repo 引擎=0、打包产物进程=0、系统 opencode=6（基线未变）
- 原始输出：`.sdd/features/001-desktop-shell/l3-raw/*.txt`；汇总：`.sdd/features/001-desktop-shell/l3-evidence.md`

## R2.5 观察项 / 风险（不追加任务）

1. **contracts/ipc-contract.md 文档滞后**：未列 `update:apply` 通道与 `app:navigateSettings` 事件（shared 类型与契约测试均已同步，契约文档为 spec-kit 产物、属 lead 写入边界）→ 建议 lead 在门③前同步该文档（不阻塞 Converged）。
2. **quitAndInstall 立即退出**：`update:apply` 响应可能来不及回传；UI 以「应用将退出并安装」明示；dev 下验证按钮与可读错误，打包端到端安装属投产 CI（B10 风险 4）。
3. **official 源仅环境变量**（`RICCON_UPDATE_URL`，无 UI 入口）：经审计确认可用且有未配置提示；企业部署需注入环境变量（README 记录）。
4. **NSIS 未签名**：electron-builder 日志「no code signing certificate configured」；投产需签名（SmartScreen）。
5. **假引擎 fixture 仅 Windows**（PowerShell Add-Type）；L2/E2E 目标平台为 Windows，mac/linux CI 需等价 fixture。
6. **external 身份校验对代理改写敏感**：`/api/info` 需含 version+pid 且 2.4.x；企业代理若改写响应会被判非 opencode（预期安全收紧，建议文档说明）。
7. **external 启动态不重测连通**（沿用 R1 结论）：启动时按持久化设置置 ready，无持续健康监控；属 002/FR-018 范畴。
8. **多用户/错架构/端口占用/锁损坏**：设计路径存在，本机单用户环境未实测（推断项）。

## R2.6 自检

- 未修改产品/测试/事实源/spec/plan：是（仅本报告、acceptance 证据、skill-runs；tasks.md 未变）
- 未执行修复：是
- 结论区分实测/推断：是
- 未夸大：是（dev/打包限制、未实测边界均标注）
- 残留清理：本仓库引擎进程=0；本仓库 Electron 进程=0；系统 opencode 进程总计 6（=用户既有基线，未误杀）；临时目录已清理；NSIS 安装目录已卸载删除
