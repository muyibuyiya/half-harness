# Changelog · 版本记录

[README](./README.md) · [路线图 / Roadmap](./ROADMAP.md) · [Downloads / 下载](https://github.com/muyibuyiya/half-harness/releases)

## Unreleased · 尚未发布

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
