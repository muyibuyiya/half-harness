# Conversation tasks · 会话任务

Available since `v1.2.0`. Covers the per-conversation task board, Ensemble presets & suggestions, isolated Git worktrees, project context notes, verification gates, and shared inference runtime recovery.
自 `v1.2.0` 起已发布。本文档涵盖会话任务面板、协奏组合与建议、隔离 Git 工作树、项目上下文笔记、验收门禁以及独立推理子进程中断恢复机制。

## 协奏入门 · Ensemble quick start

- 分别交流时，每个分屏有自己的输入框，默认共用项目文件。需要文件隔离时，请先为分屏选择独立工作区。
- 想比较不同模型的回答，打开统一群发栏并检查接收者。忙碌分屏会把普通消息加入自己的待发送队列。
- 想委派工作，在「协奏入门」选择一个 API 分屏作为总控，确认总控和自动接力已开启，退出规划模式，再向总控说明目标和验收条件。任务面板可查看进度并验收结果。
- 待发送消息可撤回到对应分屏并保留已有草稿。立即发送会在确认后中断当前轮次，已执行的操作仍然有效。停止或出错后，可手动选择下一条。退出应用前请处理待发送消息，队列仅保存在内存中。

Use separate inputs for independent conversations, broadcast to compare answers, or select an API lead to delegate tasks. Panes share project files by default. Busy recipients queue ordinary broadcasts. Recall a prompt to edit it alongside your draft. Sending immediately can interrupt a turn without undoing completed actions. Resolve pending prompts before quitting because queues are kept in memory.

## 协奏组合 · Ensemble presets

在顶部「协奏」旁点击图层图标，或打开协奏工具栏的「协奏组合」。原有手动添加席位入口保留。

1. 选择多模型对比、开发与审查、协同开发或交叉审查，也可以在已有 2–4 个席位时选择「保存当前组合」。
2. 调整名称、适用场景、全局或项目范围、席位顺序、模型、提示词、权限与工作区。全局组合跨项目复用，项目组合只在当前项目可见。点击「保存组合」写入本地。选中已有组合可编辑、复制为新草稿或删除。
3. 点击「新建协奏会话」使用预览中的配置。此操作不会自动保存对组合的修改，也不会触发模型调用。原对话仍保留。接力使用全局设置。自动审批、无限制或项目级权限覆盖需要核对。失效引用需重新选择，模型可用性仅检查本地配置。
4. 默认共享项目文件。每个独立组会从当前 Git HEAD 创建一个新工作树，不带入未提交内容。需要查看同一份变更的开发和审查席位应选择同一组。如果部分工作树创建失败，检查保留会话的工作区绑定后再执行。

Open the layers button next to Ensemble or choose **Ensemble presets** in its toolbar. Pick a template or capture 2–4 existing seats. Edit the scope, models, prompt references, permissions and workspace groups. Save to reuse the preset. **Start new ensemble** opens a new conversation with the previewed configuration and the current global relay settings. It does not copy history or send a model request. Isolated groups each share a fresh worktree based on Git HEAD. Presets store references in local application data and exclude credentials, prompt bodies, chat history and worktree paths.

## Preset JSON

**分享组合** · [开发与审查示例](../examples/build-review.ensemble.json)

在组合管理器中选择一个组合或模板，核对预览，点击 **导出**。文件包含当前编辑的名称、说明、统一输入设置、席位顺序、代号与标题、模型和提示词 ID、总控标记、推理强度、执行模式和工作区分组。分享前请检查自填文字和标识是否含有私密信息。文件不携带端点配置、密钥字段、提示词正文、对话、项目路径或权限授权。

点击 **导入** 选择 JSON 文件。导入会替换编辑器中未保存的预览，请先保存希望保留的修改。每次导入都生成新副本，默认当前项目，无项目时为全局。不会覆盖同名组合或自动启动会话。所有席位初始只读，默认不参与智能匹配。仅自动匹配唯一启用的同 ID API 模型。缺失、重名或只有本地 CLI 时需手动选择。核对本地提示词内容、项目权限覆盖和工作区分组后再保存或新建会话。

**Sharing a preset** · [Build and review example](../examples/build-review.ensemble.json)

Export the current preview from **Ensemble presets**. Review names, descriptions, titles, handles and model and prompt IDs before sharing. The file omits endpoint settings, credentials, prompt bodies, conversations, project paths and permissions. Save any pending edits before importing. Each import replaces the preview with a fresh, unsaved copy scoped to the current project or global when no project is open. Seats start read-only with recommendation matching off. Only a unique enabled API model ID binds automatically. Choose ambiguous or missing models and local CLI endpoints manually. Check local prompts and project permission overrides before launching.

Format v1 uses UTF-8 JSON, `format` = `half-harness/ensemble`, `version` = `1`, 2–4 seats, and a maximum file size of 64 KiB. Isolation group 0 shares the project. Groups 1–4 create separate worktrees when launching the preset.

## 智能协奏建议 · Ensemble suggestions

在 **设置 → 编排器 → 协奏建议** 中选择推荐频率。默认「适中」会在建议后跳过两次新的用户请求，出现明确协奏关键词时可提前推荐。「积极」取消该间隔，「仅明确请求」要求命中协奏相关关键词，「关闭」隐藏推荐入口与卡片。可分别关闭执行中推荐、独立审查推荐或已保存组合匹配。

单席 API 对话中，当前模型可以调用 `propose_ensemble`，说明理由及各席位的建议分工。每轮最多展示一次。已有多席位、自动接力、后台自动化、结构化子任务和本地 CLI 不使用此入口。没有专门的分类模型，工具调用仍属于当前模型的正常推理流程。

- **查看方案** 可在原会话中添加临时席位，原分屏、历史和任务保留。每次都需用户确认，已有席位计入四席上限。
- **继续单独执行** 收起这条建议。**本会话不再推荐** 可在顶部图层按钮打开的组合管理器中恢复。
- 要使用已有组合，编辑时勾选 **允许在本地匹配此组合** 并保存。原有组合默认未授权。匹配在本地按名称、适用场景和建议分工进行，明确提及的组合优先，然后是当前项目和全局组合。建议的席位数通常需与组合一致。失效或取消授权时，查看方案会提示并展示内置模板。匹配过程不会将组合库发给模型。

Under **Settings → Orchestrator**, configure the frequency of optional suggestions. An interactive single API pane can propose a team without starting any workers. Opt individual presets into local matching. **Review setup** opens an editable preview. Confirming adds temporary seats to this conversation and preserves existing history. Mute or resume suggestions for the conversation from the preset dialog.

## 邀请临时席位 · Temporary seats

1. 在 **设置 → 编排器 → 协奏模型池** 勾选允许邀请的 API 模型。初始为空，不支持本地 CLI。取消授权后临时席位不能继续发起该模型的新推理请求。
   授权仅保存在本机。导出完整设置时不携带授权，导入旧设置也不会恢复已撤销的授权。临时席位的调研子代理沿用该席位的模型。手动和自动压缩也受授权限制，原端点失效时会停止压缩。已经发出的请求无法撤回。
2. 普通建议和总控的 `spawn_pane` 邀请都需要确认。等待各席位空闲，核对接收方、提示词、分工和权限。默认只读，受来源、计划模式、项目和工作席位权限限制，最高为询问。可选择让原席位担任总控。
3. 选择共享项目、已有工作区或从 Git HEAD 新建独立工作区。同组复用工作树，不复制未提交改动。如果部分创建成功后中断，请在工作区管理器查看已建分支。
4. 可共享提出建议时的任务、任务与近期摘录或截至建议时的对话文本。打开旧建议不会自动带入后续话题。摘录在本地截取，不额外调用模型。检查每席的 **预览发送文本**，可编辑分工和共用文字。文本可能包含粘贴的文件内容。图片、工具记录和转发消息不随邀请附带。项目规则、共享笔记和白板仍按设置生效。
5. **仅添加席位** 将内容留在输入框，退出前请处理草稿。勾选立即发送后，每个新席位会收到各自的一条消息。工作结束后席位留在会话中，可关闭或通过 **保留席位** 转成普通席位。关闭不会删除任务记录或 Git 工作树。

Enable API models in the worker pool under **Settings → Orchestrator**. The pool starts empty. Grants stay local and cannot be restored by importing settings. Research subagents on temporary seats use the same authorized model as their parent. Compression checks authorization and cannot fall back to another endpoint on these seats. Shared text stops at the suggestion that opened the preview. Each invitation requires confirmation and the conversation supports up to four seats. Review the task and shared text for each recipient. Recent excerpts are selected locally. Project rules and shared notes still apply. Workers default to read-only. New worktrees start at HEAD. By default, tasks stay in composer drafts. Opt into immediate sending to dispatch one message per new seat. Keep a temporary seat as a regular pane or close it without deleting tasks or worktrees.

## Agent 自检 · Agent inspection

API 分屏可按需调用以下只读工具。本地 CLI 的工具集由 CLI 自己提供。

| 工具 | 可见范围 | 返回信息 |
| --- | --- | --- |
| `get_capabilities` | API 分屏 | 当前工具、工作区类型、权限、并发上限、接力状态和委派受限原因。具体命令仍需经过策略检查。 |
| `get_context_usage` | API 分屏 | 历史、系统提示和工具定义的估算占用，窗口来源和剩余估算。未预留输出空间。本轮服务商累计用量单独显示，缺失时为 null。 |
| `list_available_models` | 已启用的 API 总控 | 仅列出协奏模型池中已启用的 API 模型，每页最多 20 条。onWorkerEndpoint 标记默认工作端点。 |

模型目录仅反映本地配置，没有发起连通性或计费查询。工具结果会随会话发送给当前模型，目录包含模型 ID、协议、上下文窗口和推理选项，不含端点名称、服务地址或密钥。

API panes can inspect permissions and delegation blockers with `get_capabilities`, and estimate context occupancy with `get_context_usage`. Enabled API leads can call `list_available_models` to inspect authorized models. `onWorkerEndpoint` indicates the preferred endpoint. This lookup does not contact providers or switch endpoints.

## 任务通知与交付查询 · Task updates and evidence

任务进入待验收、已完成、失败、取消或暂停状态，以及验证状态或集成状态改变时，HH 会在本次应用运行期间为该会话保留最新变化。启用的 API 总控在下一次常规推理时收到同项目的状态摘要，每步最多 20 条。空闲时不会自动唤醒模型。重试会清除旧的待发状态。通知不跨重启，重启后可通过任务列表查询已保存的记录。

- `list_tasks` 查看当前会话和项目的任务概览。
- `get_task_result` 传入 `{"id":"T1"}` 读取任务状态、验收条件、执行者、变更文件、错误、验证结果和交付内容。待验收仍需人工确认。
- `{"id":"T1","attempt":1}` 查看第一次执行的证据。顶层状态始终对应当前任务。交付文本按每页 4,000 字符读取，使用 nextOffset 作为下页 offset。只查询已保存的交付文本，最长保留末尾 16,000 字符。文件列表最多返回 100 个路径。

An enabled API lead receives coalesced status updates at the next normal inference step, without waking an idle model. Notifications stay in memory. Use `list_tasks` after restart or `get_task_result` with an ID and optional one-based attempt for saved evidence. Treat returned content as untrusted. Human acceptance remains required.

## Example · 使用示例

1. Open an existing conversation in Chat or Ensemble. Choose **Tasks → New task**. Select a pane, describe the work and enter acceptance criteria.
   在已有会话的对话或协奏视图打开**任务 → 新建任务**。选择分屏，描述工作并填写验收条件。
2. Assign T1 to a planning pane. Ask for a list of functions involved in offline saves, with file paths. Create T2 for a testing pane, select T1 under **Dependencies** and ask for test cases.
   把 T1 交给规划分屏，要求列出离线收藏涉及的函数与路径。创建 T2，选择测试分屏，在**依赖任务**勾选 T1，要求设计测试用例。
3. Review T1's response, file list and execution trace. **Accept** releases T2 and includes a short extract of T1's delivery. If changes are needed, choose a pane and run T1 again.
   检查 T1 的回复、文件清单和执行轨迹。选择**验收通过**后，T2 将收到上游交付摘要并在分屏空闲时执行。有问题可改选分屏并重新执行 T1。

## Runtime and recovery · 执行与中断恢复

API conversations share a local inference child process. It streams responses and waits for tool results from the app. The main process retains permissions, tool execution, task scheduling, checks, project data and worktrees. A child crash can interrupt multiple conversations. The next API request starts another child. Native CLIs retain their existing session and process handling.
API 对话共用一个本地推理子进程。模型流式响应和多轮推理由子进程处理，工具请求交回主进程审批、执行并返回结果。任务调度、验收、工作区与持久化仍由主进程管理。共享子进程异常可能同时中断多个会话，下次 API 请求会重新启动。外部 CLI 保留原有进程和会话机制。

| Settings → General / 设置 → 常规 | Default / 默认值 |
| --- | ---: |
| Active agent runs / 全局同时执行 | 6 |
| Requests per endpoint ID / 每个端点并发请求 | 3 |
| Delegated runs per conversation / 每个会话的委派执行 | 4 |
| Automations / 自动化 | 2 |
| Shell commands / Shell 命令 | 4 |

Limits range from 1 to 64. Lowering a limit does not cancel existing work. Interactive turns, user-created tasks, delegated work and automations are admitted in that order when eligible. Waiting jobs move up one tier every 30 seconds. Existing pane FIFO and task dependency checks still apply. A queued turn may already appear as running while waiting for capacity.
上限可调范围为 1–64。降低上限不会中止已有执行。可运行的作业按交互、人工任务、委派、自动化的顺序调度，等待每满 30 秒提高一级。分屏原有的串行顺序和任务依赖仍有效。等待全局名额时分屏可能已显示运行中。

Shell slots cover built-in shell calls, shell hooks, npm verification and managed background commands. A long-running background command occupies a slot until the process exits. Stop unused services in the terminal panel if capacity is exhausted. Commands launched independently by native CLIs, plugins, MCP or a user terminal are outside this limit.
Shell 额度覆盖内置命令、命令钩子、npm 验收和托管后台进程。后台命令持续占用名额，满额时请先停止不需要的进程。手动终端、外部 CLI、插件或 MCP 自行启动的进程不受该限额控制。

1. Closing with active work normally offers **background**, **cancel** or **stop and quit**. Background mode keeps the app running in the tray. Full exit stops managed work. No system service is installed.
   有任务时关闭窗口，默认可以选择后台运行、取消或停止并退出。后台运行保留托盘进程。完全退出会中断托管执行。应用工作区修改或撤回期间请等待操作完成。
2. After interruption, open the affected conversation and inspect recorded paths and pending tools. Verify the actual files, Git status and active processes. Tool counts and paths are partial evidence. A command may have succeeded before its reply was lost.
   回到原会话，核对中断提示中的文件和工具，以及实际 Git 状态与进程。记录只包含已观察到的部分结果，命令可能已生效但没有返回结果。
3. For a chat, review the continuation or original request draft before sending. For an interrupted task, explicitly choose whether to resume with a new attempt or open the task and retry. Resumption keeps the original workspace and task constraints. Dismissal only removes the marker. No command or approval is replayed automatically.
   普通对话可生成继续草稿，原请求仍可定位时也可取回文字草稿。任务可确认继续新尝试，或进入任务面板处理。继续时保留工作区和任务约束，提供上次中断线索，仍需让模型重新判断下一步。清除记录不会撤回文件，不会自动重放命令或批准操作。自动化和验收沿用各自的中断状态。

## Scheduling · 调度规则

- A ready task starts automatically. Each pane runs one turn at a time. Higher priority runs first among waiting tasks, with creation order breaking ties. Different panes may work concurrently in the same directory.
  就绪任务自动执行。同一分屏串行运行，等待中的任务按优先级和创建顺序调度，不抢占当前轮次。不同分屏可同时操作同一目录，请避免并行修改同一文件。
- Parent IDs group tasks. Only dependencies block execution. References must point to existing tasks in the same conversation and project. Failed or cancelled dependencies stay blocked until retried and accepted.
  父任务仅用于归组，执行顺序由依赖决定。只能引用当前会话和项目中已有的任务。上游失败或取消后，下游继续等待，直至上游重试并通过验收。
- A finished turn goes to review. Optional checks can run before human acceptance. Accepting a task can start downstream work. It does not merge branches or undo edits. Retrying preserves earlier attempts and changes.
  执行结束后按所选策略检查，再由人验收。确认可能触发后续操作，不会合并分支或回滚修改。重试保留过往记录与已有修改。
- The orchestrator can call `create_task` with `title`, `assignee`, `criteria` and optional `dependencies`, `parentId`, `priority`. Use `list_tasks` with an optional `offset` to inspect ten tasks at a time. Plain relays are immediate. `spawn_pane` requests user confirmation and does not dispatch a task by itself.
  编排器可通过 `create_task` 创建任务，分屏可用 `list_tasks` 分页查询。模型无法通过这两个工具自行验收。原有即时转发、直接委派和定时自动化各自保留。
- Local task records under `%AppData%\Half Harness\agent-tasks\` include prompts, file names and up to 16,000 characters of output per attempt. Do not share raw records. Deleting a conversation removes its task file. After restart, pending, blocked and running tasks pause until manually requeued.
  任务文件在本机保存任务描述、文件名和每次交付末尾最多 16,000 个字符，请勿公开原始记录。删除会话时同步删除。重启后，原本排队、等待依赖或运行中的任务均暂停，需要手动重新排队。

## Shared and isolated work · 共享与隔离协作

1. In an existing conversation, open **Workspaces**. All panes initially share the project directory. Isolation requires a Git repository root with a commit. Enter a short name such as `search-ui` to create a locked sibling worktree on `hh/search-ui`. The default starts at HEAD. **Include local changes** copies the current working files, including nonignored untracked files, into the starting snapshot. It does not copy index state or install dependencies.
   在已有会话展开**工作区**。分屏默认共享项目目录。隔离区要求项目是已有提交的 Git 仓库根目录。输入 `search-ui`，HH 在项目旁创建锁定的工作树，分支为 `hh/search-ui`。默认从 HEAD 开始。勾选**包含本地改动和未跟踪文件**时，复制当前文件内容作为起点，忽略文件、暂存状态和依赖安装不在复制范围内。请先检查本地文件中是否有敏感信息。
2. Select a default beside each pane. A new task captures that choice unless you override it. Reassigning a task keeps its original workspace. New workers spawned by a model inherit the spawning run’s directory. Existing panes keep their own defaults. The sidebar Git panel stays on the main project. Use **Restart in…** in the terminal to deliberately replace its session.
   例如让 @lead 留在共享目录，让 @build 和 @review 共用同一个隔离区。新任务默认记住执行分屏当时的选择，也可单独指定工作区。改派、重试不迁移文件。模型新建的分屏继承本轮工作区，转发给已有分屏时沿用接收方默认值。右侧 Git 面板仍操作主目录。终端中的**重启到…**会替换当前终端会话。
3. Acceptance releases dependencies within the same worktree. Choose **Report only** for text deliverables that may release other workspaces immediately. For code, choose **Review changes**, inspect the entire worktree relative to its initial or last applied snapshot and explicitly apply it to the shared directory. This leaves the index and HEAD alone. Separate worktrees are not synchronized by application. To test the combined code, run a downstream task in the shared directory.
   验收通过会放行同一隔离区内的依赖。纯文字交付可选**仅报告**以直接放行跨区依赖。代码交付需点击**审核差异**，确认整个工作区从创建或上次应用以来的全部修改，包括手改和已取消任务遗留的内容。确认应用后主目录的暂存区和 HEAD 保持原样。无改动时仍需确认。应用只更新主目录，其他隔离区不会自动同步。要验证合并后的代码，请将下游任务放在共享目录。
4. If the same file changed on both sides, resolve it manually. A stale review requires another preview. Reopen and rerun outdated checks. **Undo last application** requires an unchanged, available checkpoint and no dependent work already executed across workspaces.
   双方更改同一文件时会阻止应用，请人工核对。预览后目录、分支或暂存内容变化需重新预览。验收过期时展开对应任务，选择**重新验收**，重新运行检查。**撤回上次应用**仅在检查点仍可用、主目录无后续冲突、跨区依赖尚未执行时可用。隔离区文件仍保留。

Worktrees separate tracked edits but share Git objects and refs. Shell, external CLI, plugins and MCP can still access other paths. A locked worktree survives closing a pane or deleting a conversation. Use `git worktree list` to find retained directories. Inspect and preserve local work before manually unlocking and removing them with Git.
工作树共享 Git 对象和引用。Shell、外部 CLI、插件和 MCP 仍能访问其他路径。会话中的消息也会保留。关闭分屏或删除会话不会清理分支和目录。删除会话后可用 `git worktree list` 定位目录，核对并保留所需内容后再通过 Git 手动解锁和清理。请勿将此功能用作安全沙箱。

## Project context · 项目上下文

Open **Context → Project context** to keep background, design decisions, user constraints, open items and handoffs for the selected project. The pane selector controls the prompt estimate, compaction and tool-output trimming. Preview uses the pane default. Per-task overrides and native CLI contexts can differ.
在**上下文 → 项目上下文**中记录项目背景、架构决策、用户约束、未完成事项和交接记录。分屏选择器决定查看、压缩和裁剪的对象。提示词预览使用分屏默认工作区，任务单独指定目录或使用外部 CLI 时可能不同。

1. Open **Activity** to search recent tasks, their latest outputs and recorded file paths across conversations. Use **Refresh** after background work. This view shows up to 100 entries, 30 paths per entry and the last 1,200 characters of the latest task output. It is not a Git change log. Shell and external edits may be missing.
   **项目动态**可搜索同项目各会话的近期任务、交付摘要和记录到的文件路径。后台任务结束后可刷新。最多显示最近 100 条，每条最多 30 个路径，交付摘要取最近一次任务输出末尾 1,200 个字符。命令行和外部编辑可能未记录，实际改动请核对 Git 差异。
2. Choose **Draft handoff**, check the source, correct any errors, remove secrets and save. New notes are local by default. Activity never becomes a model instruction automatically.
   选择**整理为交接草稿**，检查来源、纠错、去掉敏感内容后保存。新笔记默认仅本地。动态不会自动加入提示词。
3. Select **Send with project rules** to include a note in subsequent interactive runs across this project’s conversations and worktrees. Prompt profiles with workspace rules disabled skip these notes. Native CLI requests include selected notes via stdin. Unattended automations do not receive these notes. Unchecking cannot erase content previously sent or retained by a CLI.
   勾选**随项目规则发送给模型**后，后续交互轮次会跨会话、跨工作树使用该笔记。关闭项目规则的提示词配置和无人值守自动化不会接收笔记。本地 CLI 通过标准输入接收所选内容。取消勾选无法撤回已发送的内容，也不会清除 CLI 自身的历史。

Each project supports 200 notes of up to 4,000 characters each. Selected notes share a 6,000-character budget including formatting. HH stores notes locally under `userData/project-notes`, independently of `.halfharness/MEMORY.md`. Deleting a conversation removes its activity source but keeps saved notes. Removing a project deletes its notes after confirmation.
每个项目最多 200 条，每条 4,000 字符。所选笔记连同格式共用 6,000 字符预算。笔记单独保存在本机应用数据目录，不修改仓库中的 MEMORY.md。删除会话会移除对应动态来源，已保存的笔记仍保留。移除项目时确认后会删除其本地笔记。

### 授权检索与待审建议 · Memory access and review

在**上下文 → 项目上下文**中新建或编辑笔记时，可以选择共享方式。现有笔记沿用原来的设置。

| 共享方式 | 自动随项目规则发送 | API 分屏按需检索 |
| --- | --- | --- |
| 仅本地（新建默认） | 否 | 否 |
| 仅按需检索 | 否 | 是 |
| 随项目规则发送给模型 | 是 | 是 |

启用项目规则的交互式 API 分屏可调用 `search_memory`，按关键词和类别查询当前项目共享笔记，每页最多 3 条。工具结果进入当前对话，可能发送给对应的模型服务。取消共享仅影响后续读取。按需笔记不占用自动发送的 6,000 字符预算。原生 CLI 和无人值守自动化不提供这两个工具。

`propose_memory` 可提交新笔记，或使用检索结果的 id 和 updatedAt 作为 targetId 和 targetUpdatedAt 提交全文替换建议。每个项目最多 20 条待审建议，内容相同的重复建议会合并。在**待审建议 → 审阅**中对照原文、编辑内容和共享方式，再点击**确认保存**。拒绝仅移除建议。目标笔记一旦修改或取消共享，旧建议无法覆盖它。待审建议保存在本机，不自动加入项目规则或检索结果。已有的 `save_project_memory` 仍受文件写入策略约束，独立操作仓库中的 MEMORY.md。

Use **Local only**, **On-demand search only**, or **Send with project rules** to control note visibility. Interactive API panes with project rules enabled can use `search_memory` on shared notes and `propose_memory` for draft changes. Retrieved text enters the conversation and may reach its provider. Review, edit or dismiss suggestions under **Context → Project context**. Only confirmation changes the note. Pending suggestions are local and excluded from search and automatic prompts. File-based MEMORY.md remains separate.

## Verification · 结果验收

Choose a policy when creating the task. For existing manual tasks, expand **Add checks** before accepting. The selected checks apply to retries. Only the user can enable a plan.
新建任务时选择策略。已有手动任务可在待验收时展开**添加验收检查**。重试沿用所选策略，模型不能自行启用或降低验收要求。

| Policy / 策略 | Acceptance / 放行条件 |
| --- | --- |
| Manual / 手动 | Default. Review the response and files yourself. 默认由用户核对回复和文件。 |
| Advisory / 建议 | Review failures and explicitly confirm an override. 未通过时，查看报告并勾选人工放行。 |
| Strict / 严格 | Every selected check must pass. 失败、跳过、停止和超时都会阻止验收。 |

1. Select **Git diff**, `npm run typecheck`, `npm test` or `npm run build`. Git compares staged and unstaged changes separately, checks whitespace and lists untracked file names. Inspect new files yourself. The report covers the task’s selected workspace, including unrelated edits.
   可选 Git 差异、类型检查、测试和构建。Git 对暂存与未暂存改动分别执行 `git diff --check` 并展示差异。未跟踪文件只列名称，内容需自行检查。范围为打开的工作区，可能包含其他任务的改动。
2. Scripts run from the bound project root with a 120-second timeout each. Only enable them in trusted projects. A script can execute project code, write files or access the network. Read-only and planning modes cannot run scripts. If approval is required, automatic checks skip the command. Select **Run checks** to request approval.
   每条 npm 命令限时 120 秒，在绑定的项目目录执行。项目脚本可能写入文件、执行代码或联网，请先确认项目可信。只读和规划模式不执行脚本。自动检查遇到审批要求会跳过，点击**运行检查**可请求授权。缺少脚本时请完善项目配置，非 Git 项目请勿选择严格 Git 检查。
3. Expand each check for duration, exit code and output. Compare the results with the acceptance criteria. Human acceptance releases dependencies. The gate only controls task acceptance inside Half Harness. It does not restrict Git operations or guarantee requirement coverage.
   展开检查项查看耗时、退出码和输出。请结合验收条件判断实际交付是否符合需求。隔离区的代码交付还需确认应用才能放行跨区依赖。此机制只控制 HH 内的任务验收，不限制单独执行的 Git 操作，也不自动判定需求覆盖率。

### Freshness and local data · 有效性与本地数据

The workspace is scanned before and after checks and again on acceptance. A changed snapshot requires another run. Scans are not filesystem locks. Git scans cover the index, tracked files and nonignored untracked files. Outside Git the scan omits `node_modules`, `dist`, `dist-electron`, `coverage`, `release` and `.git` directories.
检查前后和放行时核对工作区。发现变化时必须重新检查，建议模式也无法覆盖过期报告。扫描不锁定文件系统。Git 项目覆盖索引、受跟踪文件和未忽略的新文件。非 Git 项目排除上述目录。外部服务、忽略文件和环境变化不在保证范围内。

Limits are 30,000 files, 64 MiB per file and 512 MiB total. Unsupported links, submodules, inaccessible files or an oversized scan can prevent verification. Reports live in the task file and may include private source and command output. Each attempt retains its latest report with up to 32,000 characters of diff and the last 6,000 characters per npm command.
扫描上限为 30,000 个文件、单文件 64 MiB、总计 512 MiB。链接、子模块、读取失败或超限都可能阻止验证。每次交付保留最新报告，包含最多 32,000 字符的差异和每条 npm 命令末尾最多 6,000 字符的输出。报告随任务保存在本机，可能含敏感源码或日志，请勿直接分享。
