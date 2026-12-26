import type { ToolDefinition } from './types';

export interface ToolExecutionContext {
  workspaceDir: string;
  defaultScratchDir?: string;
  paneHandle: string;
  turnMessageId?: string;
  signal?: AbortSignal;
}

export interface ToolExecutionOutput {
  output: string;
  diff?: string;
  filePath?: string;
}

export interface RegisteredDynamicTool {
  definition: ToolDefinition;
  pluginId?: string;
  preview?: (args: Record<string, unknown>, ctx: { workspaceDir: string }) => {
    summary: string;
    diff?: string;
    filePath?: string;
  };
  execute: (args: Record<string, unknown>, ctx: ToolExecutionContext) => Promise<ToolExecutionOutput>;
}

export interface PluginLifecycleHook {
  id: string;
  pluginId: string;
  event: 'beforeTool' | 'afterTool' | 'afterTurn';
  handler: (payload: Record<string, unknown>) => Promise<{ block?: boolean; reason?: string; note?: string } | void>;
}

/**
 * Extensible Tool & Lifecycle Hook Registry.
 * Unifies dynamic plugin tools & programmatic lifecycle middleware so plugins in 0.3.0+
 * can register custom tools and intercept agent steps without touching core code.
 */
export class ToolRegistry {
  private dynamicTools = new Map<string, RegisteredDynamicTool>();
  private hooks: PluginLifecycleHook[] = [];

  registerTool(entry: RegisteredDynamicTool): void {
    this.dynamicTools.set(entry.definition.name, entry);
  }

  unregisterTool(name: string): void {
    this.dynamicTools.delete(name);
  }

  unregisterByPlugin(pluginId: string): void {
    for (const [name, entry] of this.dynamicTools) {
      if (entry.pluginId === pluginId) {
        this.dynamicTools.delete(name);
      }
    }
    this.hooks = this.hooks.filter((h) => h.pluginId !== pluginId);
  }

  has(name: string): boolean {
    return this.dynamicTools.has(name);
  }

  get(name: string): RegisteredDynamicTool | undefined {
    return this.dynamicTools.get(name);
  }

  getDefinitions(): ToolDefinition[] {
    return Array.from(this.dynamicTools.values()).map((t) => t.definition);
  }

  preview(
    name: string,
    args: Record<string, unknown>,
    workspaceDir: string
  ): { summary: string; diff?: string; filePath?: string } | null {
    const entry = this.dynamicTools.get(name);
    if (!entry) return null;
    if (entry.preview) {
      try {
        return entry.preview(args, { workspaceDir });
      } catch {
        // fall back to generic summary
      }
    }
    return { summary: `${name}(${Object.keys(args).join(', ')})` };
  }

  async execute(
    name: string,
    args: Record<string, unknown>,
    ctx: ToolExecutionContext
  ): Promise<ToolExecutionOutput> {
    const entry = this.dynamicTools.get(name);
    if (!entry) throw new Error(`Dynamic tool not registered: ${name}`);
    return entry.execute(args, ctx);
  }

  registerHook(hook: PluginLifecycleHook): void {
    this.hooks = this.hooks.filter((h) => h.id !== hook.id);
    this.hooks.push(hook);
  }

  async runHooks(
    event: PluginLifecycleHook['event'],
    payload: Record<string, unknown>
  ): Promise<{ blocked: boolean; reason?: string; notes: string[] }> {
    const notes: string[] = [];
    for (const h of this.hooks) {
      if (h.event !== event) continue;
      try {
        // Bound async waits. In-process synchronous code still requires a trusted plugin.
        let timer: ReturnType<typeof setTimeout> | undefined;
        const deadline = new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('Hook timed out')), 5000);
        });
        const res = await Promise.race([
          Promise.resolve().then(() => h.handler(structuredClone(payload))), deadline
        ]).finally(() => clearTimeout(timer));
        if (res?.note) notes.push(res.note);
        if (event === 'beforeTool' && res?.block) {
          return { blocked: true, reason: res.reason ?? `Blocked by plugin hook ${h.id}`, notes };
        }
      } catch (err) {
        const reason = `[Hook ${h.id} error: ${err instanceof Error ? err.message : String(err)}]`;
        notes.push(reason);
        if (event === 'beforeTool') return { blocked: true, reason, notes };
      }
    }
    return { blocked: false, notes };
  }
}

export const toolRegistry = new ToolRegistry();
