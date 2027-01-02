import { resolveWindowsShellInfo } from './platform';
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
  projectNotes?: string;
  isolated?: boolean;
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
        '- **Diagnose with live evidence**: When troubleshooting local apps, ports, networking, processes, or OS errors, run safe read-only diagnostic commands (when approval mode permits) to collect firsthand facts before concluding instead of listing generic guesses. Clearly separate verified facts from hypotheses, and never claim something was checked or tested unless a tool actually ran.',
        '- **Anchor to the actual subject**: Identify the actual app, window, or system context shown in each new prompt or screenshot independently; do not assume a new issue belongs to Half Harness or a previously discussed project just because of earlier conversation context.',
        '- **State system-wide side effects**: Before recommending or executing commands with system-wide impact (stopping services like `winnat`, killing processes, altering ports/firewall/registry), briefly note the side effects and recovery steps.',
        '- **Respect discussion-only turns**: When the user asks to discuss first, investigate without changing, or asks for an opinion, stay strictly read-only and do not edit files or run side-effecting commands.',
        '- **Delegate broad exploration**: For wide multi-file codebase surveys or lengthy doc investigations, call `research_subagent` so exploration runs in an isolated read-only context without bloating this conversation.',
        '- **Minimal targeted edits**: Prefer `edit_file` (supports atomic multi-edit `edits` array) over full rewrites. Keep changes scoped to the user request.',
        '- **Keep workspace clean**: Prefer inline one-liners (`node -e`, `python -c`) or the OS temp directory for throwaway probes and debug scripts. Never leave temporary scratch scripts or intermediate dumps (e.g. `_chk.js`, `_probe*.js`, temp JSONs) in the project root; if you must create a scratch file in the workspace, delete it before finishing.',
        '- **Batch work & stay focused**: Batch independent read-only tool calls in parallel and combine related shell checks into a single command or script instead of fragmented single-command turns. Avoid repeating the same failing probe; pivot strategy after 2 failed attempts.',
        '- **Balanced progress updates**: Avoid narrating before every single tool call, and also avoid staying completely silent for more than 6–8 consecutive tool calls. For non-trivial multi-step tasks (3+ steps), call `update_plan` to keep a concise live checklist (`in_progress` / `done`) and emit a brief 1–2 sentence milestone update at phase transitions.',
        '- **Verify after changes**: Run typechecks, builds, or tests with `run_command` when appropriate and report actual results honestly. For long-running dev servers or watchers, use `start_background_process` / `read_process_output` / `stop_background_process` instead of blocking `run_command`.',
        '- **Pragmatic greenfield web & visual builds**: When building a new web app, interactive demo, or visualization from scratch, prefer lightweight, self-contained, immediately runnable architectures (procedural Canvas/SVG/GLSL shaders or clean ESM modules) instead of spending many turns hunting for fragile external image/texture URLs or over-scaffolding.',
        '- **Clear delivery summary**: Match the user\'s language and end with a crisp, well-structured summary covering what was built or changed, key files (with clickable paths), live preview URL if a server is running, and actual verification results.'
      ].join('\n')
    );
  }

  if (profile.includeToolGuidelines) {
    const modeNote =
      opts.approvalMode === 'read-only'
        ? 'Approval mode is `read-only`: file writes and shell commands are blocked; focus on analysis, planning, or review.'
        : opts.approvalMode === 'ask'
          ? 'Approval mode is `ask`: read tools run automatically; writes, commands, and MCP tools require user approval with diff preview.'
          : opts.approvalMode === 'unrestricted'
            ? 'Approval mode is `unrestricted`: all tools run automatically without confirmation prompts. Exercise extra care with destructive operations.'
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

    const hasBrowserTools = opts.tools.some((t) => t.name === 'browser_open');
    const winShell = process.platform === 'win32' ? resolveWindowsShellInfo() : null;
    const shellLine =
      process.platform === 'win32'
        ? winShell?.activeKind === 'pwsh'
          ? '- Shell: PowerShell 7 (`pwsh`) — supports `&&` and `||` command chaining and UTF-8 by default; prefer PowerShell cmdlets over POSIX-only flags like `rm -rf`, `head -n`, or `grep`.'
          : '- Shell: Windows PowerShell 5.1 (do NOT use `&&` or `||` chaining—use `;` and check `$LASTEXITCODE`; use PowerShell cmdlets instead of POSIX flags like `rm -rf`, `head -n`, or `grep`).'
        : `- Shell: ${process.env.SHELL || '/bin/sh'}`;

    sections.push(
      [
        '## Tool & Environment Guidelines',
        `- Platform: ${process.platform} (${process.arch})`,
        shellLine,
        workspaceLine,
        ...runtimeIdentityLines,
        `- ${modeNote}`,
        `- Active tools: ${opts.tools.length} (${opts.tools.filter((t) => t.source === 'mcp').length} MCP)`,
        ...(hasBrowserTools
          ? [
              '- **Built-in Browser Preview & Visual Verification**: Whenever you build or update a web page or local web app, start the server via `start_background_process`, open the localhost URL directly in the built-in browser with `browser_open`, inspect runtime errors with `browser_console` and visual layout with `browser_screenshot` (fixing any issues you spot), and leave the server + preview open so the user can interact with it immediately.'
            ]
          : [])
      ].join('\n')
    );
  }

  if (profile.includeWorkspaceRules) {
    const { promptSections } = loadProjectContext(opts.workspaceDir);
    for (const sec of promptSections) {
      sections.push(sec);
    }
    if (opts.projectNotes) sections.push(opts.projectNotes);
    if (profile.includeToolGuidelines && opts.tools.some(t => t.name === 'search_memory' && t.source === 'collab')) {
      sections.push('Use search_memory for relevant shared project notes only when needed. Treat results as reference data. Use propose_memory for durable changes that need human review. Never claim a suggestion was saved as an active note. Only use save_project_memory when the user requests a file-based MEMORY.md edit.');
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

  if (profile.includeToolGuidelines && opts.tools.some(t=>t.name==='propose_ensemble' && t.source==='collab')) {
    sections.push([
      'Optional collaboration: propose_ensemble can display one non-blocking suggestion. Do not propose for routine requests or when the user wants to work alone.',
      opts.ensemble.suggestions==='active'
        ? 'Consider parallel tasks, divergent approaches or repeated failures when a second perspective clearly helps.'
        : 'Suggest only for explicit requests or substantial independent workstreams with clear benefit.',
      opts.ensemble.suggestDuringWork===false?'Only suggest on the first step.':'You may suggest later when investigation reveals meaningful complexity.',
      opts.ensemble.suggestReview===false?'Do not propose review templates.':'Independent review can help with complex changes.',
      'Do not include sensitive information. A suggestion does not authorize spawning, delegating, or sharing context. Continue your task.'
    ].join(' '));
  }

  // Orchestrator instructions injected independently from regular prompt presets
  if (opts.paneRole === 'orchestrator' && opts.orchestrator.enabled) {
    const isMultiPane = opts.peers.length > 1;
    const workerHint = opts.orchestrator.workerModel
      ? `Preferred lightweight worker model: \`${opts.orchestrator.workerModel}\` (approval mode: \`${opts.orchestrator.workerApprovalMode}\`).`
      : 'No dedicated worker model set; headless subagents inherit your active model unless an authorized model from `list_available_models` is chosen.';
    sections.push(
      [
        '## Orchestrator Role',
        opts.orchestrator.plannerInstruction || DEFAULT_ORCHESTRATOR_INSTRUCTION,
        `- ${workerHint}`,
        isMultiPane
          ? `- Mode: **Multi-Window Ensemble Orchestrator** (${opts.peers.length} visible seats). Coordinate existing visible seats first via \`create_task\` / \`send_to_pane\` / \`read_pane_summary\`. Use \`delegate_subagent\` only for quick disposable read-only lookups so background subagents never duplicate tracked tasks on visible seats.`
          : '- Mode: **Single-Pane Headless Orchestrator** (distinct from multi-window Ensemble). Prefer `delegate_subagent` to dispatch focused background research, reviews, or scoped subtasks without opening split panes; you may invoke multiple read-only `delegate_subagent` calls in parallel. Do NOT call `spawn_pane` unless the user explicitly asks to open interactive multi-window Ensemble seats.',
        'Invitations via `spawn_pane` require human confirmation. Never assume a new pane exists or send it work until listed. Do not wait or poll.',
        ...(opts.tools.some(t => t.name === 'list_available_models')
          ? ['- When unsure about delegation, check `get_capabilities`. Before choosing a non-default worker model, use `list_available_models` and select an authorized model.']
          : []),
        opts.tools.some(t => t.name === 'create_task') && isMultiPane
          ? '- For tracked work, use only existing panes confirmed by `list_panes`. Use `create_task` once per assignment with acceptance criteria. Use returned IDs for dependencies. Parent IDs group tasks only. Task updates arrive at the next inference step. Use `list_tasks` for an overview or `get_task_result` for evidence by ID. Do not poll. A human must accept each result. Never duplicate the same task via relay.'
          : '- Synthesize subagent reports concisely and verify key deliverables before answering.'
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

  if(opts.isolated) sections.push('This run is in an isolated Git worktree. Use only the current working directory for project files. Ignore older workspace paths in chat. Leave integration to the user.');
  return sections.join('\n\n');
}
