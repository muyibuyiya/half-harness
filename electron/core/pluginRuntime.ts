import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { toolRegistry } from './toolRegistry';
import type { PluginPanelDescriptor, ToolRisk } from './types';

export interface PluginToolSpec {
  name: string;
  description: string;
  risk?: ToolRisk;
  inputSchema?: Record<string, unknown>;
  entry: string;
}

export interface PluginHookSpec {
  event: 'beforeTool' | 'afterTool' | 'afterTurn';
  entry: string;
}

export interface PluginPanelSpec {
  id: string;
  title: string;
  icon?: string;
  entry: string;
}

export interface ProgrammablePluginSource {
  id: string;
  name: string;
  dirPath: string;
  enabled: boolean;
}

interface LoadedPluginModule {
  execute?: (args: Record<string, unknown>, ctx: Record<string, unknown>) => unknown;
  default?: (args: Record<string, unknown>, ctx: Record<string, unknown>) => unknown;
  handle?: (payload: Record<string, unknown>) => unknown;
}

function isInsideDir(target: string, root: string): boolean {
  const normTarget = path.resolve(target).toLowerCase();
  const normRoot = path.resolve(root).toLowerCase();
  return normTarget === normRoot || normTarget.startsWith(normRoot + path.sep);
}

function loadFreshCjsModule(entryPath: string): LoadedPluginModule | ((...a: unknown[]) => unknown) | null {
  try {
    const req = createRequire(entryPath);
    const resolved = req.resolve(entryPath);
    if (req.cache && req.cache[resolved]) {
      delete req.cache[resolved];
    }
    return req(resolved) as LoadedPluginModule | ((...a: unknown[]) => unknown);
  } catch (err) {
    console.warn(`[PluginRuntime] Failed to load ${entryPath}:`, err);
    return null;
  }
}

export function readPluginManifestProgrammableParts(dirPath: string): {
  tools: PluginToolSpec[];
  hooks: PluginHookSpec[];
  panels: PluginPanelSpec[];
} {
  const resolved = path.resolve(dirPath);
  const candidates = [
    path.join(resolved, 'plugin.json'),
    path.join(resolved, '.halfharness', 'plugin.json')
  ];
  let manifest: Record<string, unknown> | null = null;
  for (const c of candidates) {
    if (existsSync(c)) {
      try {
        manifest = JSON.parse(readFileSync(c, 'utf8')) as Record<string, unknown>;
        break;
      } catch {
        // ignore invalid json
      }
    }
  }
  if (!manifest) return { tools: [], hooks: [], panels: [] };

  const tools: PluginToolSpec[] = Array.isArray(manifest.tools)
    ? manifest.tools
        .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
        .map((x) => ({
          name: String(x.name ?? '').trim(),
          description: String(x.description ?? '').trim() || 'Custom plugin tool',
          risk:
            x.risk === 'read' || x.risk === 'write' || x.risk === 'exec' ? x.risk : ('read' as ToolRisk),
          inputSchema:
            x.inputSchema && typeof x.inputSchema === 'object'
              ? (x.inputSchema as Record<string, unknown>)
              : { type: 'object', properties: {} },
          entry: String(x.entry ?? '').trim()
        }))
        .filter((t) => Boolean(t.name && t.entry))
    : [];

  const hooks: PluginHookSpec[] = Array.isArray(manifest.hooks)
    ? manifest.hooks
        .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
        .filter((x): x is Record<string, unknown> & Pick<PluginHookSpec, 'event'> =>
          x.event === 'beforeTool' || x.event === 'afterTool' || x.event === 'afterTurn'
        )
        .map((x): PluginHookSpec => ({
          event: x.event,
          entry: String(x.entry ?? '').trim()
        }))
        .filter((h) => Boolean(h.entry))
    : [];

  const panels: PluginPanelSpec[] = Array.isArray(manifest.panels)
    ? manifest.panels
        .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
        .map((x, idx) => ({
          id: String(x.id ?? `panel-${idx + 1}`).trim(),
          title: String(x.title ?? `面板 ${idx + 1}`).trim(),
          icon: typeof x.icon === 'string' ? x.icon : undefined,
          entry: String(x.entry ?? '').trim()
        }))
        .filter((p) => Boolean(p.entry))
    : [];

  return { tools, hooks, panels };
}

/**
 * Runtime loader for Programmable Half Harness Plugins:
 * - Hot-registers custom JS/CJS tools into `toolRegistry`
 * - Hot-registers `beforeTool` / `afterTool` / `afterTurn` hooks
 * - Collects sandboxed HTML UI panels for RightDrawer rendering
 */
export class PluginRuntime {
  private loadedPluginIds = new Set<string>();
  private activePanels: PluginPanelDescriptor[] = [];

  sync(plugins: ProgrammablePluginSource[]): PluginPanelDescriptor[] {
    // Unregister previously loaded plugin tools & hooks
    for (const oldId of this.loadedPluginIds) {
      toolRegistry.unregisterByPlugin(oldId);
    }
    this.loadedPluginIds.clear();
    const nextPanels: PluginPanelDescriptor[] = [];

    for (const p of plugins) {
      if (!p.enabled || !existsSync(p.dirPath)) continue;
      const parts = readPluginManifestProgrammableParts(p.dirPath);
      if (parts.tools.length === 0 && parts.hooks.length === 0 && parts.panels.length === 0) {
        continue;
      }

      this.loadedPluginIds.add(p.id);

      // 1. Register dynamic tools
      for (const spec of parts.tools) {
        const entryFull = path.resolve(p.dirPath, spec.entry);
        if (!isInsideDir(entryFull, p.dirPath) || !existsSync(entryFull)) continue;

        toolRegistry.registerTool({
          pluginId: p.id,
          definition: {
            name: spec.name,
            description: `[Plugin: ${p.name}] ${spec.description}`,
            risk: spec.risk ?? 'read',
            source: 'plugin',
            pluginId: p.id,
            inputSchema: spec.inputSchema ?? { type: 'object', properties: {} }
          },
          execute: async (args, ctx) => {
            const mod = loadFreshCjsModule(entryFull);
            if (!mod) throw new Error(`Failed to load plugin tool module: ${spec.entry}`);
            const fn =
              typeof mod === 'function'
                ? mod
                : typeof mod.execute === 'function'
                  ? mod.execute
                  : typeof mod.default === 'function'
                    ? mod.default
                    : null;
            if (!fn) {
              throw new Error(`Plugin tool "${spec.name}" must export a function or { execute }.`);
            }
            const raw = await fn(args, ctx as unknown as Record<string, unknown>);
            if (typeof raw === 'string') return { output: raw };
            if (raw && typeof raw === 'object' && 'output' in raw) {
              return raw as { output: string; diff?: string; filePath?: string };
            }
            return { output: JSON.stringify(raw ?? '(ok)', null, 2) };
          }
        });
      }

      // 2. Register lifecycle hooks
      parts.hooks.forEach((hSpec, idx) => {
        const entryFull = path.resolve(p.dirPath, hSpec.entry);
        if (!isInsideDir(entryFull, p.dirPath) || !existsSync(entryFull)) return;
        toolRegistry.registerHook({
          id: `${p.id}:hook:${idx}`,
          pluginId: p.id,
          event: hSpec.event,
          handler: async (payload) => {
            const mod = loadFreshCjsModule(entryFull);
            if (!mod) throw new Error('Cannot load hook: ' + hSpec.entry);
            const fn =
              typeof mod === 'function'
                ? (mod as (p: Record<string, unknown>) => unknown)
                : typeof mod.handle === 'function'
                  ? mod.handle
                  : typeof mod.default === 'function'
                    ? (mod.default as (p: Record<string, unknown>) => unknown)
                    : null;
            if (!fn) throw new Error('Invalid hook export: ' + hSpec.entry);
            const res = await fn(payload);
            if (res && typeof res === 'object') {
              const result = res as Record<string, unknown>;
              return {
                block: result.block === true,
                reason: typeof result.reason === 'string' ? result.reason : undefined,
                note: typeof result.note === 'string' ? result.note : undefined
              };
            }
          }
        });
      });

      // 3. Collect sandboxed UI panels
      for (const panelSpec of parts.panels) {
        const htmlFull = path.resolve(p.dirPath, panelSpec.entry);
        if (!isInsideDir(htmlFull, p.dirPath) || !existsSync(htmlFull)) continue;
        try {
          const html = readFileSync(htmlFull, 'utf8');
          nextPanels.push({
            id: `${p.id}:${panelSpec.id}`,
            pluginId: p.id,
            pluginName: p.name,
            title: panelSpec.title,
            icon: panelSpec.icon,
            html,
            dirPath: p.dirPath
          });
        } catch {
          // skip unreadable html
        }
      }
    }

    this.activePanels = nextPanels;
    return nextPanels;
  }

  getActivePanels(): PluginPanelDescriptor[] {
    return this.activePanels;
  }
}

/**
 * Creator Mode helper: writes a complete programmable plugin directory (`plugin.json`,
 * optional backend tool `.cjs`, and optional sandboxed UI panel `.html`).
 */
export function writeProgrammablePluginFiles(opts: {
  pluginsRootDir: string;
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
}): { dirPath: string; manifestPath: string } {
  const safeSlug = opts.slug
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || `custom-plugin-${Date.now()}`;

  const dirPath = path.join(opts.pluginsRootDir, safeSlug);
  mkdirSync(dirPath, { recursive: true });

  const manifest: Record<string, unknown> = {
    name: opts.name.trim() || safeSlug,
    version: '1.0.0',
    description: opts.description.trim() || 'Created with Half Harness Creator Mode'
  };

  if (opts.tool) {
    const toolFile = `tools/${opts.tool.name.replace(/[^a-zA-Z0-9_-]/g, '_')}.cjs`;
    const toolFull = path.join(dirPath, toolFile);
    mkdirSync(path.dirname(toolFull), { recursive: true });
    writeFileSync(toolFull, opts.tool.code, 'utf8');
    manifest.tools = [
      {
        name: opts.tool.name,
        description: opts.tool.description,
        risk: opts.tool.risk ?? 'read',
        inputSchema: opts.tool.inputSchema ?? { type: 'object', properties: {} },
        entry: toolFile
      }
    ];
  }

  if (opts.panel) {
    const panelFile = 'ui/panel.html';
    const panelFull = path.join(dirPath, panelFile);
    mkdirSync(path.dirname(panelFull), { recursive: true });
    writeFileSync(panelFull, opts.panel.html, 'utf8');
    manifest.panels = [
      {
        id: opts.panel.id || 'main',
        title: opts.panel.title.trim() || opts.name.trim() || safeSlug,
        entry: panelFile
      }
    ];
  }

  const manifestPath = path.join(dirPath, 'plugin.json');
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
  return { dirPath, manifestPath };
}
