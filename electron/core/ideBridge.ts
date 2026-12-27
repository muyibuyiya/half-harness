import crypto from 'node:crypto';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

export interface IdeDiagnosticItem {
  file: string;
  line: number;
  severity: 'error' | 'warning' | 'info';
  message: string;
}

export interface IdeContextSnapshot {
  ideName: string;
  workspacePath?: string;
  activeFile?: string;
  line?: number;
  endLine?: number;
  selection?: string;
  diagnostics?: IdeDiagnosticItem[];
  updatedAt: number;
}

export type IdeBridgeCommand =
  | { type: 'open_file'; filePath: string; line?: number }
  | { type: 'open_diff'; leftPath: string; rightPath: string; title?: string };

export interface IdeBridgeDiscovery {
  port: number;
  token: string;
  pid: number;
  startedAt: number;
}

const MAX_BODY_BYTES = 256 * 1024;

export class IdeBridgeServer {
  private server: http.Server | null = null;
  private port = 0;
  private token = crypto.randomBytes(24).toString('hex');
  private latestContext: IdeContextSnapshot | null = null;
  private commandQueue: IdeBridgeCommand[] = [];
  private discoveryPath: string;

  constructor(
    private callbacks: {
      onContextUpdated?: (ctx: IdeContextSnapshot) => void;
      onSendToChat?: (payload: { text: string; focusWindow?: boolean }) => void;
    },
    discoveryDir?: string
  ) {
    const baseDir = discoveryDir ?? path.join(os.homedir(), '.halfharness');
    this.discoveryPath = path.join(baseDir, 'ide-bridge.json');
  }

  getDiscoveryInfo(): IdeBridgeDiscovery | null {
    if (!this.server || !this.port) return null;
    return {
      port: this.port,
      token: this.token,
      pid: process.pid,
      startedAt: Date.now()
    };
  }

  getLatestContext(): IdeContextSnapshot | null {
    return this.latestContext;
  }

  enqueueCommand(cmd: IdeBridgeCommand): void {
    this.commandQueue.push(cmd);
    if (this.commandQueue.length > 50) {
      this.commandQueue.splice(0, this.commandQueue.length - 50);
    }
  }

  async start(): Promise<IdeBridgeDiscovery> {
    if (this.server && this.port) {
      return {
        port: this.port,
        token: this.token,
        pid: process.pid,
        startedAt: Date.now()
      };
    }

    const server = http.createServer((req, res) => {
      void this.handleRequest(req, res);
    });

    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => {
        server.removeListener('error', reject);
        resolve();
      });
    });

    const addr = server.address();
    if (!addr || typeof addr === 'string') {
      server.close();
      throw new Error('Failed to bind IDE Bridge loopback port');
    }

    this.server = server;
    this.port = addr.port;
    const discovery: IdeBridgeDiscovery = {
      port: this.port,
      token: this.token,
      pid: process.pid,
      startedAt: Date.now()
    };

    try {
      mkdirSync(path.dirname(this.discoveryPath), { recursive: true });
      writeFileSync(this.discoveryPath, JSON.stringify(discovery, null, 2), {
        encoding: 'utf8',
        mode: 0o600
      });
    } catch {
      // non-fatal if discovery file cannot be written
    }

    return discovery;
  }

  async stop(): Promise<void> {
    const srv = this.server;
    this.server = null;
    this.port = 0;
    if (srv) {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
    try {
      if (existsSync(this.discoveryPath)) {
        rmSync(this.discoveryPath, { force: true });
      }
    } catch {
      // ignore cleanup error
    }
  }

  private isAuthorized(req: http.IncomingMessage): boolean {
    const auth = req.headers.authorization || '';
    const expected = `Bearer ${this.token}`;
    if (auth.length !== expected.length) return false;
    return crypto.timingSafeEqual(Buffer.from(auth), Buffer.from(expected));
  }

  private readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
    return new Promise((resolve, reject) => {
      let total = 0;
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => {
        total += chunk.length;
        if (total > MAX_BODY_BYTES) {
          reject(new Error('Payload too large'));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => {
        try {
          const text = Buffer.concat(chunks).toString('utf8').trim();
          resolve(text ? (JSON.parse(text) as Record<string, unknown>) : {});
        } catch (err) {
          reject(err);
        }
      });
      req.on('error', reject);
    });
  }

  private sendJson(res: http.ServerResponse, status: number, body: unknown): void {
    const payload = JSON.stringify(body);
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(payload)
    });
    res.end(payload);
  }

  private async handleRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    if (!this.isAuthorized(req)) {
      this.sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      return;
    }

    const url = req.url || '/';
    if (req.method === 'GET' && url === '/health') {
      this.sendJson(res, 200, { ok: true, app: 'half-harness' });
      return;
    }

    if (req.method === 'GET' && url === '/commands') {
      const commands = this.commandQueue.splice(0, this.commandQueue.length);
      this.sendJson(res, 200, { ok: true, commands });
      return;
    }

    if (req.method === 'POST' && url === '/context') {
      try {
        const body = await this.readJsonBody(req);
        const ctx: IdeContextSnapshot = {
          ideName: typeof body.ideName === 'string' ? body.ideName.slice(0, 80) : 'VS Code',
          workspacePath: typeof body.workspacePath === 'string' ? body.workspacePath : undefined,
          activeFile: typeof body.activeFile === 'string' ? body.activeFile : undefined,
          line: typeof body.line === 'number' ? body.line : undefined,
          endLine: typeof body.endLine === 'number' ? body.endLine : undefined,
          selection:
            typeof body.selection === 'string' ? body.selection.slice(0, 12_000) : undefined,
          diagnostics: Array.isArray(body.diagnostics)
            ? (body.diagnostics.slice(0, 40) as IdeDiagnosticItem[])
            : undefined,
          updatedAt: Date.now()
        };
        this.latestContext = ctx;
        this.callbacks.onContextUpdated?.(ctx);
        this.sendJson(res, 200, { ok: true });
      } catch (err) {
        this.sendJson(res, 400, { ok: false, error: String(err) });
      }
      return;
    }

    if (req.method === 'POST' && url === '/send-to-chat') {
      try {
        const body = await this.readJsonBody(req);
        const text = typeof body.text === 'string' ? body.text.trim() : '';
        if (!text) {
          this.sendJson(res, 400, { ok: false, error: 'Missing text' });
          return;
        }
        this.callbacks.onSendToChat?.({
          text: text.slice(0, 20_000),
          focusWindow: body.focusWindow !== false
        });
        this.sendJson(res, 200, { ok: true });
      } catch (err) {
        this.sendJson(res, 400, { ok: false, error: String(err) });
      }
      return;
    }

    this.sendJson(res, 404, { ok: false, error: 'Not found' });
  }
}
