import { existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { McpServerConfig } from './types';

/**
 * Scans local GDBox, Claude Code (~/.claude.json / ~/.claude/settings.json),
 * and Codex (~/.codex/config.toml) for BOTH Streamable HTTP and Stdio MCP servers.
 */
export function discoverLocalMcpServers(): { servers: McpServerConfig[]; sources: string[] } {
  const found: McpServerConfig[] = [];
  const sources: string[] = [];

  // 1. Godot Box (%APPDATA%\GDBox\mcp-server.json)
  const gdboxPath = path.join(process.env.APPDATA ?? '', 'GDBox', 'mcp-server.json');
  if (existsSync(gdboxPath)) {
    try {
      const parsed = JSON.parse(readFileSync(gdboxPath, 'utf8')) as { port?: number; token?: string };
      if (parsed.port && parsed.token) {
        found.push({
          id: 'gdbox-local',
          name: 'godot-box',
          transport: 'http',
          url: `http://127.0.0.1:${parsed.port}/`,
          headers: { Authorization: `Bearer ${parsed.token}` },
          enabled: true,
          source: 'gdbox'
        });
        sources.push('GDBox');
      }
    } catch {
      // ignore malformed
    }
  }

  // 2. Claude Code (~/.claude.json & ~/.claude/settings.json) — HTTP + Stdio
  const home = os.homedir();
  const claudePaths = [
    path.join(home, '.claude.json'),
    path.join(home, '.claude', 'settings.json')
  ];
  let claudeAdded = false;
  for (const cp of claudePaths) {
    if (!existsSync(cp)) continue;
    try {
      const json = JSON.parse(readFileSync(cp, 'utf8')) as {
        mcpServers?: Record<
          string,
          {
            url?: string;
            headers?: Record<string, string>;
            command?: string;
            args?: string[];
            env?: Record<string, string>;
          }
        >;
      };
      for (const [name, entry] of Object.entries(json.mcpServers ?? {})) {
        if (entry?.url && /^https?:\/\//i.test(entry.url)) {
          found.push({
            id: `claude-${name}`,
            name,
            transport: 'http',
            url: entry.url,
            headers: entry.headers,
            enabled: true,
            source: 'claude'
          });
          claudeAdded = true;
        } else if (entry?.command && entry.command.trim()) {
          found.push({
            id: `claude-stdio-${name}`,
            name,
            transport: 'stdio',
            url: '',
            command: entry.command.trim(),
            args: Array.isArray(entry.args) ? entry.args.map(String) : [],
            env: entry.env,
            enabled: true,
            source: 'claude'
          });
          claudeAdded = true;
        }
      }
    } catch {
      // ignore
    }
  }
  if (claudeAdded) sources.push('Claude Code');

  // 3. Codex (~/.codex/config.toml) — HTTP + Stdio [mcp_servers.<name>] block parser
  const codexToml = path.join(home, '.codex', 'config.toml');
  if (existsSync(codexToml)) {
    try {
      const raw = readFileSync(codexToml, 'utf8');
      const blockRegex = /\[mcp_servers\.([A-Za-z0-9_-]+)\]([\s\S]*?)(?=\n\[|$)/g;
      let match: RegExpExecArray | null;
      let codexAdded = false;
      while ((match = blockRegex.exec(raw)) !== null) {
        const name = match[1];
        const body = match[2];
        const urlMatch = body.match(/^\s*url\s*=\s*["']([^"']+)["']/m);
        const cmdMatch = body.match(/^\s*command\s*=\s*["']([^"']+)["']/m);

        if (urlMatch) {
          const headers: Record<string, string> = {};
          const authMatch = body.match(/Authorization\s*=\s*["']([^"']+)["']/);
          if (authMatch) headers.Authorization = authMatch[1];
          found.push({
            id: `codex-${name}`,
            name,
            transport: 'http',
            url: urlMatch[1],
            headers: Object.keys(headers).length ? headers : undefined,
            enabled: true,
            source: 'codex'
          });
          codexAdded = true;
        } else if (cmdMatch) {
          const argsMatch = body.match(/^\s*args\s*=\s*\[([^\]]*)\]/m);
          const args = argsMatch
            ? Array.from(argsMatch[1].matchAll(/["']([^"']+)["']/g)).map((m) => m[1])
            : [];
          found.push({
            id: `codex-stdio-${name}`,
            name,
            transport: 'stdio',
            url: '',
            command: cmdMatch[1],
            args,
            enabled: true,
            source: 'codex'
          });
          codexAdded = true;
        }
      }
      if (codexAdded) sources.push('Codex');
    } catch {
      // ignore
    }
  }

  // Deduplicate by transport + endpoint key
  const deduped: McpServerConfig[] = [];
  const seenKey = new Set<string>();
  for (const s of found) {
    const key =
      s.transport === 'stdio'
        ? `stdio:${(s.command ?? '').toLowerCase()}|${(s.args ?? []).join(' ')}`
        : `http:${s.url.replace(/\/+$/, '').toLowerCase()}`;
    if (seenKey.has(key)) continue;
    seenKey.add(key);
    deduped.push(s);
  }

  return { servers: deduped, sources };
}
