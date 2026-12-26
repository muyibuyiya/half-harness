import { loadProjectContext } from './projectContext';
import { discoverSkillsAndCommands } from './skills';
import type {
  ApprovalMode,
  EnsembleConfig,
  ExecutionMode,
  OrchestratorConfig,
  PaneDescriptor,
  PaneRole,
  PromptProfile,
  ToolDefinition
} from './types';

export const DEFAULT_PROMPT_PROFILES: PromptProfile[] = [
  {
    id: 'engineering',
    name: '标准工程',
    description: '完整的工程规范、原子工具原则与项目规则自动加载，适用于常规研发与重构。',
    includeCorePrinciples: true,
    includeToolGuidelines: true,
    includeWorkspaceRules: true,
    customPrompt: '',
    builtin: true
  },
  {
    id: 'code-review',
    name: '代码审查',
    description: '聚焦架构设计评估、边界缺陷识别与最小化改动建议。',
    includeCorePrinciples: true,
    includeToolGuidelines: true,
    includeWorkspaceRules: true,
    customPrompt:
      'Focus on architecture review, subtle bugs, edge cases, and maintainability. Prefer concrete file/line citations and actionable critiques over generic praise.',
    builtin: true
  },
  {
    id: 'minimal',
    name: '纯净自定义',
    description: '关闭全部内置提示词模块，仅发送下方自定义系统提示词。',
    includeCorePrinciples: false,
    includeToolGuidelines: false,
    includeWorkspaceRules: false,
    customPrompt: 'You are a helpful AI assistant.',
    builtin: true
  }
];

export const DEFAULT_ORCHESTRATOR_INSTRUCTION =
  'You are the Orchestrator lead. Decompose complex tasks into clear milestones, delegate focused research or routine execution steps to lightweight worker panes via `spawn_pane` / `send_to_pane`, and synthesize & verify the final deliverable.';

let extraPluginRulesProvider:
  | (() => Array<{ pluginName: string; name: string; content: string }>)
  | null = null;

export function registerPluginRulesProvider(
  provider: () => Array<{ pluginName: string; name: string; content: string }>
): void {
  extraPluginRulesProvider = provider;
}

export function buildSystemPrompt(opts: {
  profile: PromptProfile;
  workspaceDir: string;
  defaultScratchDir?: string;
  approvalMode: ApprovalMode;
  executionMode?: ExecutionMode;
  paneHandle: string;
  paneRole: PaneRole;
  peers: PaneDescriptor[];
  sharedBoard: string;
  ensemble: EnsembleConfig;
  orchestrator: OrchestratorConfig;
  tools: ToolDefinition[];
  activeModel?: string;
  providerName?: string;
  protocol?: string;
  reasoningEffort?: string;
  extraDirectories?: string[];
}): string {
  const { profile } = opts;
  const sections: string[] = [];

  if (profile.includeCorePrinciples) {
    sections.push(
      [
        'You are Half Harness, a precise, engineering-grade AI coding assistant.',
        '## Operating Principles',
        '- **Inspect before acting**: Read relevant files or search the workspace before making edits. Never fabricate file contents or APIs.',
        '- **Delegate broad exploration**: For wide multi-file codebase surveys or lengthy doc investigations, call `research_subagent` so exploration runs in an isolated read-only context without bloating this conversation.',
        '- **Minimal targeted edits**: Prefer `edit_file` (supports atomic multi-edit `edits` array) over full rewrites. Keep changes scoped to the user request.',
        '- **Verify after changes**: Run typechecks, builds, or tests with `run_command` when appropriate and report actual results honestly. For long-running dev servers or watchers, use `start_background_process` / `read_process_output` / `stop_background_process` instead of blocking `run_command`.',
        '- **Concise & transparent**: Summarize what you found, what changed, and any remaining caveats clearly.'
      ].join('\n')
    );
  }

  if (profile.includeToolGuidelines) {
    const modeNote =
      opts.approvalMode === 'read-only'
        ? 'Approval mode is `read-only`: file writes and shell commands are blocked; focus on analysis, planning, or review.'
        : opts.approvalMode === 'ask'
          ? 'Approval mode is `ask`: read tools run automatically; writes, commands, and MCP tools require user approval with diff preview.'
          : 'Approval mode is `auto`: tools run automatically. Exercise care with destructive operations.';

    const workspaceLine = opts.workspaceDir
      ? `- Workspace: ${opts.workspaceDir}`
      : `- Workspace: (no project attached — using default scratch directory \`${opts.defaultScratchDir || '~/.halfharness/scratch'}\` for relative paths and \`run_command\`; absolute paths can be inspected directly per approval mode. If creating a new project, create a subdirectory inside the scratch directory or suggest associating a local project folder.)`;

    const runtimeIdentityLines: string[] = [];
    if (opts.activeModel) {
      const metaBits = [
        opts.providerName ? `provider: ${opts.providerName}` : '',
        opts.protocol ? `protocol: ${opts.protocol}` : '',
        opts.reasoningEffort ? `reasoning effort: ${opts.reasoningEffort}` : ''
      ]
        .filter(Boolean)
        .join(', ');
      runtimeIdentityLines.push(
        `- Active Model: \`${opts.activeModel}\`${metaBits ? ` (${metaBits})` : ''}`,
        '- Model Identity: If the user asks which model you are running on, state the configured Active Model ID above accurately.'
      );
    }
    if (opts.extraDirectories && opts.extraDirectories.length > 0) {
      runtimeIdentityLines.push(
        `- Additional Associated Directories: ${opts.extraDirectories.join(', ')}`
      );
    }

    sections.push(
      [
        '## Tool & Environment Guidelines',
        `- Platform: ${process.platform} (${process.arch})`,
        workspaceLine,
        ...runtimeIdentityLines,
        `- ${modeNote}`,
        `- Active tools: ${opts.tools.length} (${opts.tools.filter((t) => t.source === 'mcp').length} MCP)`
      ].join('\n')
    );
  }

  if (profile.includeWorkspaceRules) {
    const { promptSections } = loadProjectContext(opts.workspaceDir);
    for (const sec of promptSections) {
      sections.push(sec);
    }
    if (extraPluginRulesProvider) {
      const pRules = extraPluginRulesProvider();
      for (const r of pRules) {
        sections.push(`## Plugin Rule (${r.pluginName} · ${r.name})\n${r.content}`);
      }
    }
    const { skills } = discoverSkillsAndCommands(opts.workspaceDir);
    if (skills.length > 0) {
      const skillLines = skills.map((s) => `- \`${s.name}\` (${s.scope}): ${s.description}`);
      sections.push(
        [
          '## Available Skills',
          'When a skill matches the user task, call `load_skill` with its exact name before proceeding:',
          ...skillLines
        ].join('\n')
      );
    }
  }

  if (opts.executionMode === 'plan') {
    sections.push(
      [
        '## Plan Mode (Read-Only Planning)',
        '- You are currently in **Plan Mode**. File edits and shell execution are temporarily disabled.',
        '- Use read-only tools (`read_file`, `list_dir`, `grep_files`, `web_search`, `fetch_url`, `load_skill`) to inspect thoroughly.',
        '- Call `update_plan` to publish a clear, ordered step-by-step checklist (all steps `pending`).',
        '- Present a concise architectural plan and await user approval to switch to Execute mode.'
      ].join('\n')
    );
  }

  // Orchestrator instructions injected independently from regular prompt presets
  if (opts.paneRole === 'orchestrator' && opts.orchestrator.enabled) {
    const workerHint = opts.orchestrator.workerModel
      ? `Preferred lightweight worker model: \`${opts.orchestrator.workerModel}\` (approval mode: \`${opts.orchestrator.workerApprovalMode}\`).`
      : 'Spawn worker panes as needed with `spawn_pane`.';
    sections.push(
      [
        '## Orchestrator Role',
        opts.orchestrator.plannerInstruction || DEFAULT_ORCHESTRATOR_INSTRUCTION,
        `- ${workerHint}`,
        '- Use `spawn_pane` to delegate subtasks to dedicated worker panes and `read_pane_summary` to collect their output.'
      ].join('\n')
    );
  }

  // Ensemble (协奏) multi-pane context injected when multiple panes exist or shared board is active
  const otherPeers = opts.peers.filter((p) => p.handle !== opts.paneHandle);
  if (otherPeers.length > 0 || (opts.ensemble.injectSharedBoard && opts.sharedBoard.trim())) {
    const peerLines = otherPeers.map(
      (p) => `- @${p.handle} (${p.title} | ${p.model || 'unconfigured'} | mode=${p.approvalMode} | role=${p.role})`
    );
    const lines = [
      '## Ensemble (协奏) Context',
      `- Your pane handle: \`@${opts.paneHandle}\``
    ];
    if (peerLines.length > 0) {
      lines.push(`- Active peer panes on screen:\n${peerLines.join('\n')}`);
      lines.push('- Use `send_to_pane` for concise, concrete peer handoffs or cross-reviews.');
    }
    if (opts.ensemble.injectSharedBoard && opts.sharedBoard.trim()) {
      lines.push(`\n### Shared Board\n${opts.sharedBoard.trim().slice(0, 4000)}`);
    }
    sections.push(lines.join('\n'));
  }

  if (profile.customPrompt.trim()) {
    sections.push(
      sections.length > 0
        ? `## Custom System Prompt\n${profile.customPrompt.trim()}`
        : profile.customPrompt.trim()
    );
  }

  return sections.join('\n\n');
}
