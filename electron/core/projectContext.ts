import crypto from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { ProjectContextSnapshot, ProjectRuleInfo } from './types';

const RULE_CANDIDATES: Array<{ name: string; relPath: string }> = [
  { name: 'AGENTS.md', relPath: 'AGENTS.md' },
  { name: 'CLAUDE.md', relPath: 'CLAUDE.md' },
  { name: 'GEMINI.md', relPath: 'GEMINI.md' },
  { name: '.halfharness/rules.md', relPath: '.halfharness/rules.md' }
];

const MEMORY_REL_PATH = '.halfharness/MEMORY.md';

let memoryStorageRoot = '';
let getDisallowedRootsFn: (() => string[]) | null = null;

function normalizeDir(p: string): string {
  const resolved = path.resolve(p).replace(/[\\/]+$/, '');
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/**
 * Configures app-owned storage for per-project MEMORY.md so Half Harness
 * never creates stray `.halfharness/` folders inside user project roots.
 */
export function configureProjectMemoryStorage(
  rootDir: string,
  getDisallowedRoots?: () => string[]
): void {
  memoryStorageRoot = rootDir;
  getDisallowedRootsFn = getDisallowedRoots ?? null;
}

function isDisallowedContainerRoot(workspaceDir: string): boolean {
  if (!getDisallowedRootsFn) return false;
  const target = normalizeDir(workspaceDir);
  for (const raw of getDisallowedRootsFn()) {
    if (!raw?.trim()) continue;
    if (normalizeDir(raw) === target) return true;
  }
  return false;
}

function getAppManagedMemoryPath(workspaceDir: string): string {
  const norm = normalizeDir(workspaceDir);
  const hash = crypto.createHash('sha256').update(norm).digest('hex').slice(0, 12);
  const base = path.basename(workspaceDir).replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]/g, '_').slice(0, 32) || 'project';
  return path.join(memoryStorageRoot, `${base}-${hash}`, 'MEMORY.md');
}

export function getProjectMemoryPath(workspaceDir: string): string {
  if (memoryStorageRoot) {
    return getAppManagedMemoryPath(workspaceDir);
  }
  return path.join(workspaceDir, '.halfharness', 'MEMORY.md');
}

export function loadProjectContext(workspaceDir: string): {
  promptSections: string[];
  snapshot: ProjectContextSnapshot;
} {
  if (!workspaceDir || !existsSync(workspaceDir)) {
    return {
      promptSections: [],
      snapshot: { rules: [], memoryContent: '', memoryPath: '' }
    };
  }

  const promptSections: string[] = [];
  const rules: ProjectRuleInfo[] = [];

  for (const cand of RULE_CANDIDATES) {
    const full = path.join(workspaceDir, cand.relPath);
    if (!existsSync(full)) continue;
    try {
      const st = statSync(full);
      if (!st.isFile()) continue;
      const content = readFileSync(full, 'utf8').trim();
      if (!content) continue;
      rules.push({
        name: cand.name,
        relPath: cand.relPath,
        kind: 'rule',
        size: content.length
      });
      promptSections.push(`## Project Rules (${cand.name})\n${content.slice(0, 12_000)}`);
    } catch {
      // ignore unreadable files
    }
  }

  const memoryPath = getProjectMemoryPath(workspaceDir);
  const legacyMemoryPath = path.join(workspaceDir, '.halfharness', 'MEMORY.md');
  const activeMemoryPath = existsSync(memoryPath)
    ? memoryPath
    : existsSync(legacyMemoryPath)
      ? legacyMemoryPath
      : memoryPath;
  let memoryContent = '';
  if (existsSync(activeMemoryPath)) {
    try {
      memoryContent = readFileSync(activeMemoryPath, 'utf8').trim();
      if (memoryContent) {
        rules.push({
          name: 'MEMORY.md',
          relPath: memoryStorageRoot ? 'AppData/project-memory/MEMORY.md' : MEMORY_REL_PATH,
          kind: 'memory',
          size: memoryContent.length
        });
        promptSections.push(
          `## Persistent Project Memory (MEMORY.md)\n${memoryContent.slice(0, 8_000)}`
        );
      }
    } catch {
      // ignore
    }
  }

  return {
    promptSections,
    snapshot: {
      rules,
      memoryContent,
      memoryPath: activeMemoryPath
    }
  };
}

export function saveProjectMemory(
  workspaceDir: string,
  content: string,
  mode: 'replace' | 'append' = 'replace'
): ProjectContextSnapshot {
  if (!workspaceDir) {
    throw new Error('请先挂载一个本地项目文件夹再保存项目记忆。');
  }
  if (isDisallowedContainerRoot(workspaceDir)) {
    throw new Error('当前路径为默认项目总目录，请先进入具体的子项目文件夹再保存项目记忆。');
  }
  const memoryPath = getProjectMemoryPath(workspaceDir);
  const legacyMemoryPath = path.join(workspaceDir, '.halfharness', 'MEMORY.md');
  mkdirSync(path.dirname(memoryPath), { recursive: true });
  let nextContent = content.trim();
  const prevSource = existsSync(memoryPath)
    ? memoryPath
    : existsSync(legacyMemoryPath)
      ? legacyMemoryPath
      : '';
  if (mode === 'append' && prevSource) {
    const prev = readFileSync(prevSource, 'utf8').trim();
    if (prev && nextContent) {
      nextContent = `${prev}\n\n${nextContent}`;
    } else if (prev) {
      nextContent = prev;
    }
  }
  writeFileSync(memoryPath, nextContent ? `${nextContent}\n` : '', 'utf8');
  return loadProjectContext(workspaceDir).snapshot;
}
