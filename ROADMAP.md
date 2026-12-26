# Roadmap · 路线图

[Released changes / 已发布内容](./CHANGELOG.md) · [Contribute / 参与贡献](./CONTRIBUTING.md)

These are proposals for discussion. Scope, order and release dates are open.
以下是待讨论的方向，范围、顺序和发布时间尚未确定。

## Reliability · 可靠性

| Proposal / 方向 | How to evaluate it / 验证目标 |
| --- | --- |
| Plugin hooks / 插件钩子 | Test event order, cancellation and failures before enabling dispatch. 接入前验证触发顺序、取消和异常处理。 |
| Smaller UI modules / 界面模块拆分 | Separate settings and session events while preserving drafts and approvals across pane switches. 拆分设置与会话事件处理，验证切换分屏时草稿和审批状态不丢失。 |
| Windows signing / Windows 签名 | Evaluate signing and publisher verification for installers and updates. 评估安装包与更新的签名方案及发布者验证。 |

## Collaboration · 多模型协作

- **Isolated workspaces / 独立工作区** — Try parallel edits to the same file and review conflicts before merging. 让不同分屏独立修改同一文件，合并前列出冲突。
- **Routing and team presets / 模型路由与团队模板** — Reuse roles across projects, show which user-configured endpoint receives a task and allow manual overrides. 跨项目复用分工，显示任务将发往哪个自配端点，并允许手动改选。
- **Remote control / 远程控制** — Explore viewing progress from a second device. Define pairing, revocation and approval boundaries before enabling remote actions. 探索从另一台设备查看进度，先明确配对、撤销访问与审批边界。
- **Plugin ecosystem / 插件生态** — Extend the [working example](./docs/plugins.md) with compatibility checks and clearer permission information. 补充兼容性检查和权限说明，让用户安装前能判断插件会执行哪些操作。

[Suggest a workflow / 提交使用场景](https://github.com/muyibuyiya/half-harness/issues/new?template=feature_request.yml)

Include one task, your current workaround and the result you would expect.
请提供一项具体任务、当前做法和希望得到的结果。
