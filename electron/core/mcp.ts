import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { APP_VERSION } from '../../shared/version';
import type { McpServerConfig, McpStatusItem, ToolDefinition } from './types';

interface PendingStdioReq {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

interface McpSessionState {
  config: McpServerConfig;
  sessionId?: string;
  stdioProc?: ChildProcessWithoutNullStreams;
  stdioBuffer?: string;
  pendingStdio?: Map<number, PendingStdioReq>;
  connected: boolean;
  tools: ToolDefinition[];
  error?: string;
}

/**
 * Dual-transport MCP Client supporting:
 * 1) Streamable HTTP (spec 2025-03-26 — GDBox, remote HTTP MCP servers)
 * 2) Local-Process Stdio JSON-RPC 2.0 (`npx`, `uvx`, node/python MCP servers)
 */
export class McpManager {
  private sessions = new Map<string, McpSessionState>();
  private reqCounter = 1;

  async syncConfigs(configs: McpServerConfig[]): Promise<McpStatusItem[]> {
    const nextIds = new Set(configs.map((c) => c.id));
    for (const [id] of this.sessions) {
      if (!nextIds.has(id)) {
        await this.disconnect(id);
      }
    }

    await Promise.all(
      configs.map(async (cfg) => {
        if (!cfg.enabled) {
          await this.disconnect(cfg.id);
          this.sessions.set(cfg.id, {
            config: cfg,
            connected: false,
            tools: []
          });
          return;
        }
        await this.connect(cfg);
      })
    );

    return this.getStatus();
  }

  async disposeAll(): Promise<void> {
    const ids = Array.from(this.sessions.keys());
    await Promise.all(ids.map((id) => this.disconnect(id)));
  }

  async connect(cfg: McpServerConfig): Promise<void> {
    await this.disconnect(cfg.id);

    const transport = cfg.transport ?? (cfg.command && !cfg.url ? 'stdio' : 'http');
    const state: McpSessionState = {
      config: { ...cfg, transport },
      connected: false,
      tools: []
    };
    this.sessions.set(cfg.id, state);

    try {
      if (transport === 'stdio') {
        this.spawnStdioProcess(state);
      }

      const initRes = await this.rpc(state, 'initialize', {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'half-harness', version: APP_VERSION }
      });
      if (!initRes) {
        throw new Error('Empty initialize response');
      }

      await this.notify(state, 'notifications/initialized', {}).catch(() => undefined);

      const listRes = (await this.rpc(state, 'tools/list', {})) as {
        tools?: Array<{ name: string; description?: string; inputSchema?: Record<string, unknown> }>;
      };

      const prefix = sanitizeName(cfg.name);
      state.tools = (listRes?.tools ?? []).map((t) => ({
        name: `mcp__${prefix}__${t.name}`,
        description: `[MCP:${cfg.name}] ${t.description ?? t.name}`,
        inputSchema: t.inputSchema ?? { type: 'object', properties: {} },
        risk: 'mcp',
        source: 'mcp',
        mcpServerId: cfg.id
      }));
      state.connected = true;
      state.error = undefined;
    } catch (err) {
      state.connected = false;
      state.tools = [];
      state.error = err instanceof Error ? err.message : String(err);
      if (state.stdioProc) {
        try {
          state.stdioProc.kill();
        } catch {
          // ignore
        }
        state.stdioProc = undefined;
      }
    }
  }

  private spawnStdioProcess(state: McpSessionState): void {
    const cmd = (state.config.command ?? '').trim();
    if (!cmd) throw new Error('Stdio MCP 缺少启动命令 (command)。');
    const args = state.config.args ?? [];
    const env: NodeJS.ProcessEnv = { ...process.env, ...(state.config.env ?? {}) };
    delete env.ELECTRON_RUN_AS_NODE;

    const proc = spawn(cmd, args, {
      env,
      shell: process.platform === 'win32',
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe']
    });

    state.stdioProc = proc;
    state.stdioBuffer = '';
    state.pendingStdio = new Map();

    proc.stdout.on('data', (chunk: Buffer) => {
      state.stdioBuffer = (state.stdioBuffer ?? '') + chunk.toString('utf8');
      const lines = state.stdioBuffer.split(/\r?\n/);
      state.stdioBuffer = lines.pop() ?? '';

      for (const raw of lines) {
        const line = raw.trim();
        if (!line) continue;
        let msg: { id?: number; result?: unknown; error?: { message?: string; code?: number } };
        try {
          msg = JSON.parse(line);
        } catch {
          continue;
        }
        if (typeof msg.id === 'number') {
          const pending = state.pendingStdio?.get(msg.id);
          if (pending) {
            clearTimeout(pending.timer);
            state.pendingStdio?.delete(msg.id);
            if (msg.error) {
              pending.reject(new Error(msg.error.message ?? `MCP error ${msg.error.code ?? ''}`));
            } else {
              pending.resolve(msg.result);
            }
          }
        }
      }
    });

    proc.stderr.on('data', (chunk: Buffer) => {
      const txt = chunk.toString('utf8').trim();
      if (txt && !state.connected) {
        state.error = txt.slice(0, 260);
      }
    });

    proc.on('exit', (code) => {
      state.connected = false;
      for (const [, p] of state.pendingStdio ?? []) {
        clearTimeout(p.timer);
        p.reject(new Error(`Stdio MCP process exited (code ${code ?? 0})`));
      }
      state.pendingStdio?.clear();
    });

    proc.on('error', (err) => {
      state.connected = false;
      state.error = err.message;
      for (const [, p] of state.pendingStdio ?? []) {
        clearTimeout(p.timer);
        p.reject(err);
      }
      state.pendingStdio?.clear();
    });
  }

  async disconnect(id: string): Promise<void> {
    const state = this.sessions.get(id);
    if (!state) return;
    if (state.stdioProc) {
      for (const [, p] of state.pendingStdio ?? []) {
        clearTimeout(p.timer);
        p.reject(new Error('Disconnected'));
      }
      state.pendingStdio?.clear();
      try {
        state.stdioProc.kill();
      } catch {
        // ignore
      }
      state.stdioProc = undefined;
    } else if (state.sessionId && state.config.url) {
      try {
        await fetch(state.config.url, {
          method: 'DELETE',
          headers: {
            ...(state.config.headers ?? {}),
            'mcp-session-id': state.sessionId
          }
        });
      } catch {
        // ignore cleanup error
      }
    }
    this.sessions.delete(id);
  }

  getTools(): ToolDefinition[] {
    const out: ToolDefinition[] = [];
    for (const s of this.sessions.values()) {
      if (s.connected) out.push(...s.tools);
    }
    return out;
  }

  getStatus(): McpStatusItem[] {
    return Array.from(this.sessions.values()).map((s) => ({
      id: s.config.id,
      name: s.config.name,
      transport: s.config.transport ?? 'http',
      url: s.config.url,
      command: s.config.command
        ? [s.config.command, ...(s.config.args ?? [])].join(' ')
        : undefined,
      enabled: s.config.enabled,
      connected: s.connected,
      toolCount: s.tools.length,
      tools: s.tools.map((t) => t.name),
      error: s.error
    }));
  }

  async callTool(fullToolName: string, args: Record<string, unknown>): Promise<string> {
    const found = this.findTool(fullToolName);
    if (!found) {
      throw new Error(`Unknown MCP tool: ${fullToolName}`);
    }
    const { state, rawName } = found;
    const res = (await this.rpc(state, 'tools/call', {
      name: rawName,
      arguments: args
    })) as {
      content?: Array<{ type: string; text?: string; [k: string]: unknown }>;
      isError?: boolean;
    };

    const text = (res?.content ?? [])
      .map((item) => (item.type === 'text' ? item.text ?? '' : JSON.stringify(item)))
      .join('\n')
      .trim();

    if (res?.isError) {
      throw new Error(text || 'MCP tool returned an error');
    }
    return text || JSON.stringify(res);
  }

  private findTool(fullToolName: string): { state: McpSessionState; rawName: string } | null {
    for (const state of this.sessions.values()) {
      if (!state.connected) continue;
      const prefix = `mcp__${sanitizeName(state.config.name)}__`;
      if (fullToolName.startsWith(prefix)) {
        return { state, rawName: fullToolName.slice(prefix.length) };
      }
    }
    return null;
  }

  private async notify(state: McpSessionState, method: string, params: unknown): Promise<void> {
    if (state.config.transport === 'stdio') {
      if (!state.stdioProc || state.stdioProc.killed) return;
      state.stdioProc.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`);
      return;
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      ...(state.config.headers ?? {})
    };
    if (state.sessionId) headers['mcp-session-id'] = state.sessionId;
    await fetch(state.config.url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ jsonrpc: '2.0', method, params }),
      signal: AbortSignal.timeout(10_000)
    });
  }

  private async rpc(state: McpSessionState, method: string, params: unknown): Promise<unknown> {
    const id = this.reqCounter++;

    if (state.config.transport === 'stdio') {
      if (!state.stdioProc || state.stdioProc.killed) {
        throw new Error('Stdio MCP process is not running.');
      }
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          state.pendingStdio?.delete(id);
          reject(new Error(`Stdio MCP request "${method}" timed out (25s)`));
        }, 25_000);
        state.pendingStdio?.set(id, { resolve, reject, timer });
        state.stdioProc!.stdin.write(
          `${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`
        );
      });
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      ...(state.config.headers ?? {})
    };
    if (state.sessionId) headers['mcp-session-id'] = state.sessionId;

    const res = await fetch(state.config.url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
      signal: AbortSignal.timeout(30_000)
    });

    const sid = res.headers.get('mcp-session-id');
    if (sid) state.sessionId = sid;

    const rawText = await res.text();
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}: ${rawText.slice(0, 300)}`);
    }

    const contentType = res.headers.get('content-type') ?? '';
    let payload: { result?: unknown; error?: { message?: string; code?: number } } | null = null;

    if (contentType.includes('text/event-stream') || rawText.trimStart().startsWith('event:')) {
      const dataLines = rawText
        .split(/\r?\n/)
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trim())
        .filter(Boolean);
      for (let i = dataLines.length - 1; i >= 0; i--) {
        try {
          const parsed = JSON.parse(dataLines[i]);
          if (parsed && (parsed.result !== undefined || parsed.error !== undefined)) {
            payload = parsed;
            break;
          }
        } catch {
          // continue
        }
      }
    } else if (rawText.trim()) {
      payload = JSON.parse(rawText);
    }

    if (!payload) {
      throw new Error(`Unparseable MCP response: ${rawText.slice(0, 200)}`);
    }
    if (payload.error) {
      throw new Error(payload.error.message ?? `MCP error ${payload.error.code ?? ''}`);
    }
    return payload.result;
  }
}

function sanitizeName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'server';
}
