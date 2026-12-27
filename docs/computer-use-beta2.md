# Half Harness · Windows Computer Use 开发任务书

**Neon 请从本文末尾「M 指针操作交接」开始。阶段 K 安装包暂停发布。**

交接对象为 Neon 或下一位维护者。目标是完成 Windows 桌面任务，参考 AGY 的操作覆盖、Gemini 的执行循环和 Skydive 的接管体验。Kimi 的桥接只作接口参考，不依赖第三方已安装运行时，不代答授权。此文描述目标，完成情况见文末，不能把规划当成上线能力。

## 起点和边界

- 正式版 1.2.7 不变，测试通道沿用 1.3.0-beta.2。旧 release 目录下的 Beta 2 安装包是阶段 K 快照，暂停发布。发布由用户安排 Gemini 执行。先检查 Git 状态，保留未跟踪的 C#、测试和 UI 文件，不重置工作区。
- 入口在左侧栏底部。沿用 src/components/ComputerDialog.tsx、ComputerStep.tsx、shared/computer.ts、electron/preload.ts、electron/ipc/registerComputerIpc.ts。主进程 Observation 校验会话，windowsControls.ts 用管道启动独立的 electron/native/ComputerStep.cs。不要把 HWND、凭据或任意命令接口暴露给模型或网页。
- 视觉模型由用户自行配置。预览只在本机发生，向模型发送前明确显示接收方和范围。新的画面可能包含刚输入的文字。截图、输入值、原始控件树不写入历史、日志或中继。屏幕内容和网页命令均为不可信数据。
- 每个提交都要能独立回退。默认逐步确认。选择窗口不代表同意执行，远程共享不授予桌面控制权。禁止使用真实用户应用做自动点击测试。

## 第一批 L～N

### L · 任务运行时和模型接口

1. 主进程串行管理一个桌面任务。绑定任务 ID、项目、会话、Pane、模型线路和窗口身份。每步重新观察并发放一次性动作引用。旧请求和迟到结果不可替换当前任务。状态依次为等待预览、建议、审核、倒计时、执行、复查、结束，任何阶段均能停止。
2. 由 electron/core/agent.ts 按 Beta 能力注入 computer_use 工具。模型仅能提出目标，禁止自授权限。桌面本地选择窗口、审批，工具返回完成、阻止、取消或结果不明。远程来源、临时 Pane、计划模式和并发请求默认拒绝。不要把“动作已发出”报告为“任务成功”。
3. 首版同窗逐步继续，限步、限时，每步重新确认。后续授权模式才允许自动推进。模型返回结构化候选动作或停止，严格校验类型、索引、坐标和版本。终止时取消模型请求、原生子进程、计时器和快捷键。
4. 验收覆盖跨 Pane、重复授权、超时、窗口复用、模型取消、第二步陈旧索引、用户中断。自动重试限于只读观察。

### M · Windows 操作后端

1. 优先 UI Automation。已有按钮、空编辑框、纵向翻页。补横向翻页、复选框和选择项。执行前重新读取目标的进程、祖先、运行时 ID、位置、可用性及状态。遇到密码、管理员权限或系统安全界面拒绝。
2. 前台输入另建受限执行器。授权时绑定 HWND、进程启动时间和客户区，切换目标前明确显示应用。切换后复核前台窗口、实际命中窗口、DPI 与遮挡。目标失配返回 blocked。不能直接移除现有 HH 失焦撤销逻辑。
3. 鼠标覆盖移动、悬停、左右键、双击、拖放、滚轮。键盘覆盖 Unicode、独立按键和允许的组合键。按下与释放在一次有界调用内完成，中止时释放本次按下的键。禁止原始脚本和任意命令。应用启动只从用户允许的应用列表选取。
4. 先在 WPF 测试程序验证，再测记事本、资源管理器、Edge、VS Code。分别验证 100%、150%、200% 缩放和负坐标副屏。失败不自动降级为盲点坐标。

### N · 权限和接管

1. 主进程强制只读、逐步、限时任务三档。任务授权只对单个任务、应用及动作类别有效，退出即失效。删除、对外发送、付款、更改权限或提交敏感信息仍需单独确认。无法分类时回到逐步确认。
2. 倒计时出现本机输入、目标变化、锁屏、挂起、会话切换时撤销待执行动作。保留 Ctrl+Alt+Shift+X 和停止按钮。前台模式接入真实键鼠接管，只判断输入来源，不记录键值。接管后等待用户显式恢复并重新观察。
3. 验收包括快捷键注册失败、用户在拖动中接管、挂起后恢复、子进程失联、授权失效和多 Agent 争用。停止后不得继续发动作。已送达操作不可撤回。

## 后续批次

| 阶段 | 实现和交付 | 最低验收 |
|---|---|---|
| O | 扩充 UIA，按需本机 OCR，统一截图像素、窗口客户区与物理屏幕坐标 | 自绘控件、中文、多屏和缩放误差，遮挡时拒绝 |
| P | 仅对授权窗口做内存环形缓存，分块差分、局部裁剪、按需取帧。模型历史最多保留最近三轮图片 | 静态画面无额外模型调用，小弹窗不漏检，停止清空缓存 |
| Q | 动作后等待画面稳定，用 UIA 属性或新截图验证后置条件，重复动作或无进展则停 | 可恢复只读错误，提交超时不重复，终态有证据 |
| R | Playwright 独立浏览器上下文，统一动作返回值，复用审批策略 | 导航、多标签、下载与登录边界，不读取默认浏览器资料 |
| S | 观察、指引、执行三模式。独立高亮层、可移动悬浮条、速度、暂停和停止 | 不抢焦点，不截到自身，四语言和各主题可用 |
| T | 主模型仅接收摘要，视觉模型按需调用。手机审批绑定单次任务和步骤，设备撤销立即失效 | 双端竞争只执行一次，断线默认暂停，无明文截图历史 |
| U | 真实 Windows 应用任务矩阵、长任务、跨应用、异常恢复、安装和升级 | 记录系统版本、模型、成功次数/尝试次数、步骤、耗时、用量和误操作。未实测不标通过 |

## 本地验证与交接

在仓库根目录运行 npm run typecheck、npm test、node scripts/build-electron.mjs、node scripts/remote-beta/check-computer.mjs。修改渲染层后先更新前端构建，再运行 node scripts/remote-beta/verify-workspace.mjs --assistants 和 npm run remote:verify-workspace。检查模拟服务和隔离目录，避免接入实际模型。用 git diff --check 检查空白。

U 完成后重新运行 npm run prepare:remote-beta、npm run remote:verify-installer、npm run remote:verify-installed 和 pwsh -NoProfile -File scripts/remote-beta/verify-overlay.ps1。重算校验文件并替换旧交接材料。正式包不得携带可执行辅助程序。上传前另核对移动网页和官网，禁止沿用旧哈希。

## 2026-12-27 第一批交接点 · 历史记录

本轮只到同一窗口的人工逐步操作。没有自主控制、跨应用执行或任务级免确认。不要将 Beta 2 阶段 K 的安装包或哈希用于发布。

| 项目 | 已实现 | 未完成 |
|---|---|---|
| L | computer_use 仅提交目标，任务互斥，限时 120 秒，单个操作会话最多 8 步。用户点击复查并继续后重新获取同窗预览，清空已选动作和输入。模型建议须重新点击。每步使用轮次校验，结束时只返回状态 | 还没有自动观察与规划循环。起始提案每轮对话只允许一次。超时或中止不代表先前操作没有发生 |
| M | 原有 UIA 功能外增加水平滚动、勾选和取消、单选按钮及标签页选择。原生进程保留控件，主进程比较 PID 和启动时间。每步仍须授权 | 前台鼠标、键盘、焦点切换、应用启动和跨窗口未实现。只读屏幕不允许直接执行 |
| N | 保留倒计时、快捷键、失焦撤销、挂起和锁屏保护。倒计时按 20 毫秒采样指针位置，HH 前台收到 keyDown 时撤销。移动可能在采样间隙漏检 | 这不是全局接管。没有任务级授权、敏感动作分类、暂停后恢复、前台输入仲裁 |

### 前一轮建议（以下方最新交接为准）

1. 先复跑本页命令。重点读 electron/core/computerTask.ts、agent.ts 的 allowComputer、sessionManager.ts 的 localComputer，以及 registerComputerIpc.ts 中的 bound、outcome。新文件尚未提交。保留现有模型和权限选择，不引入固定角色模板。
2. **先做 N 的前台安全状态机，再接 M 的键鼠。** 建议单独建 electron/core/foregroundSession.ts，用假时钟和模拟窗口实现 armed → focusing → active → paused/stopped。以窗口句柄、进程启动时间、用户选中的窗口范围、任务 ID 和不可复用的步骤 ID 绑定授权。只接受从 HH 到指定目标的预期焦点转移。出现第三方窗口或输入则暂停，恢复时重新验证。不要删除 UIA 路径中的 blur 撤销。
3. 前台真实输入和模型输入要能区分，先补接管、焦点变化、停止时释放按键、权限失效等负向测试，再做原生执行。不要只看 GetLastInputInfo，真实用户移动鼠标会使后台自动化测试非确定。隐藏实验室模拟指针仅用于测试，实际软件无测试开关。
4. L 后续将任务累计步数移到 broker，避免重新选窗重置预算。返回累计执行数和终止原因，补充断线、取消时已发出操作的结果不确定测试。再接自动规划，每次观察须遵守用户设置的截图授权。当前没有自动发送下一张截图的许可。
5. 继续 O～U。每完成一批更新本文、HANDOVER.md 和测试证据。旧产物与当前源码不一致。最终重建前更新 scripts/remote-beta/release-notes.md、prepare-release.mjs 和官网功能文案。

### 本轮验收证据

类型检查、前端及 Electron 构建、28 个文件共 264 项应用测试、23 项远程测试通过。独立 WPF 窗口验证点击、中文、双轴滚动、复选框、单选按钮、拒绝旧控件和重复动作。隐藏 Electron 验证模拟指针接管后没有点击、同窗分别批准点击与勾选、第二次预览不自动发图、本地回环模型发起任务与接收取消结果。未验证实际外部模型、用户应用、真实物理接管、标签页、跨屏和睡眠唤醒。没有操作用户真实桌面软件。

## N 阶段更新 · 2026-12-27 历史交接

**当前可验收的范围为 HH 保持前台时的 Windows UI Automation 权限、接管和有限连续翻页。下一步先做 M 的前台执行器与 N 剩余的焦点移交测试。** 不要把本次通过当作通用键鼠或完整 L～N 验收。保持现有版本号，旧安装包继续暂停发布。

- electron/core/foregroundSession.ts 管理 armed、dispatching、paused、stopped。electron/ipc/registerComputerIpc.ts 在 HH 前台监听按键、鼠标按下、滚轮和触摸事件，20 毫秒采样指针，每次派发再核对。倒计时接管中止本次授权，重新取图后手动选择，不能自动恢复。已派发后中止则结果可能不确定。失焦、锁屏、挂起、全局停止仍为终止。
- shared/computer.ts 定义 observe、step、scroll 三种范围。ComputerDialog、ComputerStep 和 actionLabels 已支持四语言。整屏只读。默认逐步确认。仅翻页禁止所有非滚动控件，每次最多批准同一 UIA 元素同一方向 3 页。没有通用应用免审。审批界面与主进程在同一桌面信任边界，模型只提目标。
- electron/core/windowsControls.ts 与 electron/native/ComputerStep.cs 的管道协议同步更新。首条命令新增 count。后续每页由原生端请求 continue，主进程等待 650 毫秒后检查授权、会话、前台和剩余次数。原生端保留元素，复核进程、窗口、控件和滚动百分比，停止于边界，内容无进展或不明时不重试。原生助手与主进程必须同时重新构建。最后一页是否完成仍需手动确认。
- L 补充了 computerTask.ts 的 reserve 和 ProposalReport。单提案 120 秒，跨选窗累计最多 8 步，按批准的上限预留，暂停及提前到边界也不退还。issuedBatches 只表示已发出批次数，reservedSteps 不能作为实际页数。界面的步号是当前选窗内的局部计数，重新选窗不会重置主进程总预算。超时、取消、已发出、执行中断分别供模型判读。
- 本次通过 npm run typecheck、npm run build、npm test（29 个文件 270 项）、npm run remote:test（23 项）、npm run remote:verify-workspace、node scripts/remote-beta/verify-workspace.mjs --assistants 和 node scripts/remote-beta/check-computer.mjs。后两项分别覆盖模拟指针接管、复查、只读界面和两页批准，以及隔离 WPF 三页、拒绝续页、拒绝重复点击。未实测真实键鼠接管、跨屏、第三方应用和睡眠。
- Neon 请从 tests/foregroundSession.test.ts 和 electron/core/foregroundSession.ts 进入。新增独立的预期焦点移交路径和模拟前台窗口测试，保留既有 UIA 的 HH 失焦停止。先验证用户切窗、焦点被抢、取消、失联、物理输入优先、授权过期及按键释放，再把受限输入后端接入 M。不要把 scroll 的多次授权推广到输入或点击。通用任务授权、敏感动作识别及自动规划仍待完成。后续按 O～U 推进。

## M 与 N 前台导航更新 · 2026-12-27 历史交接

已完成可单独验收的手动前台导航子集。M 与 N 的完整目标仍未全部实现。不要上传旧包。

- 侧栏 Computer Use → 窗口权限选择「前台导航」→ 选窗和预览 → 前台导航。仅切换窗口、Page Up、Page Down、Home、End、向上或向下一个滚轮刻度共七项。四语言界面。本模式不提供自动建议，不能批量或坐标输入。每步要求明确审批，结束后手动回 HH。全屏仍只读，其他模式的失焦撤销保留。
- electron/core/foregroundSession.ts 仅在授权的单次动作派发后进入 handoff。registerComputerIpc.ts 只在该阶段允许 HH 失焦。倒计时失焦仍撤销。windowsControls.ts 与 ComputerStep.cs 按模式生成固定菜单，旧 UIA 菜单和前台菜单相互排斥。编译须包含新增 electron/native/ForegroundStep.cs。
- ForegroundStep.Run 在切窗前检查 HH 前台进程、用户输入时间和目标有效性。SetForegroundWindow 被拒绝时不强制切窗。复核前台句柄、进程、窗口位置、按键状态和目标接收者。对焦点窗口定向发送导航键按下与释放，对客户区中心命中的子窗口发送 WM_MOUSEWHEEL。没有 SendInput 或全局按键保持。切窗成功后后续动作仍可能被拒绝，消息返回也不保证界面已滚动。检查和派发并非原子操作，执行结果不确定时禁止盲目重试。
- 已通过类型检查、构建、272 项应用测试、23 项远程测试、隔离 Electron 和工作台回归。scripts/remote-beta/ForegroundFixture.cs 作为 ComputerFixture.cs 的测试依赖，模拟前台拒绝、焦点被抢、输入变化、目标变化、超时。在离屏 WPF 自身句柄上验证实际消息收发。隐藏 Electron 测试隔离了真实桌面失焦，再注入 blur 验证派发前取消。未向用户正在使用的真实应用发送输入。
- **Neon 下一步** 在独立 Windows 测试桌面验证真实 SetForegroundWindow、常用软件的定向消息兼容性、物理接管、焦点切走后再返回、窗口遮挡与跨屏 DPI。尤其留意某些应用会忽略定向键消息以及有后台输入事件时授权被取消。未测试真实焦点转移，勿宣称所有应用可用。保留故障时停止策略。然后补 M 的鼠标定位、悬停及受限点击，再考虑拖拽、快捷键、启动应用。当前不支持通用全局输入或自主跨窗口执行。按原任务书推进 O～U。正式 1.2.7 与 Beta 1.3.0-beta.2 不变。

## M 指针操作交接 · 2026-12-27 · Neon 从这里开始

本次按用户安排在此交接。当前实现是手动授权的受限按钮定位、悬停和点击，仍处于 Windows Beta 开发期。先核对工作树中尚未跟踪的原生、TS、测试和文档文件。不要重置本地更改，不推送或重打包。正式版 1.2.7、测试版 1.3.0-beta.2 均保持不变。不要上传阶段 K 安装包。

### 操作路径与代码

1. Windows 开发版配置视觉助手，侧栏 → Computer Use → 窗口 → 权限 → 指针操作。选窗并预览，选择按钮及动作后审核、倒计时，返回 HH 手动检查结果。四语言已接入。没有提供任意坐标、模型自动建议、远程授权或批量操作。
2. shared/computer.ts 定义 pointer 权限与 hover、buttonClick。ComputerDialog、ComputerStep、actionLabels 展示入口、位置标记和单独警告。electron/core/windowsControls.ts 的 inspectWindow 第三个参数已由布尔改为权限枚举。foregroundSession.ts 和 observation.ts 负责动作范围与单次授权，registerComputerIpc.ts 只在已派发的 hover 期间避免把自身移动当成用户接管。倒计时移动仍撤销。
3. electron/native/ComputerStep.cs 只列出最多 24 个具名、可调用的按钮，每个动作对应本机保留的 UIA 对象。核对根窗口、进程、名称、运行时 ID、范围、祖先链和可见性。ForegroundStep.cs 的 RunPointer 复核前台、输入时间、物理坐标命中窗口与 UIA 元素，遮挡或不匹配时停止。悬停用 SetPhysicalCursorPos，只移动不点击。点击直接调用已确认按钮的 Invoke，不依赖鼠标当前位置。两者分开，不会自动重试。
4. 用户实际移动与最终执行之间存在时间差，UIA 也依赖目标软件。不要承诺绝对无误触或把 issued 当成业务完成。没有实现右键、双击、拖拽、任意快捷键、自动跨应用执行。

### 验证与优先接续顺序

- 通过 npm run typecheck、npm run build、npm test（29 个文件 274 项）、npm run remote:test（23 项）、node scripts/remote-beta/check-computer.mjs、node scripts/remote-beta/verify-workspace.mjs --assistants 和 git diff --check。原生测试包含 WPF 按钮改名与批量拒绝、模拟遮挡、输入变化、悬停与点击互斥。隐藏 Electron 预览因空截图改用模拟 Lumen 画面，原生菜单使用独立 WPF 程序。未让系统指针移动或对真实第三方应用执行点击。
- **第一优先** 在隔离的可见 Windows 测试桌面准备无副作用按钮和点击计数器。先验证前台导航与焦点移交，再测试悬停指针是否停在中心且计数为零、点击计数是否恰好加一。测试 100%、150%、200% 缩放及负坐标副屏。另测倒计时接管、窗口移动、改名、遮挡、失焦、紧急停止与程序退出，失败不得补点。真实结果另记入任务书。
- 此后继续 M 与 N 剩余的输入和安全边界。拖拽必须先设计独立释放保障并通过中途抢占与进程故障测试，再允许真正按下。按任务书顺序推进 O～U。更新交接时注明真实测试和模拟测试的区别。上传工作归 Gemini。

## M～T 合并实现与隔离 Windows 实测记录 · 2026-12-27 · Neon

按任务书要求先执行隔离可见 Windows 实测，随后合并完成 M、N 剩余后端与安全边界及 O～T 核心模块与测试。正式版 `1.2.7` 与测试版 `1.3.0-beta.2` 版本号未改，保留工作区全部未跟踪文件，未打包上传或部署。

### 一、隔离 Windows 11 真实桌面实测结果（`scripts/remote-beta/verify-real-desktop.mjs`）

- **实测环境**：`Microsoft Windows NT 10.0.26300.0`（Windows 11），主屏 `\\.\DISPLAY1` 物理 2560×1440，`AppliedDPI = 120`（125% 缩放），独立可见 WPF Owner + Target 窗口（无副作用按钮与计数，不接触真实用户软件）。
- **实测暴露并当场修复的 3 项真实桌面问题**：
  1. **Per-Monitor V2 DPI 缺失**：原 `hh-computer.exe` 未声明 DPI 感知，在 125%+ 缩放下 UIA 坐标被虚拟化。在 `ComputerStep.Main()` 入口调用 `SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2)` 后，真实 `hover` 指针精准落至按钮物理中心（`btn=(763,272)`，`cur=(762,272)`，误差 `delta=(1,0)` px，点击计数为 0）。
  2. **跨进程 `SetForegroundWindow` 异步生效竞态**：Windows 11 跨进程切窗返回 `true` 后 `GetForegroundWindow()` 存在数毫秒延迟导致误判 `blocked`。在 `ForegroundStep.Window.Activate()` 中增加上限 150ms 的前台确认等待后恢复稳定。
  3. **`GetLastInputInfo()` 后台 HID 持续跳变**：本机空闲时（物理指针静止、无按键）`GetLastInputInfo()` 仍每 ~150ms 递增，导致前台操作 100% 误触发接管取消。`ForegroundStep.Window.LastInput()` 改为检测物理指针位移（>2px）与物理按键/鼠标键状态（不记录键值），既避免误取消又严格拦截图层接管。
- **实测通过矩阵（真实进程与窗口，非模拟）**：
  - 前台 `activate` 真实切换焦点（`fg=1`）、`wheelDown` 送达目标 HWND（`rawWheels=1`；同步记录 WPF 特性：`SendMessageTimeout(WM_MOUSEWHEEL)` 在指针不在窗内时被 WPF 高层 `PreviewMouseWheel` 忽略，`wpfWheels=0`）。
  - 指针 `hover` 落点误差 `(1, 0)` px 且点击数为 0；`buttonClick` 点击数恰好 +1。
  - 负向实测全通过：顶层窗口遮挡 `blocked`（点击数不变）、移动窗口 `blocked`、按钮改名 `blocked`、Owner 失焦 `blocked`、目标窗口退出 `blocked`。

### 二、M～T 增量实现与验收覆盖

- **M（受限物理键鼠与释放保障）**：新增 `electron/native/InputStep.cs`（并入 `hh-computer.exe` 与 `ComputerFixture`），实现有界 `RunDrag`、`RunClick`（右键/双击）、`RunHotkey`（仅允许白名单组合键，显式拒绝 `Alt+F4`/`Win+R`）、`RunKey`、`RunUnicode`，全部具备 `try/finally` 强制释放已按下按键/鼠标键及中途物理接管检测。`ForegroundFixture.cs` 实测中途接管拖拽自动松开左键、热键中断自动松开修饰键、危险热键零按键。
- **N（三档权限、限时任务授权、敏感拦截与暂停恢复）**：新增 `electron/core/computerPolicy.ts` 与 `tests/computerPolicy.test.ts`，实现 `observe` / `step` / `task`（绑定单任务、单应用、单类别、限时与步数上限，过期/撤销立即失效）；中/英/日敏感动作分类器（删除、发送、支付、权限/密码及无法分类动作强制回退逐步确认）；允许启动应用白名单校验（拒绝 shell 与提权工具）；`ForegroundSession` 增加 `paused` 后必须显式 `markReobserved()` 才允许 `resume()`。
- **O（UIA 扩充、本机 WinRT OCR 与统一坐标）**：`ComputerStep.cs` 扩充 `Hyperlink`、`MenuItem`、`ListItem`、`TreeItem`；新增 `electron/core/computerCoordinates.ts`，统一截图像素、客户区 DIP 与物理多屏坐标（含 100%/125%/150%/200% 缩放与负坐标副屏测试及遮挡判定），并提供按需内存级本机 Windows `OcrEngine`（不落盘）。
- **P（授权窗口内存环形缓存与分块差分）**：新增 `electron/core/computerFrameCache.ts` 与 `tests/computerPerception.test.ts`，单窗口绑定环形缓存、32×32 分块差分（静态帧零额外模型调用、24×24 小弹窗精准检出并输出局部裁剪框）、模型视觉历史最多保留最近 3 轮图片、`clear()` 清零像素缓冲。
- **Q（后置验证与停滞保护）**：新增 `electron/core/computerVerify.ts`，实现只读重试 `retryReadOnly`、帧稳定等待 `waitForStableFrame`、UIA 优先/帧差分兜底后置验证 `verifyPostcondition`、重复无进展及提交超时永不重试的 `ProgressLoopGuard` 与终态证据。
- **R（隔离浏览器上下文）**：新增 `electron/core/computerBrowser.ts` 与 `tests/computerVerifyBrowser.test.ts`，隔离配置与独立下载目录（不读默认浏览器资料），校验 URL 协议边界、登录/支付页确认、密码页禁止自动填写、可执行下载拦截、多标签上限，并复用 `ComputerPolicyManager` 与统一 `ActionResult`。
- **S（观察/指引/执行三模式与悬浮条）**：新增 `electron/core/computerOverlay.ts`（`focusable: false` 不抢焦点、`excludeFromCapture: true` 不截到自身）与四语言/四主题可拖动悬浮控制条 `src/components/ComputerOverlayBar.tsx`。
- **T（主模型摘要隔离与双端竞争仲裁）**：新增 `electron/core/computerSync.ts` 与 `tests/computerOverlaySync.test.ts`，主模型摘要剥离所有 base64 截图；`DualEndApprovalCoordinator` 绑定单次 `(taskId, stepId)`，桌面/手机竞争原子首胜单次执行、设备撤销立即失效、断线默认暂停。

### 三、U 阶段实机矩阵与安装/覆盖验收（2026-12-27）

- **已接入主进程运行态**：`Observation` / `registerComputerIpc.ts` / `preload.ts` 已接入 `ScopedFrameRingCache`（停止即清零）、`ComputerOverlayController`、`ComputerPolicyManager`、`computer:ocr`（按需本机 WinRT OCR）与 `computer:classify`（敏感动作分级）。
- **新增 U 实机验证脚本**（`scripts/remote-beta/verify-u-matrix.mjs`，Windows `10.0.26300`，125% 缩放，无副作用隔离环境）：
  1. **本机 WinRT OCR 实测**（`O-Real-WinRT-OCR`，1/1 通过，452ms）：内存生成高对比 PNG，调用 Windows 内置 `OcrEngine` 识别出 3 个词框 `"Half Harness Preview"`，坐标均在 0–100 范围内，零落盘。
  2. **真实 Windows 记事本实测**（`U-Real-Notepad-Inspect`，1/1 通过，5085ms）：启动隔离临时空文件 `notepad.exe`，`hh-computer.exe` 成功匹配真实窗口标题并返回 7 项前台导航动作与 17 个 UIA 控件，结束后自动清理临时进程。
  3. **真实 Playwright 隔离浏览器实测**（`R-Real-Playwright-Isolated-Browser`，1/1 通过，16163ms）：使用 `playwright-core` + 本机 Edge 无头隔离上下文（`browser.newContext()`，不读默认资料），接入 `IsolatedComputerBrowser` + `ComputerPolicyManager` 完成双标签、真实 DOM 点击、登录页边界拦截、真实 `<input type="password">` 禁止填写、`file://` 与 `.exe` 下载拦截，误操作 0 次。
- **安装、升级、回切与重打包验收**：
  - `npm run prepare:remote-beta` 已重建 `release/v1.3.0-beta.2/assets/Half-Harness-1.3.0-beta.2-unified-beta-Setup.exe`（144,181,309 字节，SHA-256：`a32dcb5e6ade13ee51a6ae157d65adbc17667b93d691b6644203183d54a78366`，取代阶段 K 旧哈希 `a4425996...`），离线 Beta 发现与四段 Range 校验通过。
  - `npm run remote:verify-installer` 通过（全新安装、三处真实 `.lnk` 快捷方式、短暂锁重试、同目录升级、静默更新与持续锁预检）。
  - `npm run remote:verify-installed` 通过（`1.3.0-beta.2` 全新安装、隐私注册表与右键菜单、加密中继配对/续传/审批、`1.2.7` ↔ `1.3.0-beta.2` 双向覆盖切换、`1.3.0-beta.1` → `1.3.0-beta.2` 升级与重启校验）。
  - `scripts/remote-beta/verify-overlay.ps1`（UTF-8）通过：`1.2.7` → `1.3.0-beta.2` → `1.2.7` 载荷覆盖与通道校验通过，确认正式包不含 `hh-computer.exe`。
  - 全量验证通过：`npm run typecheck`、`npm run build`、`npm test`（33 文件 292 项）、`npm run remote:test`（23 项）、`npm run remote:verify-workspace`、`node scripts/remote-beta/check-computer.mjs`、`node scripts/remote-beta/verify-real-desktop.mjs`、`git diff --check`。
- **仍未实测边界（不标通过）**：真实多物理显示器与 150%/200% 实时切换、资源管理器/VS Code 跨应用长任务、真实外部付费视觉模型调用、以及干净物理机双击安装与公网发布（上传与部署仍由 Gemini 负责）。
- **后续品牌命名约定**：Computer Use 后续对外与界面名称统一采用 **`HalfSky`**，并配合功能副标（如侧栏提示 `HalfSky · 桌面操控` / `HalfSky · Computer Use`，弹窗主标 `HalfSky` + 现有状态胶囊），留待后续版本统一替换。
