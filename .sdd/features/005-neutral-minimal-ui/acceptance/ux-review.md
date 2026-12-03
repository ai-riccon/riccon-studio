# UX 评审：005-neutral-minimal-ui（converge R4 终局）

- 评审对象：最终代码 HEAD `5e0a992`（L3/L4/L5 前同一 HEAD）独立重拍的 11 张截图（`acceptance/audit/final/`，`scale:'css'`）
- 对照真源：方案 A 原型截图 `A-home/A-chat/A-files/A-settings`（仓库外 `D:\Development\riccon-design-preview\shots\`，只读，未入库）+ `.sdd/architecture.md` §UI/UX 设计基线 + `specs/005-neutral-minimal-ui/contracts/ui-contract.md`
- 评审方式：逐张读取截图（Read 视觉检查）+ `acceptance-run.json` 度量（宽度/对比度/状态）；不依赖实现者描述
- 结论：**0 CRITICAL / 0 HIGH / 1 MEDIUM / 6 LOW** → 满足 SC-019（0C/0H、MEDIUM ≤5）；MEDIUM/LOW 作为交付后 backlog（不阻断门③）

## 1. 逐页评审

| 页面/截图 | 结论 | 说明 |
|---|---|---|
| home-1280.png | PASS（1 MEDIUM 偏差） | 品牌在侧栏头部、顶栏仅「工作空间」面包屑+面板开关、问候/副标题/4 建议卡/居中 Composer、右栏 40 轨、新建/附件禁用态可读；建议卡为「图标在上 + 标题/描述在下」的纵向布局，原型为「图标居左 + 文本列」——见 M1 |
| chat-1280.png | PASS | 权限卡三决策（拒绝/总是允许/允许一次）、工具卡折叠摘要、流式 Composer 仅停止、排队/插话可见、顶栏「运行中 · 0m00s」胶囊（圆点+柔和底）、会话未读角标、user 气泡右对齐；消息 meta/用量已为 secondary（AA 修复后视觉略深于原型，合理） |
| chat-context-1280.png | PASS | 上下文 320 分区（会话概览/待处理权限/工具活动/附件）；计数与「空闲」chip 可读；「完成」状态深色文字+符号（不只靠颜色）；来源区在滚动下方（真实目录绝对路径为非用户目录，允许入镜） |
| scratch-recent-1280.png | PASS | 侧栏「最近」聚合两条 scratch 会话（乙/甲），切换器「临时空间」显示会话标题（非路径）、面包屑「临时工作空间 / 验收临时乙」；与 FR-040 一致 |
| settings-1280.png | PASS（1 类 LOW 偏差） | 居中模态 1024×640、左导航六项、右单列滚动；Provider 行式：连接方式行仅一个「连接方式」标签 + 方法 Tag（gold「需认证」5.40:1、blue「免认证」5.50:1）、凭证行；与 A-settings 差异见 L3 |
| files-1920.png | PASS | 四栏同时可见（264/776/560/320）；预览头（面包屑/体积/修改时间/刷新/复制/外部打开/关闭）、行号代码区；无溢出 |
| files-1280.png | PASS | 预览 560 + 会话 672 可见且可继续输入；侧栏 48 窄轨含展开入口；状态栏「Markdown · UTF-8 · LF · 只读」 |
| files-overlay-1280.png | PASS | 覆盖式文件树 320 覆盖预览右侧、不遮会话；标题/关闭/搜索/树；Esc 关闭且焦点回触发按钮（`acceptance-run.json overlayFocus`） |
| preview-blocked-960.png | PASS | 960 下预览被拒绝并给出可读提示「窗口过窄，请扩大窗口后再打开预览」；文件面板仍可用、聊天 640 |
| files-1024.png | PASS（1 LOW 观察） | 非预览文件面板（320）+ 聊天 440：T050 修复后提示隐藏、工具栏换行、选择器 330=330 无叠压、控件可点；窄列信息密度较高（见 L6） |
| files-960.png | PASS | 侧栏隐藏 + 文件面板 320 + 聊天 640；无横向溢出 |

## 2. 对照原型的偏差清单

| # | severity | 偏差 | 原型 | 实现 | 判定 |
|---|---|---|---|---|---|
| M1 | **MEDIUM** | 主页建议卡内部布局 | 图标居左、标题与描述为右列（紧凑横向） | 图标在上、标题/描述纵向排列（卡片更高） | 视觉还原偏差；不影响功能（建议卡点击填入/聚焦通过）。列为交付后 backlog |
| L1 | LOW | 顶栏状态胶囊位置 | 紧跟面包屑（面包屑右侧） | 位于顶栏右侧操作区 | 契约仅要求「面包屑+胶囊+面板开关」；不影响交互 |
| L2 | LOW | 主页 Composer 提示/模型 chip | 提示位于 Composer 卡下方；「Riccon Agent · 默认」 | 提示在卡内工具栏右侧；只读模型 chip「引擎默认模型」 | FR-039(e) 明确只读模型 chip；提示位置无契约约束 |
| L3 | LOW | 设置导航/内容文案 | 导航带线性图标 + 底部版本号；内容标题「模型」；Provider 行含「查看模型」 | 无导航图标/版本 footer；标题「Provider 与凭证」；无「查看模型」链接 | FR-038 仅约束六项/单列/行式；信息可达（关于页版本） |
| L4 | LOW | 会话行辅助信息 | 右侧时间/「完成」等状态文案 | 行内仅标题+权限角标（状态由分组/脉冲/胶囊表达） | 002 列表语义保留；无契约要求行内时间 |
| L5 | LOW | 预览态右栏标题 | 「工作区文件」 | 「文件树」 | 契约 ui-contract 使用「文件树」；非预览态仍为「工作区文件」 |
| L6 | LOW | 1024 非预览文件面板下聊天列 440 | 原型无该组合 | 聊天 440（工具栏已适配，无叠压） | 断点外手动状态；已修 T050；信息密度高但可用 |
| — | 备注 | AA 引发的色阶加深 | 原型 gold/绿 Tag 较浅、消息 meta 较浅 | gold→warning-text（5.40）、绿→accent-ink、meta/用量→secondary | **有意偏差**（SC-019/NFR-013 AA）；已目视确认整体观感仍属中性极简 |
| — | 备注 | 禁用模型卡（不可选）文字较低对比 | — | `aria-disabled` 内 tertiary（约 2.75:1） | WCAG 1.4.3 非活动组件豁免；不在 SC-019「正文/次要/占位」口径；保留禁用视觉语义 |

## 3. 维度核对（ux-checklist）

- **视觉层级**：主页标题 26/600、分区标题 11.5 灰、正文 14/1.6、代码 12.5 等宽——层级清晰；设置模态标题/导航/内容分层明确。
- **间距与对齐**：主内容列 720 居中（`messageMax/composerMax=720px`）；四栏边界精确（误差 ≤1px）；无横向溢出（1920/1560/1464/1248/1024/960 实测）。
- **组件一致性**：卡片 14 圆角、Composer 24、模态 16；权限/工具/凭据 Tag 风格统一；按钮主次（primary 深色 / outline / ghost danger）一致。
- **状态覆盖**：loading（骨架/spinner）、empty（侧栏/上下文/设置/文件）、error（引擎错误卡/文件读取错误）、disabled（新建/附件/选择器/禁用模型）、success（完成/已连接）均可见且文案清晰。
- **操作反馈与确认**：权限三决策、删除/移除二次确认、复制/外部打开 toast、不可用入口 title 说明（新建/Sidebar 展开）。
- **导航与返回**：Ec/关闭覆盖树与预览、设置 Esc 关闭且焦点回触发按钮；工作空间切换保持会话可见。
- **文案**：简中一致；临时空间不显示路径；无 Qoder 文案/素材。
- **可访问性基础**：全量文本 AA 扫描（home/chat busy+settled/settings-engine/settings-models/files 1280/1920）**0 违规**；Provider 行含只读行 0 违规；焦点环可见（us7）；键盘 Tab/Esc 通过；单一 dialog；reduced-motion 0ms。
- **性能感知**：布局纯函数 1000 次 1.26ms（均值 0.0013ms ≤16ms）；scratch 聚合 2 目录 12.8ms（≤2s；B8 20 目录基线 724.3ms）；本地引擎就绪与交互无迟滞观感。

## 4. AntD 组件偏差（视觉评审记录）

- AntD Select/Modal/Tag 的字号与内边距经主题 token 收敛；gold/green Tag 文字按 AA 覆盖为深色（LOW，有意）。
- AntD Modal 遮罩/圆角 16 与原型一致；Modal 关闭动画期间背景文字不可交互（非活动组件）。
- AntD `Typography.Text type="secondary"` 统一为 `colorTextDescription=--ric-text-secondary`（5.9:1 级）。
- 结论：无 CRITICAL/HIGH；MEDIUM 1 项（M1）与 LOW 6 项作为 backlog 记录，交付不阻断。

---

# 迭代 UX 评审段（2026-12-03 UX backlog；converge-iteration-R2 终局）

- 评审对象：B15 修复后迭代截图 7 张（`acceptance/iteration/`，committed HEAD `1135a2d`；L5 前独立校验 sha256/尺寸 **7/7**）+ 独立 R2 探针 `acceptance/audit/iteration-final/iteration-r2-probe.json`；评审方式为逐张读取截图 + 计算样式/几何实测。
- 对照真源：方案 A 原型（仓库外只读）+ `contracts/ui-contract.md` §6 + `.sdd` FR-036(c)/037(h)/038(b)/039(a)(e)(f)。
- **结论：0 CRITICAL / 0 HIGH / 0 MEDIUM / 1 LOW**（`sectionHint` 旧文案，backlog）；L4/L6 按用户裁决不修（既有 LOW backlog 保留）。

## 1. 迭代项逐项评审

| 项 | 结论 | 说明 |
|---|---|---|
| M1 建议卡 | **PASS** | 图标 30×30 居左、标题/描述右列（gap 11、padding 14×15，≤1px）；卡片高度与原型一致；点击填入聚焦不发送 |
| L1 顶栏胶囊 | **PASS** | 胶囊紧跟面包屑（左侧），右侧 actions 仅面板开关；长标题省略正常；视觉层级清晰 |
| L2 Composer | **PASS（F1 修复）** | 提示位于卡外下方且相对卡片居中（hint↔card=0）；chip 固定「Riccon Agent · 默认」只读；主页卡外宽=wrap=720 与建议卡列对齐；聊天态卡=648=wrap，右缘 936≤会话列 960（不越入上下文列）；卡圆角/阴影与原型一致 |
| L3 设置 | **PASS** | 六项线性图标（装饰、aria-hidden）+ 底部 `Riccon Studio v0.1.0`；模型页「模型」/「可用模型」；无重复「查看模型」；模态层级/导航高亮一致 |
| L5 文件标题 | **PASS** | 1920 常驻第四栏与 1280 覆盖层均「工作区文件」；顶栏开关仍「切换文件树」；覆盖层 Esc 焦点返回正确 |

## 2. 维度核对（ux-checklist）

- 视觉层级/间距对齐：Composer 卡与 720 内容列/建议卡左右对齐（R1 的 28.33px 溢出已消除）；四栏 264/776/560/320 与断点截图无溢出。
- 组件一致性：状态胶囊、权限/工具卡、Provider Tag、模态导航风格统一；无新增外部字体/Qoder 素材。
- 状态覆盖与反馈：loading/empty/error/disabled 可见（设置禁用模型/空态、文件空态、新建禁用提示）；浮层 Esc/关闭与焦点返回正常。
- 可访问性基础：本迭代未改色板；既有 AA 扫描（R5 全站 0 违规）与键盘断言保持；图标均 aria-hidden 且按钮文本为可访问名。
- 性能感知：本迭代纯 CSS/结构微调；L5 与探针无迟滞；布局/聚合基线未变。
- 文案：临时空间/文件标题/模型标题与需求一致；**残留**：模型页 `sectionHint` 仍为「模型列表与默认模型在后续提供」旧文案（与现状不符）。

## 3. 残余与 backlog

- LOW（新增记录）：`zhCN.models.sectionHint` 旧文案待清理（T060 范围仅标题；不阻断）。
- 既有 backlog：L4 会话行时间/状态（保留 002 列表语义）、L6 1024 非预览聊天 440（断点外手动状态）——本迭代维持不修，防回归通过。
- 备注：L5 全套运行会重写受跟踪验收截图/iteration 证据（工作树 side-effect），本评审采用 committed 版本；重写产物未提交、由 lead 按授权恢复。
