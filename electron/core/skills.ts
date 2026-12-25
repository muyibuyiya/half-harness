import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { CustomCommandEntry, SkillEntry, SkillsSnapshot } from './types';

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

function scanSkillsDir(baseDir: string, scope: 'project' | 'global'): SkillEntry[] {
  if (!existsSync(baseDir)) return [];
  const results: SkillEntry[] = [];
  let entries;
  try {
    entries = readdirSync(baseDir, { withFileTypes: true });
  } catch {
    return [];
  }

  for (const entry of entries) {
    if (entry.isDirectory()) {
      const skillFile = path.join(baseDir, entry.name, 'SKILL.md');
      if (!existsSync(skillFile)) continue;
      try {
        const raw = readFileSync(skillFile, 'utf8');
        const { meta, body } = parseFrontmatter(raw);
        results.push({
          id: `${scope}:${entry.name}`,
          name: meta.name || entry.name,
          description: meta.description || body.split(/\r?\n/)[0]?.slice(0, 120) || '自定义技能包',
          filePath: skillFile,
          scope
        });
      } catch {
        // ignore unreadable skill
      }
    } else if (entry.name.endsWith('.md')) {
      const skillFile = path.join(baseDir, entry.name);
      const baseName = entry.name.replace(/\.md$/i, '');
      try {
        const raw = readFileSync(skillFile, 'utf8');
        const { meta, body } = parseFrontmatter(raw);
        results.push({
          id: `${scope}:${baseName}`,
          name: meta.name || baseName,
          description: meta.description || body.split(/\r?\n/)[0]?.slice(0, 120) || '自定义技能包',
          filePath: skillFile,
          scope
        });
      } catch {
        // ignore
      }
    }
  }
  return results;
}

function scanCommandsDir(baseDir: string, scope: 'project' | 'global'): CustomCommandEntry[] {
  if (!existsSync(baseDir)) return [];
  const results: CustomCommandEntry[] = [];
  let entries;
  try {
    entries = readdirSync(baseDir, { withFileTypes: true });
  } catch {
    return [];
  }

  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
    const full = path.join(baseDir, entry.name);
    const slug = entry.name
      .replace(/\.md$/i, '')
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-');
    if (!slug) continue;
    try {
      const raw = readFileSync(full, 'utf8');
      const { meta, body } = parseFrontmatter(raw);
      if (!body) continue;
      results.push({
        id: `${scope}:${slug}`,
        cmd: `/${slug}`,
        name: meta.name || slug,
        description: meta.description || body.split(/\r?\n/)[0]?.slice(0, 100) || '自定义斜杠命令',
        template: body,
        filePath: full,
        scope
      });
    } catch {
      // ignore
    }
  }
  return results;
}

let extraPluginProvider:
  | (() => { skills: SkillEntry[]; commands: CustomCommandEntry[] })
  | null = null;

export function registerPluginSkillsProvider(
  provider: () => { skills: SkillEntry[]; commands: CustomCommandEntry[] }
): void {
  extraPluginProvider = provider;
}

export function discoverSkillsAndCommands(workspaceDir: string): SkillsSnapshot {
  const globalBase = path.join(os.homedir(), '.halfharness');
  const projectBase = workspaceDir ? path.join(workspaceDir, '.halfharness') : '';

  const skillMap = new Map<string, SkillEntry>();
  if (extraPluginProvider) {
    for (const s of extraPluginProvider().skills) {
      skillMap.set(s.name.toLowerCase(), s);
    }
  }
  for (const s of scanSkillsDir(path.join(globalBase, 'skills'), 'global')) {
    skillMap.set(s.name.toLowerCase(), s);
  }
  if (projectBase) {
    for (const s of scanSkillsDir(path.join(projectBase, 'skills'), 'project')) {
      skillMap.set(s.name.toLowerCase(), s);
    }
  }

  const cmdMap = new Map<string, CustomCommandEntry>();
  if (extraPluginProvider) {
    for (const c of extraPluginProvider().commands) {
      cmdMap.set(c.cmd, c);
    }
  }
  for (const c of scanCommandsDir(path.join(globalBase, 'commands'), 'global')) {
    cmdMap.set(c.cmd, c);
  }
  if (projectBase) {
    for (const c of scanCommandsDir(path.join(projectBase, 'commands'), 'project')) {
      cmdMap.set(c.cmd, c);
    }
  }

  return {
    skills: Array.from(skillMap.values()).sort((a, b) => a.name.localeCompare(b.name)),
    commands: Array.from(cmdMap.values()).sort((a, b) => a.cmd.localeCompare(b.cmd))
  };
}

export function readSkillContent(workspaceDir: string, skillName: string): string {
  const snap = discoverSkillsAndCommands(workspaceDir);
  const target = snap.skills.find(
    (s) => s.name.toLowerCase() === skillName.trim().toLowerCase()
  );
  if (!target) {
    const names = snap.skills.map((s) => s.name).join(', ') || '(none)';
    throw new Error(`Skill "${skillName}" not found. Available skills: ${names}`);
  }
  return readFileSync(target.filePath, 'utf8').slice(0, 24_000);
}

export function createStarterSkillOrCommand(opts: {
  workspaceDir: string;
  kind: 'skill' | 'command';
  scope: 'project' | 'global';
  name: string;
  description: string;
  body: string;
}): { filePath: string; snapshot: SkillsSnapshot } {
  const slug = opts.name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!slug) throw new Error('请输入英文/数字名称（例如 code-audit）。');

  const rootDir =
    opts.scope === 'project' && opts.workspaceDir
      ? path.join(opts.workspaceDir, '.halfharness')
      : path.join(os.homedir(), '.halfharness');

  const frontmatter = `---\nname: ${slug}\ndescription: ${opts.description.trim() || slug}\n---\n\n${opts.body.trim()}\n`;

  let filePath: string;
  if (opts.kind === 'skill') {
    filePath = path.join(rootDir, 'skills', slug, 'SKILL.md');
  } else {
    filePath = path.join(rootDir, 'commands', `${slug}.md`);
  }

  mkdirSync(path.dirname(filePath), { recursive: true });
  writeFileSync(filePath, frontmatter, 'utf8');
  return { filePath, snapshot: discoverSkillsAndCommands(opts.workspaceDir) };
}
