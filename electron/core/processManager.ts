import {scheduler} from './scheduler';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import os from 'node:os';

export interface ManagedBackgroundProcess {
  id: string;
  label: string;
  command: string;
  cwd: string;
  pid: number | null;
  status: 'running' | 'exited' | 'stopped';
  exitCode: number | null;
  startedAt: number;
  endedAt?: number;
  output: string;
  child: ChildProcess | null;
}

const MAX_BUFFER_CHARS = 24_000;

/**
 * Manages long-running background daemon processes started by the Agent
 * (e.g. dev servers, file watchers, local API servers, test runners).
 */
export class BackgroundProcessManager {
  private processes = new Map<string, ManagedBackgroundProcess>();
  private seq = 0;
  private onChanged?: () => void;

  setOnChanged(cb: () => void): void {
    this.onChanged = cb;
  }

  private notify(): void {
    try {
      this.onChanged?.();
    } catch {
      // ignore listener errors
    }
  }

  async start(opts: {
    signal?: AbortSignal;
    command: string;
    cwd: string;
    label?: string;
    waitMs?: number;
  }): Promise<{
    id: string;
    pid: number | null;
    status: ManagedBackgroundProcess['status'];
    exitCode: number | null;
    initialOutput: string;
  }> {
    const id = `proc-${++this.seq}`;
    const cwd = opts.cwd && existsSync(opts.cwd) ? opts.cwd : os.homedir();
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;

    const release = await scheduler.acquire({ type: 'shell', background: true }, opts.signal);
    let child: ChildProcess;
    try {
      opts.signal?.throwIfAborted();
      child =
        process.platform === 'win32'
          ? spawn(
              'powershell.exe',
              ['-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', opts.command],
              {
                cwd,
                env,
                windowsHide: true,
                stdio: ['ignore', 'pipe', 'pipe']
              }
            )
          : spawn('/bin/sh', ['-c', opts.command], {
              cwd,
              env,
              stdio: ['ignore', 'pipe', 'pipe']
            });
    } catch (error) {
      release();
      throw error;
    }
    child.once('close', release);
    child.once('error', release);
    const rec: ManagedBackgroundProcess = {
      id,
      label: opts.label?.trim() || opts.command.slice(0, 60),
      command: opts.command,
      cwd,
      pid: child.pid ?? null,
      status: 'running',
      exitCode: null,
      startedAt: Date.now(),
      output: '',
      child
    };
    this.processes.set(id, rec);
    this.notify();

    const append = (chunk: Buffer) => {
      rec.output += chunk.toString('utf8');
      if (rec.output.length > MAX_BUFFER_CHARS) {
        rec.output = rec.output.slice(-MAX_BUFFER_CHARS);
      }
    };

    child.stdout?.on('data', append);
    child.stderr?.on('data', append);
    child.on('error', (err) => {
      rec.output += `\n[spawn error] ${err.message}\n`;
      if (rec.status === 'running') {
        rec.status = 'exited';
        rec.exitCode = -1;
        rec.endedAt = Date.now();
        rec.child = null;
        this.notify();
      }
    });
    child.on('close', (code) => {
      if (rec.status === 'running') {
        rec.status = 'exited';
        rec.exitCode = code ?? 0;
        rec.endedAt = Date.now();
      }
      rec.child = null;
      this.notify();
    });

    // Wait briefly so startup banners, listening ports, or immediate crash errors are captured
    const waitMs = Math.min(5000, Math.max(200, opts.waitMs ?? 1200));
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, waitMs);
      child.once('close', () => {
        clearTimeout(timer);
        resolve();
      });
    });

    return {
      id: rec.id,
      pid: rec.pid,
      status: rec.status,
      exitCode: rec.exitCode,
      initialOutput: rec.output.slice(-4000)
    };
  }

  readOutput(
    id: string,
    tailChars = 6000
  ): {
    ok: boolean;
    id: string;
    label?: string;
    status?: ManagedBackgroundProcess['status'];
    exitCode?: number | null;
    uptimeSec?: number;
    output?: string;
    error?: string;
  } {
    const rec = this.processes.get(id);
    if (!rec) {
      return { ok: false, id, error: `Background process "${id}" not found.` };
    }
    const end = rec.endedAt ?? Date.now();
    const clamp = Math.min(MAX_BUFFER_CHARS, Math.max(200, tailChars));
    return {
      ok: true,
      id: rec.id,
      label: rec.label,
      status: rec.status,
      exitCode: rec.exitCode,
      uptimeSec: Math.max(0, Math.round((end - rec.startedAt) / 1000)),
      output: rec.output.slice(-clamp)
    };
  }

  stop(id: string): { ok: boolean; message: string } {
    const rec = this.processes.get(id);
    if (!rec) {
      return { ok: false, message: `Background process "${id}" not found.` };
    }
    if (rec.status !== 'running' || !rec.child) {
      return { ok: true, message: `Process ${id} (${rec.label}) is already ${rec.status}.` };
    }

    rec.status = 'stopped';
    rec.endedAt = Date.now();
    const pid = rec.pid;
    const child = rec.child;
    rec.child = null;
    this.notify();

    try {
      if (process.platform === 'win32' && pid) {
        spawn('taskkill', ['/pid', String(pid), '/t', '/f'], { windowsHide: true });
      } else {
        child.kill('SIGTERM');
      }
    } catch {
      // ignore kill errors
    }
    return { ok: true, message: `Stopped background process ${id} (${rec.label}).` };
  }

  list(): Array<{
    id: string;
    label: string;
    command: string;
    pid: number | null;
    status: ManagedBackgroundProcess['status'];
    exitCode: number | null;
    uptimeSec: number;
  }> {
    return Array.from(this.processes.values()).map((r) => ({
      id: r.id,
      label: r.label,
      command: r.command,
      pid: r.pid,
      status: r.status,
      exitCode: r.exitCode,
      uptimeSec: Math.max(0, Math.round(((r.endedAt ?? Date.now()) - r.startedAt) / 1000))
    }));
  }

  disposeAll(): void {
    for (const [id, rec] of this.processes) {
      if (rec.status === 'running') {
        this.stop(id);
      }
    }
  }
}
