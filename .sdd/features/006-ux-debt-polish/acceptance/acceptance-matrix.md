# 验收矩阵：006-ux-debt-polish

- 执行 HEAD：a93b8db466ab1d3cd7c7ebe817a5ab86e1e94787（产品/测试 HEAD eed719b；其后仅 `.sdd`）｜环境：真实 Electron 45 + 真实 opencode 引擎 v2.4.3（隔离 userData/XDG/随机端口；models.dev seed）｜日期：2026-12-03
- 执行人：spec-auditor（sessionId 6317ad8e-bcc6-5729-a4e7-5f0c724cee81）
- 证据根：`.sdd/features/006-ux-debt-polish/acceptance/`（审计证据在 `audit/`；builder B2 证据在 `screenshots/` 与根 JSON）
- 二审证据：L5 全套 E2E（13 spec / **53/53 PASS**，5.0m，0 failed/0 did not run）结果见 `l3-evidence.md` §3；审计专用 L5b 驱动 `audit/audit-acceptance.spec.ts`（4/4 passed，原始 JSON 见 `audit/*.json`）

## 1. 功能需求（LOCAL-DEBT-*）

| ID | 来源 | 类型 | 操作步骤（真实用户动作） | 期望结果 | 证据 | 判定 |
|---|---|---|---|---|---|---|
| LOCAL-DEBT-001 | spec | UI | 打开会话 → 切换模型 → 切换 Agent | 消息流出现居中提示：两侧 1px 细线（--ric-divider）、次要色 12px 文本、不换行；1280/1024/960 无溢出 | `audit/screenshots/LOCAL-DEBT-001-notice-1280.png`、`-1024.png`、`-960.png`；`audit/notice-visual.json`（display=flex/justify=center/2×1px/rgb(239,239,241)/12px rgb(95,96,102)/nowrap；3 视口 pageScrollWidth≤视口） | PASS |
| LOCAL-DEBT-002 | spec | UI | 会话已选模型，重新挂载 ChatPane（目录未返回首帧）→ 目录返回 | 未返回态显示 `echo`（无 provider 前缀/无占位/无 `::`）；返回后显示 `Echo` | `audit/selector-two-states.json`（MutationObserver 原始采样：`echo` → 19ms 后 `Echo`；无 `::`）；`audit/screenshots/LOCAL-DEBT-002-loaded-1024.png`（加载完成态）；L1 `model-select.test.tsx` 两态断言（空目录回退/已加载） | PASS |
| LOCAL-DEBT-003 | spec | UI | 设置 → 模型页查看说明 | 无「后续提供」过时句；准确描述 Provider 凭证/模型列表/默认模型 | `audit/screenshots/LOCAL-DEBT-003-settings-1280.png`；`audit/toast-merge.json.sectionHint`（含「Provider 凭证、模型列表与默认模型均在此页管理」，不含「后续提供」）；L1 `settings-modal.test.tsx` | PASS |
| LOCAL-DEBT-004 | spec | UI | 设置 → 模型 → OpenAI「添加 Key」保存一次 → 立即再次保存同文案 | 同文案提示仅 1 条（固定 key `ric-credentials-saved`）；不同文案互不吞没 | `audit/screenshots/LOCAL-DEBT-004-toast-merge-1280.png`（单条 toast + 两条凭证）；`audit/toast-merge.json`（第二次保存距首条 toast 出现 648ms；`.ant-message-notice` 计数=1）；L1 `models-section.test.tsx`（helper 固定 key + 其它文案独立源契约） | PASS |
| LOCAL-DEBT-005 | spec | UI | 1024 展开文件面板 → 打开文本预览 → 读取 header title；1280/1920 对照 | 1024（容器<560）meta 隐藏，header title=`体积 · 修改时间`；≥560px 显示（见备注 O1） | `audit/screenshots/LOCAL-DEBT-005-preview-title-1024.png`；`audit/preview-audit.json`（title=`60 B · 修改于 …`；narrowMetaHidden=true）；`audit/preview-wide-probe.json`（1280/1920 容器=560 → meta 隐藏；forced 700 → 可见）；L1 `file-preview.test.tsx` title 有/无 | PASS（备注 O1，LOW） |
| LOCAL-DEBT-006 | spec | UI | 1024 文件面板 → 打开 image.png | 32×32 不透明彩色 fixture 可辨识；既有 `naturalWidth>0` 断言保留 | `audit/screenshots/LOCAL-DEBT-006-image-1024.png`（双色块可辨）；`audit/preview-audit.json`（naturalWidth/Height=32）；builder `preview-title.json`；`file-panel.spec.ts` 006 用例（naturalWidth>0 保留 + 32×32 尺寸契约） | PASS |

## 2. 成功标准（SC-*）

| ID | 来源 | 类型 | 操作步骤 | 期望结果 | 证据 | 判定 |
|---|---|---|---|---|---|---|
| SC-001 | spec | UI | 1280/1024 切换模型；1024/960 复测 | 居中 + 两侧细线；0 溢出/重叠；文本对比度 ≥4.5:1 | `audit/notice-visual.json`（三视口 textRatio=6.2657、0 对比度违规、scrollWidth 1024=1024/960 无溢出）；截图同上 | PASS |
| SC-002 | spec | UI | 目录未返回首帧 → 返回 | 未加载态不含「::」；加载态展示名；两态有自动化断言 | `audit/selector-two-states.json`（samples + assertions 全 true）；L1 `model-select.test.tsx` 2 用例 | PASS |
| SC-003 | spec | UI | 设置-模型页文案；连续两次保存凭证 | 0 处过时表述；同文案提示 = 1 条 | `audit/toast-merge.json`（staleCopyAbsent=true、sameCopyNoticeCountAfterSecondSave=1、648ms 合并窗口有效）；`LOCAL-DEBT-003-settings-1280.png` | PASS |
| SC-004 | spec | UI | 1024 展开面板读取 title；打开图片 | title 含体积与修改时间；fixture 可辨识且既有断言全绿 | `audit/preview-audit.json`；`audit/screenshots/LOCAL-DEBT-005-preview-title-1024.png`、`LOCAL-DEBT-006-image-1024.png`；L5 套件 file-panel 通过 | PASS |
| SC-005 | spec | 命令 | `git diff` 历史证据路径；核对关闭项无任务；checklists 未触碰 | 003/004（及 005）历史证据 0 改动；6 关闭项有理由且无对应任务 | `audit/SC-005-history-diff.txt`（diff 输出为空；spec/plan/contracts/checklists 未改；main/preload/shared 0 改动；任务仅 T001–T009）；spec §明确关闭项 + design-decisions §三 | PASS |

## 3. 用户故事验收场景（US1–US3）

| ID | 来源 | 类型 | 操作步骤 | 期望结果 | 证据 | 判定 |
|---|---|---|---|---|---|---|
| US1-AC1 | spec | UI | 切换模型/Agent | 居中提示 + 两侧 1px 线 + 次要色小号文字，不换行溢出 | 同 LOCAL-DEBT-001 | PASS |
| US1-AC2 | spec | UI | 目录未返回时查看 Composer | 显示模型 id 回退，无 `providerID::id`、无占位/骨架 | 同 LOCAL-DEBT-002 | PASS |
| US1-AC3 | spec | UI | 目录加载后再次查看 | 展示名且可正常切换 | `audit/selector-two-states.json`（loaded=Echo）；切换流程（notice 用例）真实完成 | PASS |
| US1-AC4 | spec | UI | 1024/960 查看提示 | 不溢出、不与其它元素重叠 | `audit/notice-visual.json`（pageScrollWidth≤视口；boundingBox 在视口内） | PASS |
| US2-AC1 | spec | UI | 设置-模型页查看说明 | 无「后续提供」式表述，准确描述当前能力 | 同 LOCAL-DEBT-003 | PASS |
| US2-AC2 | spec | UI | 连续保存两条凭证 | 同文案提示仅 1 条 | 同 LOCAL-DEBT-004 | PASS |
| US3-AC1 | spec | UI | 1024 悬停预览头；宽档对照 | 1024 原生 title 含体积/修改时间；≥560px meta 显示（备注 O1） | 同 LOCAL-DEBT-005 | PASS（备注 O1，LOW） |
| US3-AC2 | spec | UI | 打开图片预览 | 可辨识（非 1×1），既有尺寸断言成立 | 同 LOCAL-DEBT-006 | PASS |
| US3-AC3 | spec | UI | 1280 常规预览 | 布局与信息展示与 005 基线一致（无回归） | `audit/preview-wide-probe.json`（1280 容器 560、meta 隐藏 = 005 基线）；`audit/screenshots/LOCAL-DEBT-005-preview-meta-1280.png` 未生成（因 meta 隐藏，见 O1） | PASS（备注 O1） |

## 4. 关闭项（6 项，无任务）

| 源 | 关闭项 | 理由 | 代码/证据核对 | 判定 |
|---|---|---|---|---|
| 003#1/#3 | 头部徽标重叠/无间距 | 005 T008 移除 ChatHeader，问题不存在 | `git grep ChatHeader` 仅注释；ChatPane 无该组件 | CLOSED（PASS） |
| 003#6 | 冷启动提示回退 id | 设计允许回退（SwitchNotice target 取引擎消息文本）；跨层缓存收益低 | `SwitchNotice.tsx:16-37`；data-model 视图状态 2 | CLOSED（PASS） |
| 004#1 | 双复制按钮同图标 | 005 Q6 单复制路径（相对路径仅右键菜单） | `FilePreview.tsx:21-24,270-280`；`FileContextMenu.tsx:10-49` | CLOSED（PASS） |
| 004#3 | 长 MIME 省略 | MIME 移至正文 details 且 `word-break: break-all` | `FilePreview.tsx:166-173`；`styles.css:2572-2578` | CLOSED（PASS） |
| 004#5 | 截图 tooltip 入镜 | 历史证据流程项；005 起截图流程已移开鼠标 | design-decisions §三；006 T009/audit helper 均 mouse.move+blur | CLOSED（PASS） |

## 5. 引用全局 FR（仅引用，状态不变）

| ID | 来源 | 类型 | 核对 | 证据 | 判定 |
|---|---|---|---|---|---|
| FR-014/015/016/017/037 | spec §受影响既有全局契约 | 命令 | 本特性仅修复展示层质量，不改变契约/状态；无 IPC/main/shared 变更 | `audit/SC-005-history-diff.txt` §4（0 改动）；spec 仅引用 | PASS（REF，无新增验收义务） |

## 6. 边缘与边界

| 边缘 | 操作/证据 | 结果 | 判定 |
|---|---|---|---|
| 模型目录加载失败/为空 | L1 `model-select.test.tsx` 空目录回退；真实 Electron 首帧采样 | 显示 id 回退，无 `::`、无报错 | PASS |
| 提示文本超长 | builder `switch-notice-1280.png`（超长模型名）；audit 960 | 居中、不换行、无横向溢出 | PASS |
| 连续保存不同文案 | L1 `models-section.test.tsx`（savedExternal/setDefaultSuccess 无 key）；真实 Electron 同窗探针未捕获（时序） | 不同文案互不吞没（L1 源契约） | PASS（L1；真实探针未观测，见 ux-review） |
| 旧 1×1 历史截图 | 历史证据 0 改动（SC-005）；新 fixture 断言通过 | 未重拍历史；既有断言保留 | PASS |
| <560 / ≥560 meta | `preview-wide-probe.json`：1024 容器 384（<560）隐藏；1280/1920 容器 560 隐藏（边界含 560）；forced 700 可见 | ≤560 隐藏策略保持；>560 可见；「≥560」字面条款在 =560 未成立 → O1 | PASS（O1 观察） |
| 目录加载完成后切换不回退 | `selector-two-states.json`（echo→Echo，无 `::`）；切换模型成功（notice 用例） | 无布局跳动/报错（截图无跳动证据） | PASS |

## 汇总

- FR 覆盖：6/6（LOCAL-DEBT-001..006，空行 0）｜SC 覆盖：5/5（SC-001..005，空行 0）
- PASS / FAIL / BLOCKED：**LOCAL-DEBT 6/6 PASS、SC 5/5 PASS、US AC 9/9 PASS、关闭项 5/5 CLOSED、引用 FR 1/1 PASS；合计 FAIL 0 / BLOCKED 0**
- 截图：审计 8 张 + builder 5 张 = 13 张（≤100）；合计 770,241 B（≤20MB）；宽度 960/1024/1280（≤1280；无 1920 例外）
- 备注：**O1（LOW，规格措辞）**——`LOCAL-DEBT-005/C5` 的「≥560px 照常显示」在容器恰为 560px（1280/1920 实测）时因 `@container (max-width:560px)` 含等号而隐藏；>560 forced 可见。该行为与用户批准的 Q3-A「保留 max-width:560px」及 005 基线一致，故未追加实现任务；**待 spec-lead 裁决**：(a) 澄清条款为「>560px」（保持基线，文档变更）或 (b) 断点排他化使 560px 显示（产品变更 → 重跑 L3/L4/L5）。证据 `audit/preview-wide-probe.json`。
- L5 全套 E2E：13 spec / **53/53 PASS**（5.0m；含 file-panel 006 用例与 us8 006 T009 证据用例），见 `l3-evidence.md` §3；审计 L5b 驱动 4/4 passed（`audit/audit-acceptance.spec.ts`）。
