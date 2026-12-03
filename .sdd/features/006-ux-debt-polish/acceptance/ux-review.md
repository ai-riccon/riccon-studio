# UX 评审：006-ux-debt-polish

- 执行 HEAD：a93b8db466ab1d3cd7c7ebe817a5ab86e1e94787（产品/测试 HEAD eed719b）
- 评审人：spec-auditor（sessionId 6317ad8e-bcc6-5729-a4e7-5f0c724cee81）
- 截图：13 张（审计 8 + builder 5），宽度 960/1024/1280（≤1280），合计 770,241 B（≤20MB）
- 方法：逐张 Read 截图 + computed style/对比度原始值（`audit/notice-visual.json` 等）；重点评审 006 变更面（切换提示/选择器/设置文案/凭证提示/预览头/图片 fixture）

## 评审范围

| 截图 | 场景 | 视口 |
|---|---|---|
| audit/LOCAL-DEBT-001-notice-1280.png | 切换提示（模型，1280） | 1280×800 |
| audit/LOCAL-DEBT-001-notice-1024.png | 切换提示（模型，1024） | 1024×768 |
| audit/LOCAL-DEBT-001-notice-960.png | 切换提示（模型，960） | 960×720 |
| audit/LOCAL-DEBT-002-loaded-1024.png | 选择器加载完成态（Echo） | 1024×768 |
| audit/LOCAL-DEBT-003-settings-1280.png | 设置-模型页说明 | 1280×800 |
| audit/LOCAL-DEBT-004-toast-merge-1280.png | 连续保存凭证后单条提示 | 1280×800 |
| audit/LOCAL-DEBT-005-preview-title-1024.png | 1024 预览头（meta 隐藏，title 承载） | 1024×768 |
| audit/LOCAL-DEBT-006-image-1024.png | 32×32 彩色图片预览 | 1024×768 |
| screenshots/switch-notice-1280.png（builder） | 切换提示（超长模型名） | 1280×800 |
| screenshots/switch-notice-1024.png（builder） | 切换提示（1024） | 1024×768 |
| screenshots/settings-models-1280.png（builder） | 设置-模型页说明（同 audit） | 1280×800 |
| screenshots/preview-header-1024.png（builder） | 1024 预览头（无模型空态并存） | 1024×768 |
| screenshots/image-preview-32x32-1024.png（builder） | 32×32 图片预览 | 1024×768 |

## A. 视觉层级与布局

- [x] 切换提示为单行居中、两侧细线收束（960 与超长模型名截图最清晰）；文本 12px 次要色，层级低于消息正文，符合「系统提示」语义。
- [x] 提示行不改变既有消息间距（仅新增选择器；代码 diff 证实）；1280/1024/960 均无横向溢出（pageScrollWidth≤视口）。
- [x] 设置-模型页层级与 005 基线一致（左侧导航 + 区块卡片）；说明文字密度较高但与基线一致，无重叠/截断。
- [x] 1024 文件预览头在窄列隐藏 meta 后，面包屑与 4 个动作图标仍对齐；无换行/重叠。
- [x] 32×32 图片居中显示（自然尺寸，视觉小而可辨），符合「证据可辨识」目标。

## B. 组件与交互一致性

- [x] 凭证保存为破坏性小操作：对话框有取消/保存，保存后单条成功提示；连续保存同文案不叠加（真实 Electron 648ms 窗口内计数 1）。
- [x] 设置页危险操作（删除凭证）沿用既有确认弹窗（003 基线）；本特性未改动。
- [x] 切换提示复用系统消息渲染路径（role=note，data-testid 保持），与既有消息类型一致。
- [x] 文件预览刷新/复制/外部打开/关闭动作与 005 基线一致；单复制路径（绝对路径）保持。

## C. 状态覆盖

- [x] loading 态：选择器目录未返回首帧显示 id 回退（`echo`，无 `::`），返回后自动切展示名（`Echo`，19ms 帧差）；L1 两态稳定覆盖。
- [x] empty 态：builder 1024 文件面板截图出现「没有可用模型…」引导（测试环境无默认模型），引导可操作（「打开设置→模型」链接），非 006 变更面。
- [x] error 态：本特性未新增错误路径；凭证保存失败沿用既有 dialogError（003 基线）。
- [x] success 态：凭证保存单条 toast（截图）；切换提示常驻消息流。
- [x] disabled 态：模型/Agent 生成中禁用语义未改动；切换控件在截图正常态可见。

## D. 文案与可理解性

- [x] 设置-模型页说明：无「后续提供」；「Provider 凭证、模型列表与默认模型均在此页管理」与页面实际能力一致。
- [x] 切换提示文案「已切换模型至 <name>」/「已切换 Agent 至」沿用既有前缀；超长名称不换行溢出。
- [x] 凭证提示「凭证已保存并激活」与凭证行「已激活」状态一致；无技术黑话外泄（密钥不回显，截图/正文均无 key）。

## E. 可访问性基础

- [x] 切换提示文本对比度 6.27:1（≥4.5:1），三视口一致；root=switch-notice 全量 AA 扫描 0 违规。
- [x] 提示保留 role=note；两侧细线 aria-hidden（装饰不干扰读屏）。
- [x] 选择器/表单控件沿用 AntD 标签与 aria-label（L1/既有 E2E 覆盖）；截图未见焦点丢失或不可读状态。
- [x] 细线颜色 `--ric-divider` (#efeff1) 在白底上对比度约 1.1:1——属既有分隔线 token（与 005 全站一致），非文本信息载体，不构成 AA 问题；视觉上为轻微 hairline，在 960/超长名称截图中可辨。

## F. 性能感知

- [x] 本特性不新增请求/定时器/轮询（代码 diff 证实）；切换提示/选择器为既有渲染路径的样式/标签调整。
- [x] 目录加载后选择器从 `echo` 切换到 `Echo` 未见布局跳动（同尺寸 Select，文本变化）；截图为完成态。
- [x] 设置页/文件预览打开无明显迟滞（audit 用例总耗时 3.5–35s 含引擎启动与凭证保存；无长时间卡顿观察）。

## 问题清单

| # | severity | 维度 | 问题 | 证据 | 建议 |
|---|---|---|---|---|---|
| O1 | LOW（规格措辞，非视觉缺陷） | 验收口径 | `LOCAL-DEBT-005`/C5「≥560px meta 照常显示」在容器恰为 560px（1280/1920 实测容器均 560）时因 `@container (max-width:560px)` 含等号而隐藏；仅 >560（forced 700）可见。该行为与用户批准 Q3-A「保留 max-width:560px」及 005 基线（files-1280/1920 亦隐藏）一致 | `audit/preview-wide-probe.json`；`audit/preview-audit.json`；005 `acceptance/screenshots/files-1280.png`、`files-1920.png` | **待 spec-lead 裁决**：(a) 澄清条款为「>560px」（保持基线，文档变更）或 (b) 断点排他化使 560px 显示（产品变更 → 重跑 L3/L4/L5）；auditor 不代裁 |
| O2 | 观察（不记问题） | C 状态 | builder `preview-header-1024.png` 左下出现「没有可用模型」引导（该用例未注入默认模型，属隔离测试空态） | `screenshots/preview-header-1024.png` | 无需处置；审计用例已注入默认模型，证据不受影响 |
| O3 | 观察（不记问题） | E 可访问性 | 切换提示细线为 #efeff1 hairline，白底近乎不可见；与 005 分隔线 token 一致，文本对比度由文本承担 | `audit/LOCAL-DEBT-001-notice-960.png`；`notice-visual.json` | 保持；如未来追求更强分隔感，可评估 divider 对比度（非本特性范围） |

## 汇总

- CRITICAL 0 / HIGH 0 / MEDIUM 0 / LOW 1（O1，规格措辞；非视觉缺陷，不阻断）
- 观察（不计问题）：O2、O3
- 阻断判定：无 CRITICAL/HIGH → 不阻断门③；O1 建议 lead 在门③前澄清规格表述（不改代码）
- PII：13 张截图均为隔离 XDG/userData 与临时工作空间（`riccon-e2e-workspace-*`）；无 home 路径/用户名/真实邮箱/明文密钥/真实账户凭证；截图前移开鼠标（无 tooltip 入镜）；凭证测试使用无害值且零回显。
