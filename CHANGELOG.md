# Changelog · 版本记录

[README](./README.md) · [路线图 / Roadmap](./ROADMAP.md) · [Downloads / 下载](https://github.com/muyibuyiya/half-harness/releases)

## [1.4.0-beta.4](https://github.com/muyibuyiya/half-harness/releases/tag/v1.4.0-beta.4)

### 中文
- **Windows PowerShell 7 (`pwsh`) 全链路支持与首次安装引导**：统一收敛右侧内置终端、AI 命令执行（`run_command`）与后台进程的 Shell 解析，默认自动优先使用 `PowerShell 7 (pwsh)`，未安装时无感回退至系统自带 `Windows PowerShell 5.1`；系统提示词动态感知当前生效 Shell（`pwsh` 模式下自动允许 `&&` / `||` 链式命令与默认 UTF-8）；Windows 首次启动未检测到 `pwsh` 时弹出轻量询问窗口支持通过 `winget` 一键安装（带实时进度日志，装完无需重启即刻生效），亦可随时在「设置 → 运行环境」切换三档 Shell 偏好或重新检测。
- **实时任务清单（`update_plan`）状态宽容归一化**：兼容主流模型惯用的状态同义词（如 `completed` / `finished` → `done`、`in-progress` / `running` → `in_progress`、`cancelled` → `skipped`），避免已完成步骤被静默降级为未完成，并在工具回执中返回各状态明细统计。
- **上下文容量档位与单排选择器升级**（自 `1.4.0-beta.3` 增量补齐）：会话容量预设升级为 `200K / 256K / 400K / 800K / 1M` 单排不换行并支持内联自定义输入；服务商模型编辑器同步支持逐模型自定义容量；新增第 3 层主流模型族上下文兜底推断（如 `gpt-6.3-astra` 258K、`gpt-5 / codex` 400K、`gemini / claude 4.6 / deepseek-v4 / qwen3 / kimi-k3` 1M 等）。

### English
- **Windows PowerShell 7 (`pwsh`) support & first-launch install prompt**: unifies shell resolution across the built-in terminal, Agent `run_command`, and background processes with an `auto` default (prefers `pwsh`, falls back to Windows PowerShell 5.1); system prompts dynamically reflect the active shell (`&&` / `||` chaining and UTF-8 for `pwsh`); adds a dismissible first-launch `winget` one-click install prompt (with live logs and instant detection without restart) plus a 3-way preference card under **Settings → Environment**.
- **Tolerant `update_plan` status normalization**: normalizes common model status synonyms (`completed` / `finished` → `done`, `in-progress` / `running` → `in_progress`, `cancelled` → `skipped`) and returns explicit step counts in tool output.
- **Refined context-window presets, single-row selector & Layer-3 model-family fallback**: updates presets to a single non-wrapping row (`200K / 256K / 400K / 800K / 1M`) with inline custom input in both the session popover and provider model editor, backed by a Layer-3 model-family heuristic fallback (e.g., `gpt-6.3-astra` 258K, `gpt-5`/`codex` 400K, `gemini`/`claude 4.6`/`deepseek-v4`/`qwen3`/`kimi-k3` 1M).

## [1.3.6](https://github.com/muyibuyiya/half-harness/releases/tag/v1.3.6)

### 中文
- **Windows PowerShell 7 (`pwsh`) 全链路支持与首次安装引导**：统一收敛右侧内置终端、AI 命令执行（`run_command`）与后台进程的 Shell 解析，默认自动优先使用 `PowerShell 7 (pwsh)`，未安装时无感回退至 `Windows PowerShell 5.1`；系统提示词动态感知当前生效 Shell；Windows 首次启动未检测到 `pwsh` 时支持通过 `winget` 一键安装（装完即刻生效），亦可在「设置 → 运行环境」切换三档 Shell 偏好。
- **实时任务清单（`update_plan`）状态宽容归一化**：兼容 `completed` / `finished` / `in-progress` / `running` / `cancelled` 等常见同义状态词，避免已完成步骤被静默降级为未完成，并在工具回执中返回明细统计。
- **上下文容量档位与单排选择器升级**（自 `1.3.5` 增量补齐）：预设更新为 `200K / 256K / 400K / 800K / 1M` 单排显示并支持自定义容量输入，补齐第 3 层主流模型族上下文兜底推断。

### English
- **Windows PowerShell 7 (`pwsh`) support & first-launch install prompt**: unifies shell resolution across the built-in terminal, Agent `run_command`, and background processes with dynamic system prompt adaptation, a dismissible first-launch `winget` installer, and a preference card under **Settings → Environment**.
- **Tolerant `update_plan` status normalization**: maps common model synonyms (`completed`, `finished`, `in-progress`, `running`, `cancelled`) to canonical statuses with step-count feedback.
- **Refined context-window presets, single-row selector & Layer-3 model-family fallback**: single-row `200K / 256K / 400K / 800K / 1M` presets with inline custom capacity entry and model-family heuristic defaults.

## [1.4.0-beta.3](https://github.com/muyibuyiya/half-harness/releases/tag/v1.4.0-beta.3)

### 中文
- **正文蓝色文件链接与内置 Markdown 阅读器**：对话中的文件路径（完整支持 Windows 盘符绝对路径、含空格路径与常见扩展名）升级为带文件类型微标的蓝色可点击链接，正文精简显示文件名、悬停看完整路径，左键打开右侧预览、右键呼出文件菜单；预览 `.md` / `.markdown` / `.mdx` 文件时默认渲染为排版精美的内置 Markdown 阅读器，支持顶栏一键切换「预览 / 源码」与全高阅读。
- **AGY 风格「审查」视图与现代行号 Diff**：自动从历史消息聚合每轮文件变更，零散会话与非 Git 项目也能直接打开「审查」查看完整红绿 Diff；顶部精简为单行「按轮次」下拉筛选 + 激活轮次标签（无横向滚动条），点击具体文件精准聚焦当前轮次；`DiffView` 补齐左侧行号、默认开启自动换行并去除冗余头部与嵌套框；末尾「已更改 N 个文件」展开框拆分为文件类型微标 + 主色文件名 + 浅灰目录路径并支持右键菜单。
- **零散会话按日期嵌套工作目录**：未关联项目的零散会话首次写文件或执行命令时，按 `defaultScratchDir/YYYY-MM-DD/<会话标题或编号>` 惰性分配专属目录并持久化绑定，纯聊天不留空壳，同一天多会话归档清晰且互不干扰。
- **系统托盘默认开启与右侧栏缝隙拖拽**：新配置默认开启「保留在系统托盘中」（关闭窗口自动驻留后台托盘，避免误关中断运行中的任务）；右侧栏拖拽热区完整覆盖会话区与右侧栏之间的整条 `8px` 缝隙（含向右外扩模式），鼠标移入缝隙即可直接调整宽度。

### English
- **AGY-style inline blue file links & built-in Markdown reader**: file paths in chat (now supporting Windows drive-letter absolute paths, paths with spaces, and broader extensions) render as crisp blue clickable links with file-type micro-icons and clean basenames (full path on hover, right-click file menu); previewing `.md` / `.markdown` / `.mdx` files in the right drawer now renders a full-height Markdown reader with a one-click Preview / Source toggle.
- **AGY-style Review tab & wrapped line-numbered DiffView**: persisted per-turn `changedFiles` are aggregated across history so unassigned and non-Git conversations can open Review diffs immediately; top bar simplified to a single-line "By Turn" dropdown + dismissible turn chip (no horizontal scrollbar) with newest-first ordering and focused single-file expansion; compact `DiffView` adds left line numbers, soft line wrapping, and removes redundant Git headers; the footer `ChangedFilesCard` now displays file-type icons, primary basenames, muted directory paths, and right-click menu support.
- **Dated nested scratch folders for unassigned chats**: unassigned conversations lazily allocate and persist a dedicated `<defaultScratchDir>/<YYYY-MM-DD>/<slug>` folder on first relative write or shell command, keeping same-day sessions organized without leaving empty folders for plain chats.
- **Default minimize-to-tray & gap-spanning drawer resize**: `minimizeToTray` now defaults to enabled for fresh configs so closing the window keeps active tasks alive in the tray; the right-drawer resize handle now spans the entire 8px gap between the chat sheet and drawer (including outward-expand mode).

## [1.3.5](https://github.com/muyibuyiya/half-harness/releases/tag/v1.3.5)

### 中文
- **正文蓝色文件链接与内置 Markdown 阅读器**：对话中的文件路径（支持 Windows 盘符绝对路径、含空格路径与常见扩展名）升级为带文件类型微标的蓝色可点击链接（显示精简文件名、悬停看完整路径、支持右键文件菜单）；右侧栏预览 `.md` / `.markdown` / `.mdx` 文件时默认启用内置 Markdown 阅读器并支持「预览 / 源码」一键切换。
- **AGY 风格「审查」视图与现代行号 Diff**：自动从会话历史聚合每轮文件变更，零散会话与非 Git 仓库均可直接查看按轮次红绿 Diff；顶部精简为单行「按轮次」下拉筛选 + 激活轮次标签，点击文件精准聚焦；`DiffView` 支持左侧行号与自动换行；末尾「已更改 N 个文件」展开框改为文件类型微标 + 主色文件名 + 浅灰目录路径分层显示。
- **零散会话按日期嵌套工作目录**：未关联项目的零散会话首次写文件或执行命令时，按 `defaultScratchDir/YYYY-MM-DD/<会话标题或编号>` 惰性分配专属目录并持久化绑定，纯聊天不产生空文件夹。
- **系统托盘默认开启与右侧栏缝隙拖拽**：新配置默认开启「保留在系统托盘中」；右侧栏拖拽热区完整覆盖会话区与右侧栏之间的整条 `8px` 缝隙（含向右外扩模式），调整比例更顺手。

### English
- **AGY-style inline blue file links & built-in Markdown reader**: file paths in messages (including Windows absolute paths and paths with spaces) render as blue clickable links with file-type micro-icons and basenames (full path on hover + right-click file menu); previewing `.md` / `.markdown` / `.mdx` files in the right drawer now opens a built-in Markdown reader with a Preview / Source toggle.
- **AGY-style Review tab & wrapped line-numbered DiffView**: aggregates persisted per-turn `changedFiles` so unassigned and non-Git chats can inspect full red/green diffs immediately via a single-line "By Turn" dropdown + active turn chip; `DiffView` adds line numbers and soft wrapping; `ChangedFilesCard` splits basename and directory path cleanly with file-type icons and context menu support.
- **Dated nested scratch folders for unassigned chats**: lazily allocates and persists `<defaultScratchDir>/<YYYY-MM-DD>/<slug>` on first write or shell command without leaving empty folders for plain chats.
- **Default minimize-to-tray & gap-spanning drawer resize**: enables `minimizeToTray` by default for new configs and extends the right-drawer resize handle across the full 8px gap between chat and drawer (including outward-expand mode).

## [1.4.0-beta.2](https://github.com/muyibuyiya/half-harness/releases/tag/v1.4.0-beta.2)

### 中文
- **桌面运行时升级至 Electron 44.13.3**：彻底解决 Windows 无边框窗口高速拖动边缘露黑与合成延迟问题，并采用新版原生右侧栏外扩/收起窗口动效（`WindowMotion` + 剩余空间自适应判断，空间不足、最大化或全屏时原地回退向内展开，同时保留液态玻璃与毛玻璃效果）。
- **可折叠分步问答浮窗**：消除顶部任务栏与底部输入框的重复问卷展示，问答统一收归底部悬浮卡片；默认采用分步聚焦模式（支持页签切换、已答进度勾号、一键切「全部展开」与一键「收起为单行胶囊」），翻阅会话上下文与文档零遮挡且完整保留草稿。
- **Codex 风格文件与网页右键菜单**：右键消息中的文件引用/本地文件链接支持「打开文件 / 用系统默认程序打开 / 在外部编辑器中打开 / 复制路径 / 复制文件内容 / 在资源管理器中打开」；右键网页链接支持「在内置浏览器中打开 / 在外部浏览器中打开 / 复制链接」；右键菜单在浅色与玻璃主题下升级为高不透明实色底，杜绝底下正文透字。
- **体验与界面细节修复**：语音识别自动跟随界面语言输出简体/繁体/英/日；顶部功能栏改为纯 CSS 弹性布局相对对话区居中且标题动态防撞；超长对话历史消息启用 `content-visibility: auto` 提升缩放流畅度；Token 用量改为自适应 `tok / K / M / B` 单位（悬停看精确值）；左侧时间轴节点悬停提示精准跟随鼠标位置。

### English
- **Desktop runtime upgraded to Electron 44.13.3**: eliminates the Windows frameless-window rapid border-drag black-edge/compositor lag and introduces the new native outward right-drawer window motion (`WindowMotion` with remaining-space policy, automatic in-place inward fallback when space is tight, maximized, or fullscreen, while preserving Liquid Glass & Frosted themes).
- **Collapsible step-by-step floating Q&A card**: removes the duplicate questionnaire from the top task panel so questions appear exclusively in a single bottom floating card; defaults to focused step-by-step view with answered checkmarks, a one-click "Show all / Step view" switch, and a "Collapse" button that shrinks it into a compact single-line pill while preserving drafts so users can freely scroll the conversation or inspect docs.
- **Codex-style file & web link context menus**: right-clicking a file pill or local file link now offers Open File, Open with System Default App, Open in External Editor, Copy Path, Copy File Contents, and Reveal in Explorer; right-clicking any web URL lets you choose between Open in Built-in Browser, Open in External Browser, or Copy Link; upgraded context menus to a crisp high-opacity surface in light/glass themes to prevent underlying text bleed-through.
- **UX & polish fixes**: voice transcription follows the UI language (Simplified/Traditional Chinese, English, Japanese); titlebar segmented switch centers over the chat area via pure CSS flex without colliding with titles; long-chat history messages use `content-visibility: auto` for smooth resizing; token counters format adaptively (`tok / K / M / B`) with exact hover tooltips; left minimap hover previews align to the hovered turn dot.

## [1.3.4](https://github.com/muyibuyiya/half-harness/releases/tag/v1.3.4)

### 中文
- **桌面运行时升级至 Electron 44.13.3 与窗口交互重构**：根治 Windows 无边框窗口快速拖动边缘露黑问题，升级右侧栏向外扩展/收起原生动效与空间自适应策略（右侧空间不足、最大化或全屏时保持窗口位置原地向内展开）。
- **可折叠分步问答浮窗**：移除顶部任务栏重复问卷，仅保留底部单一可折叠分步浮窗，支持一键收起为单行胶囊随时查阅对话内容，并可随时切换全览模式。
- **Codex 风格文件与网页右键菜单**：消息内文件引用支持直接打开、系统默认程序打开、外部编辑器打开、复制路径、复制文件内容及定位资源管理器；网页链接支持自由选择在内置浏览器或外部浏览器打开及复制链接；右键菜单升级高不透明实色底避免透字。
- **标题栏、长对话与用量显示打磨**：顶部功能栏相对对话区居中且标题防重叠、超长对话启用 `content-visibility: auto` 提速、Token 用量自适应 `tok / K / M / B` 单位显示（悬停看精确值）、左侧时间轴节点悬停提示精准对齐圆点。

### English
- **Electron 44.13.3 runtime upgrade & refined window motion**: fixes Windows frameless-window rapid border-drag black-edge artifacts and upgrades outward right-drawer window motion with automatic in-place inward fallback when right-side screen space is insufficient, maximized, or fullscreen.
- **Collapsible step-by-step floating Q&A card**: removes the duplicate top questionnaire in favor of a single bottom collapsible stepper card (with one-click collapse to a compact pill, draft preservation, and "Show all" toggle) so users can inspect conversation history without obstruction.
- **Codex-style file & web link context menus**: adds file actions (Open, System Default App, External Editor, Copy Path, Copy File Contents, Reveal in Explorer) and web link actions (Open in Built-in Browser, Open in External Browser, Copy Link), paired with a crisp high-opacity menu surface in light/glass themes.
- **Titlebar, long-chat & token formatting polish**: pure-CSS chat-centered titlebar pill with non-colliding titles, `content-visibility: auto` for smoother resizing in long sessions, adaptive `tok / K / M / B` token formatting with exact hover tooltips, and cursor-aligned left minimap previews.

## [1.4.0-beta.1](https://github.com/muyibuyiya/half-harness/releases/tag/v1.4.0-beta.1)

- **协奏空间（Ensemble Space）**：直接在协奏顶部新增「并排分屏 / 聚焦单窗 / 协奏空间」三态切换，并在协奏启动弹窗提供一键进入入口。支持在统一群聊中通过 `@成员` 或 `@all` 唤醒内置 API 模型、本机官方订阅 CLI（Claude Code / Codex / Gemini CLI）以及通过本地 MCP Server 接入的外部 IDE Agent（Antigravity / Cursor / Claude Desktop 等，无需反代订阅），并内置输入 `@` 键盘补全、消息引用回复、实时运行状态卡片与一键停止、连续接力熔断器、自动 Git 文件交付卡流转（支持一键指派评审与验收）以及持久化本地 MCP 配置。
- **内置语音输入（设置 → 偏好设置 → 语音）**：新增语音总开关、本机麦克风设备选择与实时电平测试，支持「本机免费离线（`whisper.cpp` 按需下载量化模型，零 API 费用、断网可用）」「云端 Whisper 兼容转写 API」与「自动回退（云端优先、失败自动切离线）」三种模式，单窗与协奏空间输入框均支持一键录音听写并实时展示声波与计时。
- **Ensemble Space & Voice Input (Beta)**: added in-place Ensemble Space group collaboration mode (with `@` autocomplete, quote replies, live running cards, relay hop circuit breaker, auto Git deliverable cards, and a local authenticated Space MCP Server for connecting external subscription agents without reverse-proxying) alongside built-in Voice Input (Settings → Voice toggle, microphone picker & level meter, on-demand free local `whisper.cpp` offline engine, cloud Whisper-compatible API, and automatic fallback).

## [1.3.3](https://github.com/muyibuyiya/half-harness/releases/tag/v1.3.3)

- **远程控制（邀请制）正式上线**：Windows 正式版现已内置远程控制能力（设置 → 运行环境），持有效邀请码即可随时通过手机浏览器安全查看与接管本机任务。
- **实验室 → 模型验真与能力体检**：内置基于开源数字指纹库（90 款模型 / 17 个家族）的防中转站掺水/替换验真，支持自建官方本地基线与历史记录对比，并可一键体检连接速度、工具调用、深度思考、Prompt Cache、视觉与长上下文防截断能力。
- **设置侧栏 5 组重排与「设备存储」管理**：设置导航优化为「偏好设置 / 模型与用量 / 智能体与协作 / 工具与系统 / 实验室与诊断」5 组，编排器与协奏置顶更易达；新增「设备存储」页，提供多色分段占用条、一键清理已归档对话/检查点快照/应用缓存与浏览数据目录。
- **插件市场重构与过程时间线增强**：
  - 插件页拆分为「插件市场 / 本机兼容 / 已安装」三标签，支持分类筛选、跨端同名扩展自动聚合去重、卡片排版清理与插件详情弹窗；
  - 过程时间线新增内联「已查看 N 张图像」缩略图画廊（支持原生看图与点击灯箱放大）与「上下文已自动压缩」持久化里程碑节点；
  - 右侧栏升级丝滑滑入动效，有活跃标签或后台任务时收起自动保留 44px 略缩停靠条（悬停预览摘要、点击直达、一键隐藏）。
- **日常交互与统计打磨**：
  - 新增双层上下文容量选择（模型列表物理校准 + 输入框上下文圆环当前会话切换，直通进度环与 80% 自动压缩）；
  - 优化缓存命中率统计口径（区分显式 `0` 命中与未上报字段，自动剔除未上报缓存的历史记录）；
  - 长用户消息默认折叠（超 6 行渐隐收起，展开限高可滚动）；撤回消息同步回填附带图片；修复滚动容器内下拉菜单被遮挡与输入框下一句预测失效问题；优化内置提示词以保持项目工作区整洁。
- **Invite-only Remote Control, Model Verification Lab, Device Storage & UX polish**: shipped invite-only remote control in formal Windows releases, added Lab Model Verification (90-model / 17-family open-source digital fingerprint bank + capability probes + local baselines), Device Storage breakdown & cleanup, 5-group Settings layout, 3-tab Plugins Marketplace with deduplicated local scans, inline timeline image gallery & auto-compaction markers, smooth RightDrawer slide animation with 44px collapsed Slim Rail, dual-layer context window selector, refined cache hit rate accounting, collapsible long user messages, revert image restoration, non-clipping dropdown menus, and fixed composer input prediction.

## [1.3.2](https://github.com/muyibuyiya/half-harness/releases/tag/v1.3.2)

- **交错式过程时间线**：任务执行中阶段说明原地保留不再闪现消失，相邻工具自动归并为单行胶囊（如 `已运行 4 条命令`）；任务完成后整段过程自动折叠为一行 `已工作 Xm Xs · N 步 >`，正文仅展示干净的最终结论。
- **上下文进度环接入真实服务端用量**：长任务中的工具结果与思考链实时计入上下文占用，悬浮卡片新增「工具结果与思考增量 (实测)」分段。
- **用量与历史页全面升级**：新增「缓存命中率」KPI 卡与总步数/首字延迟统计、「今日」视图升级为 24 小时分时柱状图（支持 `Token` / `费用` / `轮次` 切换）、近 6 个月「用量热力图」、以及「按模型 / 按提供商 / 按项目」三维分布榜。
- **API 报错卡片一眼可读**：针对余额不足（402）、上下文超限、触发限流（429）、API Key 认证失败（401）、权限/模型不存在（403/404）、网络代理故障与服务端过载（5xx/529）提供直白中文原因与操作建议。
- **长任务稳定性与 Windows 专项修复**：修复长任务中途自动压缩同步问题、多处文件/目录类型误判容错、Windows 换行符与特殊字符安全替换、终端中文输出乱码、深度思考输出长度上限自动抬升与截断提示、损坏工具调用自愈拦截、以及镜像旧缓存自动回退与紧凑会话落盘。
- **Interleaved process timeline, Usage analytics & Windows reliability fixes**: live milestone narrations stay in place with compact tool-batch pills and auto-collapse upon completion; real server-reported input tokens power the context ring; upgraded Usage dashboard with 24h hourly chart, 6-month heatmap, cache hit rate, and 3-way breakdowns; added friendly API error cards and hardened mid-run compaction, Windows file/shell handling, reasoning token limits, and updater fallback.

## [1.3.1](https://github.com/muyibuyiya/half-harness/releases/tag/v1.3.1)

- **上下文压缩 2.0（Compaction 2.0）**：两级渐进压缩（Stage 1 零成本无损剪枝超长旧工具输出 + 旧图片卸载；Stage 2 安全工具配对边界头尾摘要）与长任务中途自动压缩。
- **内置浏览器测试增强与 AI 自动标题**：新增 `browser_console` 控制台错误捕获、`browser_screenshot` 视觉截图直传模型、设置 → 智能辅助中的 AI 自动生成对话标题；修复 Agent 重复新建同源浏览器标签页及全屏液态玻璃顶部叠字问题。
- **中途交互与长任务控制**：输入框直嵌中途提问（`ask_user`）问答卡片，移除「立即发送」原生弹窗，修复 `maxSteps`（`60`/`200`/`500`/`无限制`）透传至推理子进程，强化任务清单进度同步提醒。
- **右侧栏「新标签页」Launcher 与运行环境整理**：首次打开右侧栏展示快速启动器（搜索文件/输入 URL + 2×2 常用卡片），并发上限迁入常驻「运行环境」设置页并焕新 4 步首次引导。
- **Compaction 2.0, browser diagnostics, AI auto-title & mid-task Q&A**: added two-stage lossless pruning + safe-boundary mid-run compaction, `browser_console` + visual `browser_screenshot`, AI auto-generated conversation titles, docked mid-task question cards in the composer, agent browser tab deduplication, Liquid Glass fullscreen scrim, and `maxSteps` propagation to the child inference runtime.

## [1.3.0](https://github.com/muyibuyiya/half-harness/releases/tag/v1.3.0)

- **HalfSky 桌面操控正式毕业**：Windows 正式版内置 `hh-computer.exe`（观察 / 指引 / 执行三模式、透明桌面高亮覆盖层、隐私敏感窗拦截、WinRT 离线 OCR 与全局急停快捷键 `Ctrl+Alt+Shift+X`）。
- **统一多标签右侧栏与默认向外扩窗**：右侧栏升级为动态多标签页（支持多浏览器页签共存），打开时默认向窗口外侧平滑扩展而不挤占对话区（可切换向内压缩）；新增 `Ctrl+K` 跨会话全文检索与 Diff 行内「评论给 Agent」。
- **VS Code 伴侣扩展与本地 CLI 生态扩展**：内置 VS Code 系伴侣扩展（`extensions/vscode-half-harness/`）与本地回环鉴权桥接，新增 Gemini CLI、OpenCode CLI 与自定义 CLI 模板。
- **Cloudflare R2 高速下载镜像**：应用内更新器升级为 8 线程并发 Range 下载，优先走 `dl.halfharness.cn` R2 镜像并严格以 GitHub Release SHA-256 校验，失败自动回退 GitHub；同时补齐 OpenAI Responses `prompt_cache_key` 提升缓存命中率。
- **HalfSky graduation, VS Code companion extension, dynamic multi-tab outward drawer & R2 mirror**: graduated HalfSky desktop control into formal Windows releases, added the VS Code-family companion extension, dynamic multi-tab RightDrawer with default outward window expansion, `Ctrl+K` cross-conversation search, Gemini/OpenCode/custom local CLI templates, and an 8-thread Cloudflare R2 release mirror with strict GitHub SHA-256 verification.

## [1.2.8](https://github.com/muyibuyiya/half-harness/releases/tag/v1.2.8)

- **侧栏防误触与未关联项目整理**：会话与项目操作收纳为单个 `···` 菜单（归档立即生效、删除二次确认）；未关联项目支持折叠且无项目对话不再自动占据项目列表位置；修复点击未关联会话立即置顶的跳动问题。
- **智能辅助独立设置页与模型记忆**：拆分独立「智能辅助」设置页，新开对话自动沿用上次显式选择的模型与思考强度；优化桌面图标缓存刷新与内置浏览器重定向处理。
- **Sidebar safety, unbound-chat ergonomics & AI Assist settings**: consolidated item actions into a `···` menu with delete confirmation, added collapsible unbound chats without auto-creating sidebar projects, remembered last selected model/effort for new chats, and separated AI Assist settings.

## [1.2.7](https://github.com/muyibuyiya/half-harness/releases/tag/v1.2.7)

- 全新统一品牌视觉与多尺寸图标：以 `assets/brand.json` 为单一真相源重构应用图标（`icon.ico` / `icon.png` / 托盘小图标 / 标题栏锁标）与 Windows WPF 安装器矢量徽标，并新增毛玻璃/液态玻璃主题下的自适应品牌强调色（`brandAccent`）。
- Unified brand identity & icons: rebuilt app icons (`icon.ico`, `icon.png`, tray icon, titlebar lockup) and the Windows WPF installer vector badge from a single `assets/brand.json` source of truth, plus adaptive brand accent coloring for Frosted & Liquid Glass themes.

## [1.2.6](https://github.com/muyibuyiya/half-harness/releases/tag/v1.2.6)

- 应用内更新下载引擎提速：在 Electron 主进程下切换为 Chromium `net.fetch` 自动遵循系统代理（HTTP/SOCKS5/PAC）与 HTTP/2，并新增 4 线程并发 `Range` 分片下载（按精确字节偏移直写单临时文件、支持分片断点重试、不支持 `Range` 时零重复请求自动降级单流，全程强制 SHA-256 校验）。
- Accelerated in-app update downloads: switched to Electron `net.fetch` (automatically honoring OS system proxy/PAC and HTTP/2) and added a 4-thread concurrent HTTP `Range` downloader with per-chunk resume retries, seamless single-stream fallback, and full SHA-256 verification.

- Windows 安装器自动识别现有安装目录：手动运行 `Setup.exe` 覆盖更新时，自动从注册表卸载项或运行中进程识别已有安装路径并预填（界面切换为「更新 Half Harness」并自动安全关闭目标目录内旧进程，手动浏览选中已有安装目录时不再错误追加子文件夹）。
- Windows installer auto-detects existing installations: running `Setup.exe` manually now automatically fills the existing install directory from the Windows Uninstall registry key (or running process), switches into upgrade mode, and cleanly closes any running instance in the target directory before overwriting.

## [1.2.5](https://github.com/muyibuyiya/half-harness/releases/tag/v1.2.5)

- 安全修复：彻底移除存在已知高危公告（原型污染 / ReDoS）的 `xlsx@0.18.5`，改为基于 Node 内置 `zlib` 的零第三方依赖只读表格解析器（支持 `.xlsx`、`.ods`、RFC-4180 `.csv`/`.tsv`，具备防 ZIP 炸弹体积上限与原型污染隔离），生产依赖 `npm audit --omit=dev` 正式归零（`0 vulnerabilities`）。
- Security: Removed `xlsx@0.18.5` (flagged for prototype pollution and ReDoS) and replaced it with a zero-dependency built-in spreadsheet parser (`electron/core/spreadsheet.ts`) supporting `.xlsx`, `.ods`, and RFC-4180 `.csv`/`.tsv` with ZIP-bomb size caps and safe `Map`-based XML parsing — bringing `npm audit --omit=dev` to **0 vulnerabilities**.

- 架构模块化拆分（零功能回归）：
  - 将 `SettingsModal.tsx`（2,693 → 533 行）按左侧分组拆分为 `src/components/settings/` 下 9 个独立模块；
  - 将 `electron/main.ts`（2,105 → 699 行）拆分为 `electron/core/configStore.ts` 与 `electron/ipc/` 分域路由（`registerWorkspaceIpc`、`registerPluginsMcpIpc`、`registerPaneIpc`、`registerRuntimeIpc`）；
  - 从 `src/App.tsx`（3,024 → 2,264 行）抽离 `paneState` 工具及 `useAgentEvents`、`useUpdaterFlow`、`useRevertFlow`、`useThemeCssVars` 四个核心领域 Hook。
- Modularization (zero behavior regressions): Split `SettingsModal.tsx` (-80%), `electron/main.ts` (-67%), and core hooks/utilities out of `src/App.tsx` (-25%) to reduce regression risk and improve maintainability.

## [1.2.4](https://github.com/muyibuyiya/half-harness/releases/tag/v1.2.4)

- 左下角（及侧栏收起时右上角）更新胶囊改为直连轻量确认弹窗：点击「立即下载更新」后自动收起并在左下角显示后台下载进度，校验完成后再次点击直接弹出「立即重启并更新」确认窗。
- Replaced the sidebar/top-bar update pill's jump-to-Settings action with a lightweight 3-state confirmation modal (one-click background download that auto-closes to the sidebar progress indicator, live progress/cancel dialog, and one-click restart-and-update prompt).

- 单窗对话下点击「协奏」改为留在当前对话上弹出三选一居中窗，不再切走聊天内容；关闭「未关联项目」顶栏一次后永久记住；未手动选文件夹的新对话在首条消息时自动在工作目录下新建隔离的日期文件夹，避免多会话上下文污染。
- Changed single-pane Ensemble launch to a centered in-chat modal; persisted dismissal of the unbound-project banner across restarts; auto-created isolated date-named workspace folders on the first message when no project was manually selected.

- 放开发出消息后在回复进行中立刻撤回（自动安全中止当前生成并等待快照检查点就绪后支持文件回滚）；全应用统一替换为跟随主题的圆角自定义悬浮提示（`GlobalTooltip`），消除系统原生尖角黑框 `title`。
- Enabled instant message revert while the model is still thinking or streaming (safely aborting the active run before checkpoint rollback); replaced native OS `title` tooltips app-wide with a theme-aware, viewport-clamped custom tooltip.

## [1.2.3](https://github.com/muyibuyiya/half-harness/releases/tag/v1.2.3)

- 液态玻璃与毛玻璃新增 4 套「玻璃底色与氛围」可选（极简纯白 / 晴空棱镜 / 暖雾米白 / 深邃冰墨）；全站圆角卡片与按钮改用单层 1px 连续对角渐变描边彻底消除双边与弧线发粗；平衡液态玻璃悬浮输入框雾化浓度，杜绝背后正文文字串行。
- Added four Glass Backdrop / Tint presets (Pure White, Prism, Warm Mist, Dark Obsidian) for Frosted & Liquid Glass; replaced stacked inset rims with single-pixel continuous gradient rims to eliminate corner double-edges; tuned Liquid Glass floating composer readability over scrolled content.

- 单窗普通对话默认隐藏顶部任务条（有任务、中断恢复、隔离工作区、开启编排器或进入多窗口协奏时自动呈现），并修复任务表单内「仅报告」复选框垂直对齐问题。
- Hid the top task bar by default in plain single-pane chats (auto-shown for active tasks, interruptions, isolated worktrees, Orchestrator mode, or multi-window Ensemble) and aligned the report-only checkbox.

- 点击「协奏」在单席会话下不再静默强塞 `@reviewer` 分屏，改为展示内置三选一启动页（扩展当前对话 / 新建空白协奏 / 从组合与模板启动），零副作用不污染原对话。
- Added a non-destructive 3-choice Ensemble Launchpad when opening Ensemble from a single-pane chat (extend current chat, start fresh 2-seat Ensemble, or launch from presets/templates).

- 左侧边栏去掉底部横线改为 AGY 风格透明渐隐，移除项目文件夹前的冗余折叠箭头使左侧图标垂直对齐；同步包含 Windows 安装器标准胶囊圆角修正。
- Removed the sidebar footer divider in favor of an alpha fade mask, removed redundant project chevrons for crisp vertical icon alignment, and fixed WPF installer stadium pill corners.

## [1.2.2](https://github.com/muyibuyiya/half-harness/releases/tag/v1.2.2)

- 聊天输入框重构为真正悬浮于对话流之上的独立圆角玻璃体（消息自然从输入框背后流过，底部用量统计收拢为独立悬浮小胶囊，彻底消除横贯底条与文字硬切边）。
- Refactored the chat composer into a true floating rounded glass surface over the full-height message stream, with compact floating telemetry pills underneath and no horizontal slab cutoff.

- 升级「液态玻璃（Liquid Glass）」主题光学质感：低乳白高通透渐变、非对称镜面高光与冷暖棱镜描边，以及 Chromium GPU 加速的轻量 SVG 边缘透镜折射滤镜，与「毛玻璃」主题清晰区分。
- Reworked the Liquid Glass theme with low-milkiness crystal clarity, asymmetric specular rims, subtle chromatic highlights, and a GPU-accelerated SVG optical edge-refraction lens filter.

- 重做 Windows 安装/自动更新进度界面：移除更新窗口中被裁切的 2×2 卡片，改为极简三段式进度胶囊与目标目录说明；修复 GitHub API 匿名出口 IP 触发 `HTTP 403` 限流问题（支持 `ETag/304` 缓存与 `halfharness.cn/api/latest` 自动回退）。
- Redesigned the Windows update/install progress screen with a clean minimalist 3-stage stepper and zero clipping; added `ETag/304` caching and automatic `halfharness.cn/api/latest` fallback when GitHub API returns HTTP 403 rate limits.

## [1.2.1](https://github.com/muyibuyiya/half-harness/releases/tag/v1.2.1)

- 新增跨平台底层适配与 Linux / macOS 打包方案：补齐 POSIX 进程树清理、macOS/Linux 启动 `PATH` 补全、macOS 原生红绿灯标题栏与 Edit 快捷键菜单、本地 CLI 跨平台发现及多平台更新包校验降级；新增 Linux `AppImage`/`.deb` 构建配置与 CI 流水线，以及 macOS 本机一键自打包脚本 `npm run package:mac`。
- Added cross-platform core support and Linux/macOS packaging: POSIX process-group termination, GUI `PATH` hydration, native macOS `hiddenInset` titlebar & Edit menu, cross-platform CLI discovery, multi-platform updater matching, Linux `AppImage`/`.deb` builds + CI, and a local one-click macOS self-packaging script (`npm run package:mac`).

- 区分「编排器」与「协奏」定位并新增单窗无头编排与聚焦单窗：单对话下默认可通过底栏一键开启无头子代理编排（`delegate_subagent`，支持并行只读调研与受权限/模型池约束的受控执行，不强制分屏）；用户手动开启多窗口协奏时，支持在「并排分屏」与「聚焦单窗」间自由切换并在顶部席位栏实时展示运行与待审批状态。
- Clarified Orchestrator vs Ensemble workflows: added single-pane headless subagent orchestration (`delegate_subagent` with authorized model pool checks, permission ceilings, snapshots, and parallel read-only delegation without opening split panes) alongside a manual Focus Single-Window toggle for multi-window Ensemble sessions.

## [1.2.0](https://github.com/muyibuyiya/half-harness/releases/tag/v1.2.0)

- 修复临时席位压缩和调研请求可能发往未授权模型的问题。模型池授权仅保存在本机。修复保存失败后无法重试、历史建议混入后续对话和单席时临时标识消失的问题。
- Temporary seats now check model authorization for compression and research. Model approvals stay local. Failed invitations can be retried after a save error, older suggestions exclude later messages, and the last temporary seat keeps its controls.

- 协奏组合支持 JSON 分享。导入时生成只读副本，核对本地模型和提示词后再使用。附四语言截图及开发与审查示例。
- Share ensemble presets as JSON. Imports open as unsaved copies with read-only seats. Includes a build and review example and localized previews.

- 协奏建议可在当前对话中添加临时席位。新增协奏模型池、逐席发送预览和工作区选择。总控的 `spawn_pane` 改为请求用户确认，默认只留草稿。
- Add temporary seats in place with an opt-in model pool, per-seat message previews and workspace selection. `spawn_pane` now requires confirmation. Tasks stay in drafts unless immediate sending is selected.

- Added optional in-chat Ensemble suggestions, frequency controls, per-chat mute, and local matching for opted-in presets.
  新增对话内协奏建议、推荐频率与会话静音设置，可在本地匹配用户授权的协奏组合。

- Added global and project-level Ensemble presets, four editable templates, and checks for missing model and prompt references.
  新增全局与项目级协奏组合、四套可编辑模板，支持保存、复制、复用和失效引用检查。

- Added on-demand search for shared project notes and a review inbox for Agent suggestions. Existing notes keep their visibility.
  项目笔记新增按需检索与建议审阅。用户可对照原文、编辑后确认或拒绝，已有笔记保留原共享设置。

- Fixed the context gauge counting cumulative usage. Added task updates for API leads and per-attempt evidence via `get_task_result`.
  修复底栏将累计用量误作上下文占用的问题。API 总控可在下一步推理时收到任务变化，分屏可按任务 ID 和执行次数查询交付记录。

- Added read-only capability and context inspection for API panes, plus an enabled-model directory for the orchestrator. Queue actions now use icons with hover labels.
  API 分屏可查询自身权限和上下文估算，总控可查询已启用模型。待发送操作改用带悬停提示的图标。

- Recall queued prompts with attachments or send a selected prompt immediately. Added an Ensemble quick start and kept approvals and queues visible during broadcasts.
  待发送消息可带附件撤回编辑，或选中一条立即发送。新增协奏入门，统一输入时仍可处理各分屏的队列与审批。

- Moved multi-step API inference into a shared child process. Added adjustable concurrency limits, tray and quit prompts, and manual recovery for interrupted conversations and tasks. See [runtime and recovery](docs/tasks.md).
  API 多轮推理移入共享子进程，新增并发设置、后台和退出提示，以及会话和任务的手动中断恢复。

- Added searchable project activity and local notes. Turn a delivery into an editable handoff, select which notes accompany project rules, and inspect each pane’s default workspace.
  新增项目动态与本地笔记。可搜索跨会话交付、整理交接草稿、自选随项目规则发送的笔记，并切换分屏查看上下文估算。

- Shared panes and opt-in Git worktrees now coexist in one conversation. Tasks keep their workspace through verification. Review and apply changes without staging, with a guarded undo checkpoint. See [workspace guidance](docs/tasks.md).
  分屏可在同一会话中使用共享主目录或独立 Git 工作树。任务与验收沿用所选工作区，人工审核后以未暂存方式应用，并支持受冲突检查保护的撤回。

- Added manual, advisory and strict task verification with scoped Git diffs, npm checks and local reports. Changed workspace snapshots require fresh verification before acceptance.
  任务支持手动、建议与严格验收，可检查 Git 差异、运行 npm 检查并查看本地报告。工作区变化后需重新验证才能放行。

- Added a [per-conversation task panel](./docs/tasks.md) with priorities, assigned panes, dependencies, manual acceptance and persistent delivery history. Orchestrators can use `create_task` and `list_tasks`.
  新增会话任务面板，支持按优先级分派、依赖调度、人工验收和交付记录。编排器可创建与查询任务。

- Queued concurrent pane relays, scoped collaboration events by conversation and limited delegated tool permissions.
  自动接力与人工转发按分屏排队，协作事件按会话分发，委派执行受上级与目标权限约束。
- Added structured shell outcomes, routed verification commands to the originating project and enabled [plugin hooks](./docs/plugins.md) in the main agent loop.
  命令记录保留退出码与超时状态，生命周期检查在任务所属项目执行，主执行循环开始调用已启用插件的钩子。
- Marked interrupted automation runs as errors and preserved the active conversation when background jobs finish.
  启动后将中断的自动化记录标为失败，后台任务结束时保留当前会话。

- Reworked the four READMEs with localized light and dark screenshots, sample workflows and connection guides.
  四语言 README 增加深浅色界面截图、协作示例与模型接入说明。
- Added Windows CI, issue forms, a PR template, contributor and plugin guides, and a tested Text Stats example.
  新增 Windows 持续集成、反馈与合并请求模板、贡献指南、插件开发文档以及带测试的文本统计插件。

## [1.1.5](https://github.com/muyibuyiya/half-harness/releases/tag/v1.1.5)

- Scoped rollback to the open workspace and added conflict checks for concurrent changes.
  撤回范围限定在当前工作区，增加并发修改冲突检查。
- Fixed calendar-based scheduling, shared board isolation, queued messages and daily usage grouping.
  修复日历调度、会话黑板隔离、排队消息续发与用量跨日统计。
- Strengthened update verification and atomic downloads. Split frontend bundles and limited cleanup of old assets during upgrades.
  加强更新摘要核验与原子写入，拆分前端资源，并限制覆盖安装时清理旧文件的范围。

## [1.1.4](https://github.com/muyibuyiya/half-harness/releases/tag/v1.1.4)

- Fixed automatic update checks, stale downloads and installer behavior when the running app fails to exit.
  修复自动检查更新、旧安装包误用以及原进程退出超时的处理。
- Prevented drafts from reappearing after session switches. Unified version reporting around `package.json`.
  修复切换会话后草稿重现，统一从 `package.json` 获取版本号。

## [1.1.3](https://github.com/muyibuyiya/half-harness/releases/tag/v1.1.3)

- Added sidebar indicators for available updates, download progress and restart. Stabilized the onboarding dialog across steps.
  侧栏显示可用更新、下载进度与重启提示，修复首次引导切换步骤时的尺寸跳动。

## [1.1.2](https://github.com/muyibuyiya/half-harness/releases/tag/v1.1.2)

- Preserved update progress across settings navigation, reused verified downloads and rendered Markdown release notes.
  切换设置页面时保留更新进度，复用校验通过的下载并支持 Markdown 更新说明。

## [1.1.1](https://github.com/muyibuyiya/half-harness/releases/tag/v1.1.1)

- Fixed window dragging and clipped sidebar menus. Added inline title editing and refined navigation transitions.
  修复窗口拖拽和侧栏菜单裁切，支持原地编辑标题并优化导航动效。

## [1.1.0](https://github.com/muyibuyiya/half-harness/releases/tag/v1.1.0)

- Added interactive execution traces, context inspection, ensemble controls and project settings.
  增加交互式执行轨迹、上下文分析、协奏群发与项目设置。
- Added in-app updates, usage filters and configurable rates for local estimates.
  增加应用内更新、用量筛选与自定义单价估算。

## [1.0.0](https://github.com/muyibuyiya/half-harness/commit/7b7c87d)

- Initial Apache-2.0 release with ConPTY, ripgrep, document parsing, persistent checkpoints, Creator Mode and the Windows installer.
  首次开源发布，包含 ConPTY 终端、ripgrep 搜索、文档解析、持久化检查点、创作者模式及 Windows 安装器。
