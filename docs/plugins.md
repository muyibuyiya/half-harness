# Build a plugin · 插件开发

[Text Stats source / 示例源码](../examples/text-stats) · [Runtime / 运行时](../electron/core/pluginRuntime.ts) · [Panel bridge / 面板桥接](../src/components/PluginPanelFrame.tsx)

## Try Text Stats · 运行示例

Count Unicode code points and non-empty lines from the sidebar without using a model. The sample reads only the text you enter. It has no external dependencies.
这个示例只处理输入框中的文本，统计 Unicode 码点和非空行，无需模型、网络或额外依赖。

1. Download the repository source or clone it. In **Plugins → Local Folder**, select the [examples/text-stats](../examples/text-stats) directory containing `plugin.json`.
   下载源码并解压或克隆仓库，在**插件 → 本地目录**中选择包含 `plugin.json` 的 `examples/text-stats` 文件夹。
2. Open **Text Stats** in the right drawer’s extensions tab. Click **Count locally**.
   打开右侧抽屉的**扩展 → Text Stats**，点击 **Count locally**。
3. The default two lines (`Hello` and `世界`) return `8 code points · 2 non-empty lines`. The line break counts as one code point in the textarea.
   默认两行文本共 8 个码点，含一个换行符。空白行不计入非空行数。

**Trust boundary / 信任边界** — Mounting a directory enables the plugin. Inspect its files first. Backend modules run as Node.js code with the app’s access. A panel can invoke its backend directly. Do not rely on chat approvals to guard these calls.
挂载目录会启用插件。请先审查代码。后端模块拥有应用进程的访问能力，面板可以直接调用后端。涉及写入、执行或对外发送数据时，应在插件内校验范围并请求确认。

## Adapt the example · 改成自己的插件

Copy the directory, change the plugin and tool names, and update the panel’s `callTool` argument to match. Give each tool a distinct prefix to avoid collisions.
复制整个目录，修改插件名和工具名，同步修改面板调用的名称。为工具名添加独特前缀，避免与其他工具重名。

| File / 文件 | Contract / 接口 |
| --- | --- |
| [plugin.json](../examples/text-stats/plugin.json) | Top-level `tools` and `panels` arrays. Resolve each `entry` relative to the plugin root. 工具与面板入口使用插件目录内的相对路径。 |
| [stats.cjs](../examples/text-stats/stats.cjs) | CommonJS `module.exports = async (args, ctx) => ({ output: "..." })`. Validate inputs in the handler. 后端需自行校验输入，返回字符串或带字符串 `output` 的对象。 |
| [panel.html](../examples/text-stats/panel.html) | Self-contained HTML in an iframe. Use `--hh-fg`, `--hh-bg` and `--hh-accent` for theme colors. 使用内联样式与脚本，通过主题变量适配外观。 |

### Tools · 工具

Declare `name`, `description`, `risk`, `inputSchema` and `entry`. Choose `read`, `write` or `exec` according to the actual operation. The schema describes inputs to the model. Limit size and validate types in your code.
按实际行为声明读取、写入或执行风险。输入模式用于描述参数，请在代码里检查类型与长度。优先使用无副作用的工具调试。

The [execution context](../electron/core/toolRegistry.ts) includes `workspaceDir` and `paneHandle`. Optional fields include `signal` and `turnMessageId`. A panel call uses a plugin handle and may use the scratch directory.
执行上下文含工作目录和分屏标识。取消信号和消息 ID 可能为空。面板调用使用插件标识，工作目录可能是临时项目目录。

### Panel bridge · 面板接口

```js
async function showStats() {
  const bridge = window.halfHarnessPlugin;
  try {
    const output = await bridge.callTool('hh_text_stats', { text: 'Hello' });
    bridge.toast(output);
  } catch (error) {
    bridge.toast(String(error));
  }
}
```

Call `showStats()` from a panel button. `callTool` resolves to the output string and rejects on error. Use `textContent` for untrusted output. `sendToChat(text)` passes text to the host. `getState()` and `setState(value)` store small UI preferences. Keep secrets out of panel state.
在面板按钮的点击事件中调用 `showStats()`。工具调用成功时返回输出字符串，失败时抛错。用 `textContent` 展示外部内容。可向对话传递文本，也可保存少量界面偏好。不要将密钥写入面板状态。

### Agent hooks · 智能体钩子（v1.2.0+）

Available since `v1.2.0`. Enabled plugins can declare the following entries in `plugin.json` to hook into the main agent execution loop. Review any third-party plugin before enabling it, as tool arguments may contain workspace contents.
自 `v1.2.0` 起已启用。已启用的插件可在 `plugin.json` 中声明以下钩子接入主执行循环；启用第三方插件前请先审查代码，工具参数可能包含项目内容。

```json
{
  "hooks": [
    { "event": "beforeTool", "entry": "check.cjs" },
    { "event": "afterTool", "entry": "observe.cjs" },
    { "event": "afterTurn", "entry": "summary.cjs" }
  ]
}
```

| Event / 事件 | Behavior / 行为 |
| --- | --- |
| `beforeTool` | Receives `toolName`, `toolCallId` and a copy of `args` after approval. 审批通过后、执行前调用，返回 `{ block: true, reason: "..." }` 可拒绝本次调用。 |
| `afterTool` | Receives `toolName`, `toolCallId`, `status` and optional `commandResult`. 仅在工具实际尝试执行后触发，包含错误，不含审批拒绝或前置拦截。 |
| `afterTurn` | Receives `aborted`, optional `error` and `changedFiles` paths. 已启动的智能体轮次结束时调用，含取消与异常路径。 |

Handlers export a CommonJS function or `{ handle }`. Return `{ note: "..." }` for a diagnostic. Each async wait is limited to five seconds. A pre-hook exception or timeout rejects the call. Later hooks report errors without reversing changes.
处理函数可读取 `runId`、`conversationId`、`paneId`、`paneHandle`、`workspaceDir` 和 `turnMessageId`。每个异步钩子最多等待 5 秒，前置钩子出错或超时会拒绝调用，后置钩子错误只报告。并发只读工具的事件可能交错。

These events cover the main agent tool loop. They do not intercept panel calls, CLI internals, research subagent internals or lifecycle shell commands. Timing out does not stop synchronous Node.js code or cancel an outstanding plugin operation.
范围限于主执行循环。面板直接调用、外部 CLI 内部操作、研究子智能体内部调用和生命周期命令不触发这组工具钩子。超时无法中断同步代码或终止仍在运行的插件，请仅启用可信插件。

## Debug · 调试

- **Panel missing / 找不到面板** — Check JSON syntax, paths and enabled state. Toggle the plugin off and on after editing the manifest or HTML. 检查清单格式、路径和启用状态，修改清单或面板后禁用再启用。
- **Tool missing / 找不到工具** — Match `tools[].name` to `callTool` and check the CommonJS export. 工具入口在调用时重新加载，依赖模块可能仍有缓存。
- **Regression test / 回归验证** — From the repository root after `npm.cmd ci`, run `npm.cmd test -- tests/pluginExample.test.ts`. [The test](../tests/pluginExample.test.ts) checks registration, Unicode, invalid inputs and unloading. 测试覆盖注册、Unicode 计数、错误输入和卸载。界面交互请按开头步骤另行验证。
