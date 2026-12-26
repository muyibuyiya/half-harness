import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  readPluginManifestProgrammableParts,
  writeProgrammablePluginFiles
} from './pluginRuntime';
import type {
  CustomCommandEntry,
  ExternalPluginCandidate,
  InstalledPluginRecord,
  MarketplacePluginItem,
  McpServerConfig,
  PluginComponentStats,
  PluginSourceKind,
  SkillEntry,
  ToolRisk
} from './types';

interface ParsedPluginContents {
  name: string;
  description: string;
  version?: string;
  skills: SkillEntry[];
  commands: CustomCommandEntry[];
  rules: Array<{ name: string; content: string; filePath: string }>;
  mcpServers: McpServerConfig[];
  stats: PluginComponentStats;
}

interface MarketplacePluginDefinition extends MarketplacePluginItem {
  mcpConfig?: Record<
    string,
    {
      transport?: 'http' | 'stdio';
      command?: string;
      args?: string[];
      url?: string;
      headers?: Record<string, string>;
    }
  >;
  skills?: Array<{ slug: string; name: string; description: string; body: string }>;
  commands?: Array<{ slug: string; name: string; description: string; body: string }>;
  panels?: Array<{ id: string; title: string; html: string }>;
}

const MARKETPLACE_DEFINITIONS: MarketplacePluginDefinition[] = [
  {
    id: 'creator-mode-studio',
    name: 'Creator Mode · 插件共创套件',
    description: '对话即开发插件：内置 Half Harness 插件 SDK 规范、/create-plugin 指令与右侧共创面板，随时用自然语言生成自定义工具与 UI 面板并热加载。',
    category: '开发与文档',
    icon: 'sparkles',
    featured: true,
    tags: ['Creator Mode', '自定义UI', '自定义工具'],
    skills: [
      {
        slug: 'creator-mode',
        name: 'creator-mode',
        description: 'Author and hot-mount programmable Half Harness plugins with custom Node tools and sandboxed HTML UI panels.',
        body: [
          '# Half Harness Creator Mode Plugin SDK',
          'Use the built-in `create_plugin_scaffold` tool to build and immediately hot-mount a plugin.',
          '',
          '## Capabilities',
          '1. **Custom Backend Tool (`tools/*.cjs`)**: Export `module.exports = async function execute(args, ctx) { return { output: "..." }; }` (Node 22 + full fs/fetch access).',
          '2. **Custom UI Panel (`ui/panel.html`)**: Rendered in a sandboxed RightDrawer panel with Half Harness theme variables (`--hh-bg`, `--hh-card`, `--hh-well`, `--hh-fg`, `--hh-fg-muted`, `--hh-accent`, `--hh-accent-fg`, `--hh-border`, `--hh-green`, `--hh-red`) pre-injected.',
          '3. **Panel Bridge SDK (`window.halfHarnessPlugin`)**:',
          '   - `await window.halfHarnessPlugin.callTool(toolName, args)` -> calls this plugin\'s backend tool',
          '   - `window.halfHarnessPlugin.sendToChat(text)` -> prefills/sends text to the active chat',
          '   - `window.halfHarnessPlugin.toast(message)` -> shows a toast notification',
          '   - `window.halfHarnessPlugin.getState()` / `setState(obj)` -> persists panel state across reloads',
          '',
          '## Guidelines',
          '- Design clean, theme-adaptive HTML/CSS using `var(--hh-*)` tokens so the panel looks native in Light, Dark, Frosted, and Liquid Glass themes.',
          '- After calling `create_plugin_scaffold`, tell the user to switch to the RightDrawer「扩展」tab to use their new panel immediately.'
        ].join('\n')
      }
    ],
    commands: [
      {
        slug: 'create-plugin',
        name: 'create-plugin',
        description: '用自然语言生成一个带自定义工具或 UI 面板的 Half Harness 插件并热加载',
        body: '请先加载 `creator-mode` 技能，然后使用 `create_plugin_scaffold` 工具为我编写并热加载以下插件：$ARGUMENTS'
      }
    ],
    panels: [
      {
        id: 'creator-launcher',
        title: '插件共创台',
        html: `<!doctype html>
<html>
<head><meta charset="utf-8" />
<style>
  .card { background: var(--hh-card); border: 1px solid var(--hh-border); border-radius: 14px; padding: 12px; margin-bottom: 10px; }
  .title { font-weight: 600; font-size: 13.5px; margin-bottom: 4px; }
  .sub { font-size: 11.5px; color: var(--hh-fg-muted); margin-bottom: 10px; }
  .btn { display: block; width: 100%; text-align: left; background: var(--hh-well); border: 1px solid var(--hh-border); border-radius: 10px; padding: 8px 10px; margin-bottom: 6px; cursor: pointer; font-size: 12px; color: var(--hh-fg); transition: opacity .15s; }
  .btn:hover { border-color: var(--hh-accent); }
  .primary { background: var(--hh-accent); color: var(--hh-accent-fg); border: none; text-align: center; font-weight: 600; border-radius: 999px; padding: 8px 14px; }
  textarea { width: 100%; min-height: 70px; background: var(--hh-well); border: 1px solid var(--hh-border); border-radius: 10px; padding: 8px; font-size: 12px; resize: vertical; outline: none; margin-bottom: 8px; }
</style>
</head>
<body>
  <div class="card">
    <div class="title">Creator Mode · 对话生成插件</div>
    <div class="sub">描述想要的侧边工具或 UI 小组件，AI 会自动编写代码并热挂载到右侧抽屉。</div>
    <textarea id="idea" placeholder="例如：帮我做一个带计时统计的番茄钟，或 JSON/正则实时调试面板…"></textarea>
    <button class="btn primary" id="go">发送到对话并生成插件</button>
  </div>
  <div class="card">
    <div class="title">快捷灵感模板</div>
    <button class="btn" data-prompt="/create-plugin 做一个极简番茄钟面板（25分钟专注 / 5分钟休息，带进度条、自定义时长与持久化今日完成次数）">🍅 番茄钟专注计时器</button>
    <button class="btn" data-prompt="/create-plugin 做一个 JSON 格式化与正则测试小工具面板，支持一键美化、压缩和正则高亮匹配">🧰 JSON 与正则调试器</button>
    <button class="btn" data-prompt="/create-plugin 做一个 API 快捷测试器插件：包含自定义 Node 工具 http_probe 发起请求，以及带 URL/Method/Header/Body 和响应预览的右侧面板">⚡ HTTP 接口调试面板（含自定义工具）</button>
  </div>
  <script>
    document.getElementById('go').addEventListener('click', function() {
      var v = document.getElementById('idea').value.trim();
      if (!v) { window.halfHarnessPlugin.toast('请先输入你想生成的插件想法'); return; }
      window.halfHarnessPlugin.sendToChat('/create-plugin ' + v);
      window.halfHarnessPlugin.toast('已填入对话框，按回车即可生成插件');
    });
    document.querySelectorAll('[data-prompt]').forEach(function(btn) {
      btn.addEventListener('click', function() {
        window.halfHarnessPlugin.sendToChat(btn.getAttribute('data-prompt'));
        window.halfHarnessPlugin.toast('已填入插件生成指令');
      });
    });
  </script>
</body>
</html>`
      }
    ]
  },
  {
    id: 'context7',
    name: 'Context7',
    description: '实时查询主流开源框架与 SDK 的最新官方文档和代码示例，避免模型使用过时 API。',
    category: '开发与文档',
    icon: 'book',
    featured: true,
    tags: ['MCP', '文档检索'],
    mcpConfig: {
      context7: {
        transport: 'stdio',
        command: 'npx',
        args: ['-y', '@upstash/context7-mcp']
      }
    }
  },
  {
    id: 'playwright-mcp',
    name: 'Playwright 浏览器测试',
    description: '通过官方 Playwright MCP 控制真实浏览器完成页面交互、截图与端到端回归测试。',
    category: '开发与文档',
    icon: 'globe',
    tags: ['MCP', '自动化测试'],
    mcpConfig: {
      playwright: {
        transport: 'stdio',
        command: 'npx',
        args: ['-y', '@playwright/mcp@latest']
      }
    }
  },
  {
    id: 'sequential-thinking',
    name: 'Sequential Thinking',
    description: '提供结构化分步推理工具，帮助模型拆解复杂架构决策与多阶段排错。',
    category: '开发与文档',
    icon: 'brain',
    tags: ['MCP', '深度推理'],
    mcpConfig: {
      'sequential-thinking': {
        transport: 'stdio',
        command: 'npx',
        args: ['-y', '@modelcontextprotocol/server-sequential-thinking']
      }
    }
  },
  {
    id: 'github-mcp',
    name: 'GitHub',
    description: '在对话中直接查询仓库 Issue、Pull Request、提交记录与代码搜索。',
    category: '效率与协作',
    icon: 'git',
    tags: ['MCP', '代码托管'],
    mcpConfig: {
      github: {
        transport: 'stdio',
        command: 'npx',
        args: ['-y', '@modelcontextprotocol/server-github']
      }
    }
  },
  {
    id: 'memory-graph',
    name: 'Memory 知识图谱',
    description: '跨会话持久化实体与关系记忆图谱，让智能体长期记住项目偏好与架构脉络。',
    category: '效率与协作',
    icon: 'database',
    tags: ['MCP', '长期记忆'],
    mcpConfig: {
      memory: {
        transport: 'stdio',
        command: 'npx',
        args: ['-y', '@modelcontextprotocol/server-memory']
      }
    }
  },
  {
    id: 'fetch-web',
    name: 'Fetch 网页抓取',
    description: '使用官方 Fetch MCP 将网页内容快速转换为干净 Markdown 供模型阅读。',
    category: '效率与协作',
    icon: 'globe',
    tags: ['MCP', '网页提取'],
    mcpConfig: {
      fetch: {
        transport: 'stdio',
        command: 'uvx',
        args: ['mcp-server-fetch']
      }
    }
  },
  {
    id: 'arch-review-pack',
    name: '架构与代码评审包',
    description: '内置系统性架构审查技能与 /arch-review 指令，一键定位边界缺陷、性能隐患与重构方案。',
    category: '工作流技能包',
    icon: 'code',
    tags: ['Skill', '指令'],
    skills: [
      {
        slug: 'architecture-review',
        name: 'architecture-review',
        description: 'Systematic architecture, concurrency, security, and maintainability review.',
        body: [
          '# Architecture & Code Review Protocol',
          '1. Map module boundaries, data flow, and external dependencies before commenting.',
          '2. Prioritize correctness bugs, race conditions, security flaws, and silent failure paths.',
          '3. Cite concrete file paths and symbols for every finding.',
          '4. Propose minimal, low-risk fixes ordered by impact.'
        ].join('\n')
      }
    ],
    commands: [
      {
        slug: 'arch-review',
        name: 'arch-review',
        description: '对当前改动或指定模块执行架构与缺陷评审',
        body: '请加载 `architecture-review` 技能，对当前工作区最近改动或 $ARGUMENTS 进行深度架构与缺陷评审，按严重程度分级列出问题与最小修复建议。'
      }
    ]
  },
  {
    id: 'tdd-workflow-pack',
    name: '测试驱动开发包 (TDD)',
    description: '提供红-绿-重构闭环技能与 /tdd 指令，先写失败用例再落地最小实现。',
    category: '工作流技能包',
    icon: 'sparkles',
    tags: ['Skill', '指令'],
    skills: [
      {
        slug: 'tdd-workflow',
        name: 'tdd-workflow',
        description: 'Red-Green-Refactor disciplined test-driven development workflow.',
        body: [
          '# TDD Workflow',
          '1. Red: Write a minimal failing unit/integration test describing the exact desired behavior.',
          '2. Run the test suite to verify the new test fails for the expected reason.',
          '3. Green: Implement the smallest clean production change to pass all tests.',
          '4. Refactor: Simplify while keeping tests green.'
        ].join('\n')
      }
    ],
    commands: [
      {
        slug: 'tdd',
        name: 'tdd',
        description: '使用红-绿-重构 TDD 流程实现需求',
        body: '请加载 `tdd-workflow` 技能，严格按照先写失败测试 → 运行验证 → 最小实现 → 复测重构的流程完成：$ARGUMENTS'
      }
    ]
  },
  {
    id: 'security-audit-pack',
    name: '安全审计专家包',
    description: '检查密钥泄漏、注入风险、权限越界与不安全依赖，提供 /security-audit 快捷指令。',
    category: '工作流技能包',
    icon: 'shield',
    tags: ['Skill', '指令'],
    skills: [
      {
        slug: 'security-audit',
        name: 'security-audit',
        description: 'Audit codebases for injection risks, secret exposure, auth gaps, and unsafe I/O.',
        body: [
          '# Security Audit Checklist',
          '- Secrets & credentials hardcoded in source or logs',
          '- Command / SQL / XSS / Path traversal injection vectors',
          '- Missing authentication or privilege boundaries',
          '- Unsafe deserialization, SSRF, or overly permissive CORS/CSP'
        ].join('\n')
      }
    ],
    commands: [
      {
        slug: 'security-audit',
        name: 'security-audit',
        description: '对工作区或指定路径进行安全漏洞与密钥泄漏扫描',
        body: '请加载 `security-audit` 技能，全面检查当前项目或 $ARGUMENTS 是否存在安全隐患与敏感信息泄漏，给出修复方案。'
      }
    ]
  }
];

function parseFrontmatter(raw: string): { meta: Record<string, string>; body: string } {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) return { meta: {}, body: raw.trim() };
  const meta: Record<string, string> = {};
  for (const line of match[1].split(/\r?\n/)) {
    const m = line.match(/^([a-zA-Z0-9_-]+)\s*:\s*(.+)$/);
    if (m) {
      meta[m[1].trim().toLowerCase()] = m[2].trim().replace(/^["']|["']$/g, '');
    }
  }
  return { meta, body: match[2].trim() };
}

function readJsonSafe(filePath: string): Record<string, unknown> | null {
  if (!existsSync(filePath)) return null;
  try {
    return JSON.parse(readFileSync(filePath, 'utf8')) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * Universal declarative plugin directory inspector.
 * Natively understands Antigravity (`plugin.json`, `mcp_config.json`),
 * Claude Code (`.claude-plugin/plugin.json`, `.mcp.json`),
 * Codex (`SKILL.md` directories), and Cursor (`rules/*.mdc`).
 */
export function inspectPluginDirectory(
  dirPath: string,
  pluginId: string,
  fallbackName?: string
): ParsedPluginContents {
  const resolved = path.resolve(dirPath);
  const manifest =
    readJsonSafe(path.join(resolved, 'plugin.json')) ??
    readJsonSafe(path.join(resolved, '.claude-plugin', 'plugin.json')) ??
    readJsonSafe(path.join(resolved, 'package.json'));

  let name =
    (typeof manifest?.displayName === 'string' && manifest.displayName) ||
    (typeof manifest?.name === 'string' && manifest.name) ||
    fallbackName ||
    path.basename(resolved);
  let description =
    (typeof manifest?.description === 'string' && manifest.description) || '';
  const version = typeof manifest?.version === 'string' ? manifest.version : undefined;

  const skills: SkillEntry[] = [];
  const commands: CustomCommandEntry[] = [];
  const rules: Array<{ name: string; content: string; filePath: string }> = [];
  const mcpServers: McpServerConfig[] = [];

  if (!existsSync(resolved)) {
    return {
      name,
      description,
      version,
      skills,
      commands,
      rules,
      mcpServers,
      stats: { skills: 0, commands: 0, rules: 0, mcpServers: 0 }
    };
  }

  // 1. Skills: root SKILL.md (single-skill package like Codex/AGY skill) or skills/*/SKILL.md
  const rootSkill = path.join(resolved, 'SKILL.md');
  if (existsSync(rootSkill)) {
    try {
      const raw = readFileSync(rootSkill, 'utf8');
      const { meta, body } = parseFrontmatter(raw);
      const sName = meta.name || path.basename(resolved);
      const sDesc = meta.description || body.split(/\r?\n/)[0]?.slice(0, 120) || '兼容技能';
      if (!manifest?.name) name = sName;
      if (!description) description = sDesc;
      skills.push({
        id: `plugin:${pluginId}:${sName}`,
        name: sName,
        description: sDesc,
        filePath: rootSkill,
        scope: 'global'
      });
    } catch {
      // ignore
    }
  }

  const skillsDir = path.join(resolved, 'skills');
  if (existsSync(skillsDir)) {
    try {
      for (const entry of readdirSync(skillsDir, { withFileTypes: true })) {
        if (entry.isDirectory()) {
          const sf = path.join(skillsDir, entry.name, 'SKILL.md');
          if (!existsSync(sf)) continue;
          const raw = readFileSync(sf, 'utf8');
          const { meta, body } = parseFrontmatter(raw);
          skills.push({
            id: `plugin:${pluginId}:${entry.name}`,
            name: meta.name || entry.name,
            description: meta.description || body.split(/\r?\n/)[0]?.slice(0, 120) || '插件技能',
            filePath: sf,
            scope: 'global',
            pluginName: name
          });
        } else if (entry.name.endsWith('.md')) {
          const sf = path.join(skillsDir, entry.name);
          const base = entry.name.replace(/\.md$/i, '');
          const raw = readFileSync(sf, 'utf8');
          const { meta, body } = parseFrontmatter(raw);
          skills.push({
            id: `plugin:${pluginId}:${base}`,
            name: meta.name || base,
            description: meta.description || body.split(/\r?\n/)[0]?.slice(0, 120) || '插件技能',
            filePath: sf,
            scope: 'global',
            pluginName: name
          });
        }
      }
    } catch {
      // ignore
    }
  }

  // 2. Commands: commands/*.md
  const commandsDir = path.join(resolved, 'commands');
  if (existsSync(commandsDir)) {
    try {
      for (const entry of readdirSync(commandsDir, { withFileTypes: true })) {
        if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
        const full = path.join(commandsDir, entry.name);
        const slug = entry.name
          .replace(/\.md$/i, '')
          .toLowerCase()
          .replace(/[^a-z0-9_-]+/g, '-');
        if (!slug) continue;
        const raw = readFileSync(full, 'utf8');
        const { meta, body } = parseFrontmatter(raw);
        if (!body) continue;
        commands.push({
          id: `plugin:${pluginId}:${slug}`,
          cmd: `/${slug}`,
          name: meta.name || slug,
          description: meta.description || body.split(/\r?\n/)[0]?.slice(0, 100) || '插件指令',
          template: body,
          filePath: full,
          scope: 'global'
        });
      }
    } catch {
      // ignore
    }
  }

  // 3. Rules: rules/*.md / rules/*.mdc / root *.mdc
  const ruleDirs = [path.join(resolved, 'rules'), resolved];
  const seenRulePaths = new Set<string>();
  for (const rDir of ruleDirs) {
    if (!existsSync(rDir)) continue;
    try {
      for (const entry of readdirSync(rDir, { withFileTypes: true })) {
        if (!entry.isFile()) continue;
        const isRoot = rDir === resolved;
        if (isRoot && !entry.name.endsWith('.mdc')) continue;
        if (!isRoot && !entry.name.endsWith('.md') && !entry.name.endsWith('.mdc')) continue;
        const full = path.join(rDir, entry.name);
        if (seenRulePaths.has(full)) continue;
        seenRulePaths.add(full);
        const raw = readFileSync(full, 'utf8');
        const { body } = parseFrontmatter(raw);
        if (body) {
          rules.push({ name: entry.name, content: body.slice(0, 6000), filePath: full });
        }
      }
    } catch {
      // ignore
    }
  }

  // 4. MCP servers: mcp_config.json / .mcp.json / mcp.json
  const mcpCandidates = [
    path.join(resolved, 'mcp_config.json'),
    path.join(resolved, '.mcp.json'),
    path.join(resolved, 'mcp.json')
  ];
  const seenMcpNames = new Set<string>();
  for (const mf of mcpCandidates) {
    const rawObj = readJsonSafe(mf);
    if (!rawObj) continue;
    const map = (rawObj.mcpServers ?? rawObj.servers ?? rawObj) as Record<
      string,
      {
        command?: string;
        args?: string[];
        env?: Record<string, string>;
        url?: string;
        serverUrl?: string;
        headers?: Record<string, string>;
        transport?: 'http' | 'stdio';
      }
    >;
    if (!map || typeof map !== 'object') continue;
    for (const [srvName, cfg] of Object.entries(map)) {
      if (!cfg || typeof cfg !== 'object') continue;
      if (seenMcpNames.has(srvName)) continue;
      const url = cfg.url || cfg.serverUrl || '';
      const cmd = cfg.command || '';
      if (!url && !cmd) continue;
      seenMcpNames.add(srvName);
      mcpServers.push({
        id: `plugin-mcp-${pluginId}-${srvName}`,
        name: `${name} · ${srvName}`,
        transport: cfg.transport ?? (cmd ? 'stdio' : 'http'),
        url,
        headers: cfg.headers,
        command: cmd || undefined,
        args: Array.isArray(cfg.args) ? cfg.args.map(String) : undefined,
        env: cfg.env,
        enabled: true,
        source: 'plugin',
        pluginId,
        pluginName: name
      });
    }
  }

  const prog = readPluginManifestProgrammableParts(resolved);
  if (!description) {
    const parts: string[] = [];
    if (skills.length) parts.push(`${skills.length} 项技能`);
    if (commands.length) parts.push(`${commands.length} 条指令`);
    if (mcpServers.length) parts.push(`${mcpServers.length} 个 MCP`);
    if (rules.length) parts.push(`${rules.length} 条规则`);
    if (prog.tools.length) parts.push(`${prog.tools.length} 个自定义工具`);
    if (prog.panels.length) parts.push(`${prog.panels.length} 个 UI 面板`);
    description = parts.length ? `包含 ${parts.join(' · ')}` : '本地兼容插件目录';
  }

  return {
    name,
    description,
    version,
    skills,
    commands,
    rules,
    mcpServers,
    stats: {
      skills: skills.length,
      commands: commands.length,
      rules: rules.length,
      mcpServers: mcpServers.length,
      tools: prog.tools.length,
      panels: prog.panels.length
    }
  };
}

interface StoredPluginEntry {
  id: string;
  name: string;
  description: string;
  version?: string;
  source: PluginSourceKind;
  dirPath: string;
  enabled: boolean;
  installedAt: number;
  marketplaceId?: string;
  icon?: string;
}

export class PluginManager {
  private entries: StoredPluginEntry[] = [];
  private pluginsRootDir: string;

  constructor(private registryFilePath: string) {
    this.pluginsRootDir = path.join(os.homedir(), '.halfharness', 'plugins');
    this.entries = this.load();
  }

  private load(): StoredPluginEntry[] {
    if (!existsSync(this.registryFilePath)) return [];
    try {
      const parsed = JSON.parse(readFileSync(this.registryFilePath, 'utf8')) as unknown;
      return Array.isArray(parsed) ? (parsed as StoredPluginEntry[]) : [];
    } catch {
      return [];
    }
  }

  private persist(): void {
    mkdirSync(path.dirname(this.registryFilePath), { recursive: true });
    const tmp = `${this.registryFilePath}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.entries, null, 2), 'utf8');
    renameSync(tmp, this.registryFilePath);
  }

  getMarketplaceCatalog(): MarketplacePluginItem[] {
    return MARKETPLACE_DEFINITIONS.map(({ id, name, description, category, icon, featured, tags }) => ({
      id,
      name,
      description,
      category,
      icon,
      featured,
      tags
    }));
  }

  listInstalled(): InstalledPluginRecord[] {
    return this.entries.map((e) => {
      const parsed = inspectPluginDirectory(e.dirPath, e.id, e.name);
      return {
        ...e,
        name: e.name || parsed.name,
        description: e.description || parsed.description,
        version: e.version ?? parsed.version,
        stats: parsed.stats
      };
    });
  }

  /**
   * Scans other locally installed harnesses (Antigravity, Claude Code, Codex, Cursor)
   * for compatible declarative plugins, skills, rules, and MCP configs.
   */
  scanExternalHarnessPlugins(): ExternalPluginCandidate[] {
    const home = os.homedir();
    const installedPaths = new Set(this.entries.map((e) => path.resolve(e.dirPath).toLowerCase()));
    const candidates: ExternalPluginCandidate[] = [];
    const seenPaths = new Set<string>();

    const scanParentDir = (
      parentDir: string,
      source: ExternalPluginCandidate['source']
    ) => {
      if (!existsSync(parentDir)) return;
      try {
        for (const entry of readdirSync(parentDir, { withFileTypes: true })) {
          if (!entry.isDirectory()) continue;
          const full = path.resolve(path.join(parentDir, entry.name));
          const key = full.toLowerCase();
          if (seenPaths.has(key)) continue;
          const parsed = inspectPluginDirectory(full, `ext-${entry.name}`, entry.name);
          const total =
            parsed.stats.skills +
            parsed.stats.commands +
            parsed.stats.rules +
            parsed.stats.mcpServers;
          if (total === 0) continue;
          seenPaths.add(key);
          candidates.push({
            id: `${source}:${entry.name}`,
            name: parsed.name,
            description: parsed.description,
            source,
            dirPath: full,
            alreadyInstalled: installedPaths.has(key),
            stats: parsed.stats
          });
        }
      } catch {
        // ignore unreadable dir
      }
    };

    // Antigravity user plugins & skills
    scanParentDir(path.join(home, '.gemini', 'config', 'plugins'), 'antigravity');
    scanParentDir(path.join(home, '.gemini', 'config', 'skills'), 'antigravity');

    // Claude Code plugins & skills
    scanParentDir(path.join(home, '.claude', 'plugins'), 'claude');
    scanParentDir(path.join(home, '.claude', 'skills'), 'claude');

    // Codex skills
    scanParentDir(path.join(home, '.codex', 'skills'), 'codex');

    // Cursor global rules folder
    const cursorRules = path.resolve(path.join(home, '.cursor', 'rules'));
    if (existsSync(cursorRules) && !seenPaths.has(cursorRules.toLowerCase())) {
      const parsed = inspectPluginDirectory(cursorRules, 'ext-cursor-rules', 'Cursor 全局规则');
      if (parsed.stats.rules > 0) {
        candidates.push({
          id: 'cursor:global-rules',
          name: 'Cursor 全局规则',
          description: parsed.description,
          source: 'cursor',
          dirPath: cursorRules,
          alreadyInstalled: installedPaths.has(cursorRules.toLowerCase()),
          stats: parsed.stats
        });
      }
    }

    return candidates;
  }

  installFromMarketplace(marketplaceId: string): InstalledPluginRecord {
    const def = MARKETPLACE_DEFINITIONS.find((d) => d.id === marketplaceId);
    if (!def) throw new Error(`未找到市场插件：${marketplaceId}`);

    const existing = this.entries.find((e) => e.marketplaceId === marketplaceId);
    if (existing) {
      existing.enabled = true;
      this.persist();
      const parsed = inspectPluginDirectory(existing.dirPath, existing.id, existing.name);
      return { ...existing, stats: parsed.stats };
    }

    const dirPath = path.join(this.pluginsRootDir, def.id);
    mkdirSync(dirPath, { recursive: true });
    const manifestObj: Record<string, unknown> = {
      name: def.name,
      version: '1.0.0',
      description: def.description
    };

    if (def.panels && def.panels.length > 0) {
      const uiDir = path.join(dirPath, 'ui');
      mkdirSync(uiDir, { recursive: true });
      manifestObj.panels = def.panels.map((p) => {
        const rel = `ui/${p.id}.html`;
        writeFileSync(path.join(dirPath, rel), p.html, 'utf8');
        return { id: p.id, title: p.title, entry: rel };
      });
    }

    writeFileSync(path.join(dirPath, 'plugin.json'), JSON.stringify(manifestObj, null, 2), 'utf8');

    if (def.mcpConfig) {
      writeFileSync(
        path.join(dirPath, 'mcp_config.json'),
        JSON.stringify({ mcpServers: def.mcpConfig }, null, 2),
        'utf8'
      );
    }

    if (def.skills) {
      for (const s of def.skills) {
        const sDir = path.join(dirPath, 'skills', s.slug);
        mkdirSync(sDir, { recursive: true });
        writeFileSync(
          path.join(sDir, 'SKILL.md'),
          `---\nname: ${s.name}\ndescription: ${s.description}\n---\n\n${s.body}\n`,
          'utf8'
        );
      }
    }

    if (def.commands) {
      const cDir = path.join(dirPath, 'commands');
      mkdirSync(cDir, { recursive: true });
      for (const c of def.commands) {
        writeFileSync(
          path.join(cDir, `${c.slug}.md`),
          `---\nname: ${c.name}\ndescription: ${c.description}\n---\n\n${c.body}\n`,
          'utf8'
        );
      }
    }

    const entry: StoredPluginEntry = {
      id: `mkt-${def.id}`,
      name: def.name,
      description: def.description,
      version: '1.0.0',
      source: 'marketplace',
      dirPath,
      enabled: true,
      installedAt: Date.now(),
      marketplaceId: def.id,
      icon: def.icon
    };
    this.entries = [entry, ...this.entries];
    this.persist();
    const parsed = inspectPluginDirectory(dirPath, entry.id, entry.name);
    return { ...entry, stats: parsed.stats };
  }

  getPluginsRootDir(): string {
    return this.pluginsRootDir;
  }

  createAndMountProgrammablePlugin(opts: {
    slug: string;
    name: string;
    description: string;
    tool?: {
      name: string;
      description: string;
      risk?: ToolRisk;
      inputSchema?: Record<string, unknown>;
      code: string;
    };
    panel?: {
      id?: string;
      title: string;
      html: string;
    };
  }): InstalledPluginRecord {
    const { dirPath } = writeProgrammablePluginFiles({
      pluginsRootDir: this.pluginsRootDir,
      ...opts
    });
    return this.mountDirectory(dirPath, 'local', opts.name);
  }

  mountDirectory(
    dirPath: string,
    source: PluginSourceKind = 'local',
    nameOverride?: string
  ): InstalledPluginRecord {
    const resolved = path.resolve(dirPath);
    const existing = this.entries.find(
      (e) => path.resolve(e.dirPath).toLowerCase() === resolved.toLowerCase()
    );
    if (existing) {
      existing.enabled = true;
      this.persist();
      const parsed = inspectPluginDirectory(existing.dirPath, existing.id, existing.name);
      return { ...existing, stats: parsed.stats };
    }

    const id = `plg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const parsed = inspectPluginDirectory(resolved, id, nameOverride);
    const entry: StoredPluginEntry = {
      id,
      name: nameOverride || parsed.name,
      description: parsed.description,
      version: parsed.version,
      source,
      dirPath: resolved,
      enabled: true,
      installedAt: Date.now()
    };
    this.entries = [entry, ...this.entries];
    this.persist();
    return { ...entry, stats: parsed.stats };
  }

  toggle(pluginId: string, enabled: boolean): InstalledPluginRecord[] {
    const item = this.entries.find((e) => e.id === pluginId);
    if (item) {
      item.enabled = enabled;
      this.persist();
    }
    return this.listInstalled();
  }

  uninstall(pluginId: string): InstalledPluginRecord[] {
    const target = this.entries.find((e) => e.id === pluginId);
    this.entries = this.entries.filter((e) => e.id !== pluginId);
    this.persist();
    // Only delete files on disk if we created them inside ~/.halfharness/plugins
    if (target && target.source === 'marketplace') {
      const normalizedRoot = path.resolve(this.pluginsRootDir).toLowerCase();
      const normalizedTarget = path.resolve(target.dirPath).toLowerCase();
      if (normalizedTarget.startsWith(normalizedRoot + path.sep)) {
        try {
          rmSync(target.dirPath, { recursive: true, force: true });
        } catch {
          // ignore
        }
      }
    }
    return this.listInstalled();
  }

  getActiveBundle(): {
    skills: SkillEntry[];
    commands: CustomCommandEntry[];
    rules: Array<{ pluginName: string; name: string; content: string }>;
    mcpServers: McpServerConfig[];
  } {
    const skills: SkillEntry[] = [];
    const commands: CustomCommandEntry[] = [];
    const rules: Array<{ pluginName: string; name: string; content: string }> = [];
    const mcpServers: McpServerConfig[] = [];

    for (const e of this.entries) {
      if (!e.enabled) continue;
      const parsed = inspectPluginDirectory(e.dirPath, e.id, e.name);
      skills.push(...parsed.skills);
      commands.push(...parsed.commands);
      for (const r of parsed.rules) {
        rules.push({ pluginName: e.name || parsed.name, name: r.name, content: r.content });
      }
      mcpServers.push(...parsed.mcpServers);
    }

    return { skills, commands, rules, mcpServers };
  }
}
