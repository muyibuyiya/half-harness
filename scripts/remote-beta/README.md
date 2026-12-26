# HH Remote Beta 本地验证

**当前邀请测试使用 V2 统一入口。** 用户操作见 [Windows 内测包](#v2-邀请制-windows-内测包)。本页前半部分保留早期本地实验记录。首次连接按桌面设置中的「登记电脑 → 选择权限 → 手机配对」进行。电脑邀请码仅供登记，手机输入六位配对码。固定入口为 https://remote.relay-beta.halfharness.cn/ 。

## 准备 Windows 预发布

使用 Windows x64、Node 24 和项目锁文件，在仓库根目录执行以下命令。

```powershell
npm ci
npm ci --prefix scripts/remote-beta
npm run typecheck
npm test
npm run remote:test
npm run build
node scripts/remote-beta/verify.mjs
npm run prepare:remote-beta
```

- 正式版本读取 package.json 的 version。邀请测试读取 remoteBetaVersion，当前为 1.3.0-beta.1。Beta 的临时构建位于 release/.unified-build，不改写常规 dist 和 dist-electron。
- 准备命令会生成安装包、按字节计算 SHA-256，然后通过本地模拟的 GitHub 接口让应用更新器分片读取真实安装包，核对版本、哈希及通道切换。命令不会启动安装器或上传文件。只更新说明时，可对本批次已有安装包执行 node scripts/remote-beta/prepare-release.mjs。
- 预发布只附加 release/v1.3.0-beta.1/assets 中的两个文件。RELEASE_NOTES.md 用作正文，GEMINI_HANDOFF.md 仅供内部交接。不要修改校验文件的换行、文件名或正文中的哈希行。安装包重建后整套替换。
- 官网项目的 functions/api/beta.js 固定当前标签，后续换版同步更新脚本及 scripts/beta-test.mjs。仅在预发布状态、文件名、下载地址、附件摘要和发布正文一致时展示下载。正式下载沿用 latest。另需完成文末验收。

## 历史实验与本地调试

本目录独立于正式客户端。默认使用回环或 SSH 隔离隧道。维护者公网试点默认提供 Lumen，电脑面板支持主动选择单会话只读共享，不要把真实项目验证端口直接代理到公网。

在项目根目录执行 `npm ci --prefix scripts/remote-beta --ignore-scripts`，然后运行 `node scripts/remote-beta/bridge.mjs`。输入 `pair` 生成一次性链接与二维码。回环地址只能在同一台电脑访问。用普通浏览器打开完整链接，点击配对，核对浏览器与终端的六位数字，在本机终端输入 `approve 六位数字`。链接和待审批请求各有五分钟有效期。新链接会作废旧邀请和未完成请求。输入 `list` 列出当前项目已配对设备，用 `revoke 设备ID` 撤销单台设备，Ctrl+C 停止。重启后原浏览器直接访问 http://127.0.0.1:17862 即可。

## Windows 私有链路

`node scripts/remote-beta/windows.mjs <tunwg.exe路径>` 只接受已锁定摘要的 tiann/tunwg v26.08.03+122a6d0 Windows x64 文件，固定使用 relay-beta.test、SSH 回环转发、本机开发证书和 Lumen 模拟数据。前置条件为本机 127.0.0.1:443 已经通过 SSH 转发至隔离的开发中继。中继只绑定服务器回环地址。保留专用密钥目录和 17865 转发目标，才能复用同一来源。不要把开发证书模式用于公开中继。

手机网页包含 manifest 与 192/512 图标，入口为 /。首次链接通过 URL 片段传递邀请，页面读取后移除。配对凭据取决于浏览器的存储空间。独立安装的主屏应用与原浏览器可能隔离，需在计划长期使用的环境里配对，尚未完成真机安装和扫码验证。

可选参数为 HH 数据目录和单个项目 ID，两者需同时提供。只读取 sessions-index.json 及会话文件，按索引顺序取最多 30 条对应项目未归档会话。返回项目名、会话标题、更新时间、分屏数。标题也可能包含隐私。不会执行任务、读项目源文件或发送聊天正文。当前每次刷新同步读取文件，仅用于小型测试数据。

浏览器在 IndexedDB 中保存不可导出的 Web Crypto 私钥。电脑在用户主目录的 .hh-remote-beta 中按访问来源与项目存储可信公钥，不自动到期。每次取摘要使用一次性随机挑战，30 秒过期。断线后每 5 秒重试，前台每 30 秒更新，切到后台清空页面摘要。撤销后新请求立即被拒绝，已展示的内容要等刷新或离开页面才消失。清除站点数据、不同浏览器或来源可能需要重新配对。

自动化测试使用隔离的临时目录与模拟数据，无需启动上述服务。

```sh
node --test scripts/remote-beta/bridge.test.mjs
node scripts/remote-beta/verify.mjs
```


## 维护者公网试点

panel.cjs 在独立 Electron 窗口显示本地生成的短期邀请二维码，并由电脑端核对六位数字、批准或撤销。pilot.mjs 为命令行入口。两者仅用于已有 hh-beta 管理权限的测试电脑，使用严格 SSH 主机验证读取试点配置，不可作为面向普通用户的分发方案。不要将服务器凭据、联系方式或本地密钥目录提交到仓库。仅允许固定摘要的 Windows x64 客户端和固定回环目标。公网模式不启用开发证书选项。

扫码后在同一普通浏览器收藏不含邀请片段的首页。保留电脑上的窗口和网络连接。关闭窗口可停用本地访问，重新打开后若域名、浏览器存储和授权都保持不变，无需重新批准。撤销设备后下次请求会被拒绝。请勿在配对期间分享二维码或截图。

### Remote Beta 移动端 M1 / M2
- 已有手机配对并成功打开旧版。当前试点保持原来源与设备授权，刷新原页面体验新版。仅 demo 标志启用 Lumen 模拟对话，真实项目仍只读摘要。模拟发送、草稿、分屏和阅读位置仅在页面内存保留，刷新丢弃，外观保存在本浏览器。未接入模型、远程命令或真实会话。
- 使用 node --test scripts/remote-beta/bridge.test.mjs 和 node scripts/remote-beta/verify.mjs 验证授权、触摸横滑、代码滚动区域、单分屏、草稿与滚动位置、模拟发送、重连和撤销。需真机复核 Safari 键盘、系统边缘手势及锁屏恢复。静态资源在启动时加载，更新后重启测试面板。正式客户端与版本号未改。

### Remote Beta M3 · 单会话只读预览与 Markdown
- M3 初始公网面板固定为 Lumen，后续已增加可选的只读共享。右上角更多菜单的「体验流式回答」在当前页播放预设文本。无需重新配对，不调用模型，不读取真实数据。Markdown 使用本地依赖打包，支持标题、列表、代码、表格和引用，链接和图片只保留文字，不执行内嵌 HTML。
- 真实读取仅给未打包的开发版使用。项目根目录先 npm ci --prefix scripts/remote-beta --ignore-scripts。指定 HH_READER_PROJECT 与 HH_READER_CONVERSATION 两个环境变量为同一开发配置下的项目 ID 与会话 ID，在交互终端运行 npm start。只在 127.0.0.1:17867 监听。输入 pair，在同机浏览器打开一次性链接，核对并输入 approve 六位码。授权按数据目录、项目和会话隔离，旧摘要权限不继承。list 和 revoke 设备ID 可管理设备。退出后移除这两个环境变量。不要把此端口转发到公网。
- 桌面保存记录结合 SessionManager 的 run_start、text_delta 和 run_end，前台约每 800ms 发起一次签名轮询，无更新时仅返回未变化标志，有变化时发送受限快照，页面仅重绘变化行。最多 8 个非临时分屏，每屏最近 40 条、合计 32000 字符，单条最多 16000。只保留用户与助手正文，不传工具记录、推理字段、图片、压缩摘要与带来源的内部转发。正文可能仍包含敏感内容。此阶段无远程写入。
- npm run typecheck、npm run build:electron、node --test scripts/remote-beta/bridge.test.mjs 与 node scripts/remote-beta/verify.mjs 已通过。使用隔离数据和模拟事件验证授权、片段更新、Markdown、滚动位置、撤销及模拟演示。尚未用真实用户会话或在线模型联调，未接通真实项目公网访问。

### Remote Beta · 手机查看已保存会话
- 更新后 Windows 维护面板每次启动默认只提供 Lumen。电脑点击「选择已保存会话」从本机 Half Harness 的会话索引里选一条，核对范围后开启。项目会话和独立对话均支持。只允许同时分享一条。已归档、缺失、超过 32 MiB 或没有常驻分屏的记录不列出。
- 公网只读入口为同域 /read/ 加会话标识。首次需使用该会话新二维码、手机申请、电脑核对六位数字并允许。请在原浏览器收藏只读页面。授权按设备、配置目录、项目和会话隔离，Lumen 使用原来的配对。停止共享或关闭面板后，电脑不再提供这条会话的数据，手机下次检查时清空内容。停止共享保留授权，重开同一会话后可在原浏览器刷新收藏页；希望取消长期授权请在共享面板撤销对应设备。已被设备阅读或另行保存的内容无法收回。
- 安装版约每 5 秒检查已保存正文，内容发生变化时返回受限快照。没有尚未保存的生成片段，不开放执行命令、发送、停止任务或审批。只读正文仍可能包含敏感信息。开发版内存事件读取仍限 127.0.0.1:17867。
- 已验证本机索引和本地正文投影、模拟数据配对与更新、停止和复用授权、范围隔离、未启用地址拒绝访问及公网脚本一致性。实机查看需本人选择会话、在电脑确认授权后核对。

### Remote Beta · 移动端设置
- Lumen 主页右上角和侧栏新对话共用入口，仅在模拟模式可用。共享会话继续只读。侧栏左下角打开移动端设置，提供四种外观、六种主题色和四档正文字号，在当前浏览器保存并兼容旧版主题。浅色和深色保留单色标志。体验流式回答移至移动端设置底部。
- 已验证设置刷新保留、两个模式的入口权限、配对恢复和只读同步。HH_DEMO_SHOT 额外生成 .settings.png。

### Remote Beta 阶段 D · 只读工作台
- 当前维护面板点「选择共享范围」，多选指定项目或全部项目（含未来项目），独立对话单独勾选。单会话入口保留，沿用原正文授权。项目范围按电脑目录、项目集合、全部项目开关、独立对话开关、实时或已保存模式分别配对。每次仅开启一个真实范围，启动仍默认 Lumen。停止共享不删除授权，重新开启同一范围后可复用该范围已授权的浏览器。
- 手机侧栏支持项目折叠、最近对话、项目及标题搜索。只加载当前会话的受限正文快照，手机选择不会切换桌面页面。项目模式每条助手消息最多显示 16 项工具名称与状态、16 项文件名和增删行数。默认折叠，省略参数、结果、目录、原始 Diff 及推理字段，正文和文件名仍可能包含敏感信息。延续每屏最多 40 条与字符上限。
- 安装版独立面板每 5 秒检查已保存内容。开发版维护者可先关闭独立面板，设置 HH_REMOTE_BETA_PANEL=1 再 npm start，由未打包的 Electron 主进程启动面板，复用现有 SSH 和 tunwg 依赖。选择项目范围后接收运行事件，空闲约 5 秒刷新，运行期间约 800ms 轮询，内容变化时返回受限快照。命令行单会话本机验证仍独立。关闭面板即停用共享。尚未集成面向普通用户的中继凭据分发。无写操作，未改版本号。
- 已通过 typecheck、build:electron、bridge.test.mjs 五项与 verify.mjs 五阶段。已用本地安装版索引验证项目与独立对话筛选。开发版实时事件使用隔离数据验证，真实模型和真机项目级配对尚需联调。首次面板启动出现 SSH 255，单独检查可连接。已添加有限重试和分类提示，重新启动成功，公网静态文件校验通过。

### Remote Beta 阶段 E · 开发版双向控制
- 先结束独立测试面板并退出使用同一数据目录的桌面版，在项目根目录用 PowerShell 执行 `$env:HH_REMOTE_BETA_PANEL='1'; npm start`。保留已有 SSH 与 tunwg 环境。电脑「选择共享范围」选测试项目，默认仅查看，可改为对话控制或对话控制及单次文件审批。每种范围与权限独立配对。安装版独立面板与单会话只读入口不开放控制。
- 手机向当前会话的指定分屏发文本，支持排队、撤回编辑、立即发送并中断、停止。从已有会话新建同项目对话可选已启用的非 CLI 模型，工具权限初始只读。远程运行权限上限为询问审批，同时受项目和分屏限制。提交可能产生模型服务费用，停止共享不会取消已提交任务。手机排队条目仅保留在当前页面和当前运行期间，重连、切后台或任务轮换后应在桌面核对队列。未收到回执先核对桌面，避免重复提交。
- 审批权限允许查看符合条件的 edit_file / write_file 单文件 Diff 并单次批准，可能包含敏感内容。触发拒绝规则、缺少 Diff、超过 12000 字符或其他类型操作不能在手机批准。控制指令绑定设备签名、挑战、域名、授权范围，校验目标会话、分屏和运行状态。未开放通用 IPC 或远程终端。
- 验证顺序为 npm run typecheck、npm run build、npm test、node --test scripts/remote-beta/bridge.test.mjs、node scripts/remote-beta/verify.mjs。200 项 Vitest、6 项桥接测试与 6 阶段 Electron 检查通过。桌面测试加载构建后的真实 renderer 和 preload，模拟主进程 IPC，手机测试用隔离数据和模拟调度。尚未进行真实模型或手机公网控制联调。未更新版本、安装包或发布。

### Remote Beta · 真机联调入口
- 先关闭独立 Remote Beta 面板。构建后用 node_modules/electron/dist/electron.exe scripts/remote-beta/device-lab.cjs 启动，附加 --check 可只测桌面到本机模型的 Neon 回复，不连接中继。已实测回执、流式回复和公网 demo.js 一致性。
- 每次新建临时 Electron 数据目录和 Lumen Lab 项目。只配置回环模拟模型，测试资料保留在系统临时目录。沿用 pilot 的隧道、证书及 17866 端口，香港 edge 仅允许原设备域名，不要并行运行独立面板。授权绑定目录，重建实验环境需重新配对。
- 选择 Lumen Lab 和对话控制及单次文件审批，确认范围后扫码核对数字。任意文字测试回复，「长回复」约 17 秒，「测试审批」只请求写入测试项目 lab-note.txt。手机配对与审批需操作者真机验证。结束请关闭联调面板与实验桌面，旧的只读共享不会自动恢复。

### Remote Beta 阶段 F · 断线恢复与桌面队列
- 开发版在 PowerShell 中设置 `$env:HH_REMOTE_BETA_PANEL='settings'` 后运行 `npm start`，在「设置 → 常规 → 远程控制 · Beta」按需打开面板。值为 1 仍随开发版启动。关闭面板后可重新打开，需重新选择共享范围。未打包且显式启用才显示入口。真实模型沿用桌面项目、分屏和已启用的非 CLI 服务，需维护者 SSH 和 tunwg，不能与实验面板同时占用同一隧道。正式安装版没有开启。
- 同一设备、浏览器、站点、桌面配置目录、项目范围与权限沿用已有授权。撤销仅影响当前范围及权限，其他范围需分别管理。锁屏或断网清空可见内容，恢复前台或联网后重新验证。断线和暂时停止共享会按 1 至 15 秒退避重试。切换会话或暂时离线时最多留存 32 份分屏草稿，仅在页面内存中保留，刷新或撤权不恢复草稿。当前标签页只在 sessionStorage 记录会话标识。
- 阶段 E 对队列的限制已更新。手机重新连接、刷新或运行轮换后从桌面获取同权限范围、同设备的待发送消息，桌面进程退出仍会丢失内存队列。回执丢失时仅尝试查询原指令结果，绝不自动再次执行。指令去重与回执只在当前共享进程中保留 5 分钟，未确认时仍应核对桌面。已开始的任务不会因撤权或停止共享自动取消。
- 通过 typecheck、build、200 项 Vitest、7 项桥接测试、6 阶段 Electron 验证和 device-lab.cjs --check。覆盖丢回执只执行一次、离线恢复、刷新恢复队列、设备隔离和重新共享。当前运行的旧实验窗口未重启，F 版仍需真机验证锁屏、切网、外部模型和公网审批。未修改版本、安装包或云端配置。

### 阶段 F 真机验收 · 内嵌运行环境（取代上文常规页及自动弹窗入口）
- 参考本机 Antigravity 设置分组，开发版「设置 → 系统与扩展 → 运行环境」直接提供开关、设备别名、一次性邀请二维码和复制链接、配对核对与当前范围授权撤销。远程共享时标题栏显示共享中或等待配对，点击可返回管理。关闭设置不结束共享，关闭开关或完全退出才停止。旧独立只读维护面板保留，不可与集成共享同时占用端口。
- 未打包且 HH_REMOTE_BETA_PANEL=settings 或 1 时才有入口。两者默认均不开中继，启用前需选择范围和权限，在电脑确认后才连接。未添加系统密钥、环境变量或 WSL 管理，未修改正式版安装目录或版本号。
- 运行 node_modules/electron/dist/electron.exe scripts/remote-beta/device-lab.cjs 打开隔离的 Lumen Lab 模拟项目，自动定位到运行环境页。每次重建测试环境有独立数据目录，需重新配对。同一环境内关停后再开相同范围与权限可复用授权。手机端设置中可见设备名。测试时不要分享邀请或配对数字。
- 通过 typecheck、build、8 项桥接测试、6 阶段 Electron 验证及 device-lab.cjs --check。已使用模拟中继验证新邀请替换、核对、授权恢复及撤销，模拟界面验证选范围、开关和二维码渲染。旧版实验实例已退出，新版实验桌面已启动。新界面公网配对、手机锁屏切网与真实付费模型尚未验证。

### 阶段 F · 全范围确认、手机输入配对码及固定入口（替代前一节配对流程）
- 在「设置 → 系统与扩展 → 运行环境」直接点开关。HH 内置对话框确认全部项目和独立对话（包括未来新增），默认仅查看，另可选对话控制、对话控制及文件审批。取消时不启动中继。原独立只读测试面板保留旧流程。
- 集成版二维码和一次性链接仅携带随机邀请，手机输入电脑端另行展示的 6 位数字后自动完成授权。不需电脑二次点击。约 5 分钟、单次有效、5 次错误后失效。已授权设备仍需完成设备签名验证。设备地址 /remote 跳转至当前桌面共享范围，授权随范围、权限和配置目录隔离。实验版新临时目录需重新配对。
- 官网目录 D:\AGY\Half Harness Website 增加 remote/index.html、remote/portal.js、Vite 多入口和 jsqr 依赖。需 Gemini 按原流程构建发布，未上线。发布后 /remote/ 内扫码或粘贴邀请，在同一浏览器再次打开官网入口自动跳转至本地保存的中继域名 /remote。/remote/?pair 可切换或忘记地址，忘记地址不会撤销设备权限。手机相机直接扫码绕过官网，不会写入官网站点的本地存储。官网不会存储配对码、邀请或设备密钥。
- 已验证桌面内置确认与取消、手机错误后正确输入、旧链接失效、次数上限、撤销和固定地址恢复。官网构建、既有验证及模拟二维码帧、域名校验、地址恢复通过。官网实际相机扫码和新版公网配对待真机验证。

### G1 / G2 · Windows x64 小范围内测

- 正式包保持原命令和版本。另运行 npm ci --prefix scripts/remote-beta，按 ops/build-client.sh 在独立 Linux 构建目录编译固定版本，把 hh-tunwg.exe 与 NOTICES.txt 放入本地 release/remote-beta-tools，再运行 npm run package:remote-beta。该包带 hhRemoteBeta 标识，运行环境开关默认关闭。退出原 HH 后再启动同一用户的 Beta，沿用桌面数据。
- 用户确认后，通过 HTTPS POST /issue 取得设备凭据。Windows safeStorage 加密保存在 userData/remote-beta-v1/device.bin。请保留整个目录，其中还有隧道身份、证书和手机授权。原试点域名切换到新域名需重新配对一次。关停后不自动开启共享。
- 设备客户端只用 Let's Encrypt，无需联系邮箱，无 ZeroSSL 回退。首次配对前要等 HTTPS 探测成功。设备域名会公开。请勿上传本机状态或凭据。当前仅限试点网络，未开放公共注册。
- 本地验证用 node --test scripts/remote-beta/*.test.mjs 和 node scripts/remote-beta/verify.mjs。公网检查使用 Electron 运行 check-package.cjs，参数是构建产物的 resources/app 目录。该检查使用临时目录内独立的空工作区，会实际注册设备及申请证书，请复用测试目录。

### G3–G8 当前验收范围

Windows x64 执行 npm run package:remote-beta:installer。Beta 与正式版打包目录和安装包文件名分开，安装时沿用原程序目录及用户设置。测试版安装包带 -remote-beta-Setup.exe 后缀。更新通道在设置的常规页选择，只有安装后才切换实际功能。Beta 更新查找本仓库最近 50 条 Release 中标为 prerelease 且版本为 vX.Y.Z-beta.N 的项目，按 SemVer 选取，安装资产必须来自同一标签。正式通道继续使用 latest。发布前需使包版本、标签及校验值一致，当前 1.2.7 本地包不可当作新的公开版本发布。

旧版 -remote-beta 包走 G1/G2 试点。统一入口的 -unified-beta 包单独构建，见下文。先 npm ci --prefix scripts/remote-beta 再 npm run build。以下命令均仅使用模拟数据或本机回环。

- node scripts/remote-beta/check-lab.mjs 验证运行环境开关、二维码、关闭再开、模拟模型以及输出管道提前关闭。优先使用这个 Node 启动器，避免 PowerShell 提前结束 GUI 进程的输出重定向。
- node scripts/remote-beta/verify.mjs 验证桌面与手机业务，包括统一入口端到端消息测试。
- node --test scripts/remote-beta/*.test.mjs scripts/remote-beta/relay/*.test.mjs 覆盖配对、凭据、访问控制、密文、限流及断线行为。
- node scripts/remote-beta/relay/load.mjs 创建 100 条桌面连接，交换 500 条 4 KiB 模拟回复并核对设备归属。结果不可外推至公网。
- npm run remote:soak 仅使用本机回环，默认持续 300 秒。也可以用 npm run remote:soak -- 1800 延长到 30 分钟。独立中继进程使用 112 MiB V8 老生代上限。100 台模拟电脑每半秒分批交换 25 条 4 KiB 合成回复，每 50 轮让 10 台电脑重连。逐条核对设备与轮次，结束检查连接数和待处理数。只统计该 Node 进程，未模拟网关、外网、容器 CPU 限制和真实项目内容。
- 使用 Electron 运行 scripts/remote-beta/device-lab.cjs --encrypted 可在隔离的 Lumen Lab 打开本地原型。只监听 127.0.0.1，二维码仅用于本机测试，不可用于外网。

原型以每台桌面的 WebSocket 长连接转发浏览器请求。二维码片段传递桌面公钥和邀请，手机另输六位码。JWE 封装消息，沿用手机签名、一次性挑战、桌面权限检查与撤销。中继可观察设备路由、来源、时间及报文大小。浏览器仍信任网页代码的发布方。本机同进程实验与独立公网试点均未通过生产安全审查。放量前需完成可信前端分发审查、撤销后重新登记流程、密钥恢复及迁移、时钟偏差、网络切换和公网负载验收。请勿将实验 HTTP 服务直接对公网开放。

### V2 香港受限联调

旧版 Windows 内测包仍连接上一代服务。V2 的模拟联调使用单独的 Lumen Lab 配置和模拟模型。只有事先登记的开发机可以连接。先在项目根目录运行 npm ci --prefix scripts/remote-beta 和 npm run build，运行 npm run remote:trial 打开实验桌面，手动确认开启共享。手机打开 https://remote.relay-beta.halfharness.cn/ 扫码或粘贴一次性链接，并输入电脑显示的配对码。不要上传或转发配对链接。相同浏览器、电脑身份、权限和共享范围可复用授权。另配设备可访问 /?pair=1。关闭分享或退出实验桌面后不可访问。

- 完全退出实验桌面后可运行 npm run remote:verify-trial。此命令实际使用公网，会暂时占用测试身份。它只发送合成测试数据，使用内存浏览器和合成视频，不访问摄像头。不要在真机使用期间运行。
- 开发机身份由 relay/enroll.cjs 在 Electron 中创建，密钥和令牌受系统加密存储保护。注册只用 registration.json 的路由 ID 与令牌摘要。严禁复制或上传整个配置目录。不要与正式用户数据混用。
- node scripts/remote-beta/relay/build.mjs 生成 release/hh-v2-service，只有网关接收代理转发。生产入口使用 WebSocket 桌面连接及 HTTPS 手机请求，设备身份登记由运维管理。公网部署前端、密文转发和受限登记服务。保持网关和静态资源发布可信，不能向第三方分发带有测试凭据的客户端。

### V2 邀请制 Windows 内测包

使用 Node 24，在根目录执行 npm ci --prefix scripts/remote-beta 和 npm run package:unified-beta:installer。生成独立的 -unified-beta 目录和安装程序，包内标识为 hhRemoteBeta 和 hhUnifiedRelay。旧版 -remote-beta 和正式版沿用原命令。V2 不带 tunwg、服务器管理脚本或预置凭据，每台电脑无需独立域名或证书。

1. 退出正在运行的 HH，再从新目录启动 Half Harness.exe。该程序沿用当前用户的桌面数据。仅需模拟项目时使用上面的 remote:trial。
2. 管理员在配置过 hh-beta SSH 的电脑上运行 scripts/remote-beta/relay/issue-invite.cmd，确认后生成 15 分钟有效的单机邀请码。不要把邀请码放进安装包、工单或日志。
3. 在设置 → 运行环境输入 HH2- 开头的邀请码并登记一次。网络中断可在有效期内用原码和原配置重试。密钥由 Windows safeStorage 加密，保存在 userData/remote-beta-v2/relay-host.bin。保留 Local State、registered.txt 及 devices 目录。登记成功不自动共享。
4. 开启远程控制，确认全部项目、独立对话及未来新增内容的访问权限，默认仅查看。手机打开 https://remote.relay-beta.halfharness.cn/，扫码并输入电脑显示的六位配对码。旧试点与新版电脑身份不同，首次需要重新配对。手机授权、电脑登记和临时共享开关彼此独立。
5. 管理员在服务器 hh-v2-service 目录执行 sudo docker compose exec -T relay node /app/relay.mjs issue 15。可设 1 至 1440 分钟。子命令 list 仅列出邀请码登记的活跃电脑 ID，revoke <ID> 永久撤销该 ID。核对该电脑 remote-beta-v2/registered.txt 后再操作。服务每 3 秒刷新并切断无效连接。撤销后旧身份不能复用。如需解除某部手机，请在桌面「运行环境」检查浏览器列表。「撤销当前授权」只移除当前共享权限。「撤销全部权限」在共享关闭时也可使用，确认后撤销该浏览器在此电脑上的三种 V2 授权，并使未使用的配对码失效。其他浏览器和已提交的任务不受影响。
6. 服务保留只读 registry/hosts.json。accounts 目录需由容器用户 1001 独占可写，备份时应包含 devices.sqlite 的一致性快照。登记接口仅接收短 JSON，按来源与全局限流。邀请码和令牌只保存摘要。登记总上限含原试点共 100 台，属于内测名额限制，未验证公网同时在线容量。
7. 运维验证用 node scripts/remote-beta/relay/verify-registration.cjs。要求已经构建新版目录并有 hh-beta SSH 权限。它会实际签发一张短期邀请，使用临时空配置和成品模块测试连接，结束时撤销临时身份。不要在用户环境自动执行。

### V2 发布前验收

- 先执行 npm run prepare:remote-beta。预发布应使应用版本 X.Y.Z-beta.N、预发布标签 vX.Y.Z-beta.N、安装包 Half-Harness-X.Y.Z-beta.N-unified-beta-Setup.exe 和该文件的 SHA-256 一致。更新器按标签和文件名匹配完整下载地址，同一标签同时提供旧版和 V2 时优先 V2。正式通道排除两种 Beta 包。早期客户端可能没有通道选择或仅能识别旧命名，不能直接假定支持自动迁移。
- npm run remote:verify-workspace 使用实际桌面主进程、渲染器、回环模型和本机加密中继，读取即时生成的二维码，在隔离浏览器内配对。验证 Chromium 离线请求失败、恢复后草稿保留、桌面 resume 事件后重新连接、写入拒绝与单次批准的文件结果、关闭共享后唤醒不重启。只操作临时项目。
- 先确认本机 release 下有 version 对应的正式版及 remoteBetaVersion 对应的 -unified-beta 安装程序，然后执行 npm run remote:verify-installer。测试程序与安装器共用 WPF 源码和编译脚本，在独立临时目录中操作安装和更新按钮，检查已有路径、通道文字、桌面及开始菜单实际快捷方式、静默更新和启动目标。测试用内存注册表及模拟进程，不启动实际应用，也不注册系统集成。正式打包不包含测试入口。测试还覆盖可执行文件短暂占用后的重试与持续占用时的中止。不要将 scripts/remote-beta/installer-check.cs 加入生产编译。
- 在 PowerShell 7 中从项目根目录执行 .\scripts\remote-beta\verify-overlay.ps1。默认读取 release 中的当前版本正式与 V2 安装包，也可用 -StableInstaller 和 -BetaInstaller 指定可信本机包。检查安装器嵌入的通道标识，再使用 SubStream 与 AssetCleanup 做临时目录覆盖，验证正式 → Beta → 正式、用户文件保留及原主进程脚本恢复。该检查不运行安装界面或注册系统集成，不检验旧安装包卸载残留。正式包覆盖后可能保留未引用的 Beta 模块，功能由新包标记控制。
- 真机验收请优先用 npm run remote:trial 的 Lumen Lab。打开共享后在手机浏览器配对，输入草稿，切换 Wi-Fi 和蜂窝网络、切到后台再返回，确认同一标签页的草稿与授权仍在。电脑休眠期间应不可访问，唤醒并恢复网络后无需重新配对。关闭共享再唤醒，确认不会自行恢复。撤销手机后刷新应要求重新配对。在相同浏览器重开固定网址可复用有效授权，关闭页面后不要求保留草稿。
- 在本机 release 中备好可信的正式版安装包并执行 npm run prepare:remote-beta 后，再执行 npm run remote:verify-installed。脚本先比对交付目录内的安装包与 SHA-256 文件，接着在临时目录加载原始安装程序集，使用 Windows 独立注册表文件检查卸载条目和右键菜单命令。测试关闭桌面和开始菜单快捷方式选项，实际快捷方式另由 remote:verify-installer 覆盖。
- 测试会用 Playwright 启动已安装的真实桌面程序，短暂显示测试窗口。使用独立用户配置，不接入真实模型，无需邀请码。检查全新 Beta 安装、正式版升级、重启后设备名、未登记时共享关闭、回切正式版后远程入口隐藏和原有文件保留。测试结束自动清理临时目录。使用 Node 24 和开发依赖，playwright-core 无需下载浏览器。
- 手动运行 GitHub Actions 的 CI 时，Windows 作业会从同一提交构建两个通道并复测安装。此步骤不上传文件，不能代替使用历史正式包和最终交付包的本地验收。
- 发布前另在干净的 Windows 测试环境复核资源管理器中的实际菜单、任务栏图标、安装器直接启动与自动重启。公开预发布之后再核实实际 GitHub 下载、版本和校验值。测试时不要把邀请码、配对链接或真实项目内容放入工单。
