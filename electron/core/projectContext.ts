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

export function getProjectMemoryPath(workspaceDir: string): string {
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
  let memoryContent = '';
  if (existsSync(memoryPath)) {
    try {
      memoryContent = readFileSync(memoryPath, 'utf8').trim();
      if (memoryContent) {
        rules.push({
          name: 'MEMORY.md',
          relPath: MEMORY_REL_PATH,
          kind: 'memory',
          size: memoryContent.length
        });
        promptSections.push(
          `## Persistent Project Memory (.halfharness/MEMORY.md)\n${memoryContent.slice(0, 8_000)}`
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
      memoryPath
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
  const memoryPath = getProjectMemoryPath(workspaceDir);
  mkdirSync(path.dirname(memoryPath), { recursive: true });
  let nextContent = content.trim();
  if (mode === 'append' && existsSync(memoryPath)) {
    const prev = readFileSync(memoryPath, 'utf8').trim();
    if (prev && nextContent) {
      nextContent = `${prev}\n\n${nextContent}`;
    } else if (prev) {
      nextContent = prev;
    }
  }
  writeFileSync(memoryPath, nextContent ? `${nextContent}\n` : '', 'utf8');
  return loadProjectContext(workspaceDir).snapshot;
}
