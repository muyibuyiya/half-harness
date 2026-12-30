import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync } from 'node:fs';
import os from 'node:os';
import { resolveWindowsPowerShell } from './platform';

export interface TerminalEvents {
  onData: (data: string, stream: 'stdout' | 'stderr' | 'system') => void;
  onStatus: (running: boolean, cwd: string, mode: 'pty' | 'pipe') => void;
}

interface PtyProcessLike {
  write: (data: string) => void;
  resize: (cols: number, rows: number) => void;
  kill: (signal?: string) => void;
  onData: (listener: (data: string) => void) => { dispose: () => void };
  onExit: (listener: (e: { exitCode: number; signal?: number }) => void) => { dispose: () => void };
}

interface NodePtyModule {
  spawn: (
    file: string,
    args: string[],
    options: {
      name?: string;
      cols?: number;
      rows?: number;
      cwd?: string;
      env?: Record<string, string>;
      useConpty?: boolean;
    }
  ) => PtyProcessLike;
}

function tryLoadNodePty(): NodePtyModule | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('@lydell/node-pty') as NodePtyModule;
    if (mod && typeof mod.spawn === 'function') return mod;
    return null;
  } catch {
    return null;
  }
}

/**
 * Real interactive PTY terminal powered by `@lydell/node-pty` (Windows ConPTY / POSIX PTY),
 * with automatic graceful fallback to pipe PowerShell/bash if native PTY is unavailable.
 */
export class TerminalManager {
  private ptyProc: PtyProcessLike | null = null;
  private pipeProc: ChildProcessWithoutNullStreams | null = null;
  private mode: 'pty' | 'pipe' = 'pipe';
  private cwd: string = os.homedir();
  private cols = 100;
  private rows = 28;

  constructor(private events: TerminalEvents) {}

  getStatus(): { running: boolean; cwd: string; mode: 'pty' | 'pipe' } {
    const running = Boolean(this.ptyProc || (this.pipeProc && !this.pipeProc.killed));
    return { running, cwd: this.cwd, mode: this.mode };
  }

  ensureStarted(targetCwd?: string): void {
    const resolved = targetCwd && existsSync(targetCwd) ? targetCwd : this.cwd;
    if (this.ptyProc || (this.pipeProc && !this.pipeProc.killed)) {
      if (resolved !== this.cwd) {
        this.cwd = resolved;
        if (this.ptyProc) {
          const cdCmd =
            process.platform === 'win32'
              ? `Set-Location -LiteralPath '${resolved.replace(/'/g, "''")}'\r`
              : `cd '${resolved.replace(/'/g, "'\\''")}'\r`;
          this.ptyProc.write(cdCmd);
        } else {
          this.write(`Set-Location -LiteralPath '${resolved.replace(/'/g, "''")}'`);
        }
        this.events.onStatus(true, this.cwd, this.mode);
      }
      return;
    }
    this.start(resolved);
  }

  start(targetCwd?: string): void {
    this.dispose();
    this.cwd = targetCwd && existsSync(targetCwd) ? targetCwd : os.homedir();

    const env: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) {
      if (k !== 'ELECTRON_RUN_AS_NODE' && typeof v === 'string') {
        env[k] = v;
      }
    }
    env.TERM = 'xterm-256color';
    env.COLORTERM = 'truecolor';

    const ptyMod = tryLoadNodePty();
    if (ptyMod) {
      try {
        const shellExe =
          process.platform === 'win32'
            ? resolveWindowsPowerShell()
            : process.env.SHELL || '/bin/bash';
        const shellArgs =
          process.platform === 'win32'
            ? ['-NoLogo', '-ExecutionPolicy', 'Bypass']
            : [];

        const p = ptyMod.spawn(shellExe, shellArgs, {
          name: 'xterm-256color',
          cols: this.cols,
          rows: this.rows,
          cwd: this.cwd,
          env,
          useConpty: process.platform === 'win32' ? true : undefined
        });

        this.ptyProc = p;
        this.mode = 'pty';
        this.events.onStatus(true, this.cwd, 'pty');

        p.onData((data) => {
          this.events.onData(data, 'stdout');
        });

        p.onExit(({ exitCode }) => {
          if (this.ptyProc === p) {
            this.ptyProc = null;
            this.events.onData(`\r\n\x1b[90m[Terminal exited with code ${exitCode ?? 0}]\x1b[0m\r\n`, 'system');
            this.events.onStatus(false, this.cwd, 'pty');
          }
        });
        return;
      } catch (err) {
        this.events.onData(
          `\x1b[33m[PTY unavailable (${err instanceof Error ? err.message : String(err)}), falling back to pipe shell]\x1b[0m\r\n`,
          'system'
        );
      }
    }

    // Fallback: pipe PowerShell / sh
    this.mode = 'pipe';
    const shellExe =
      process.platform === 'win32' ? resolveWindowsPowerShell() : process.env.SHELL || '/bin/bash';
    const args =
      process.platform === 'win32'
        ? ['-NoLogo', '-NoExit', '-ExecutionPolicy', 'Bypass', '-Command', '-']
        : [];

    const child = spawn(shellExe, args, {
      cwd: this.cwd,
      env,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe']
    });

    this.pipeProc = child;
    this.events.onStatus(true, this.cwd, 'pipe');
    this.events.onData(`\x1b[36m[Terminal Ready]\x1b[0m ${this.cwd}\r\n`, 'system');

    if (process.platform === 'win32') {
      child.stdin.write(
        '[Console]::InputEncoding = [System.Text.Encoding]::UTF8; [Console]::OutputEncoding = [System.Text.Encoding]::UTF8; $OutputEncoding = [System.Text.Encoding]::UTF8\r\n'
      );
    }

    child.stdout.on('data', (chunk: Buffer) => {
      this.events.onData(chunk.toString('utf8').replace(/\r?\n/g, '\r\n'), 'stdout');
    });

    child.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8').replace(/\r?\n/g, '\r\n');
      this.events.onData(`\x1b[31m${text}\x1b[0m`, 'stderr');
    });

    child.on('exit', (code) => {
      if (this.pipeProc === child) {
        this.pipeProc = null;
        this.events.onData(`\r\n\x1b[90m[Terminal exited with code ${code ?? 0}]\x1b[0m\r\n`, 'system');
        this.events.onStatus(false, this.cwd, 'pipe');
      }
    });

    child.on('error', (err) => {
      this.events.onData(`\r\n\x1b[31m[Terminal error: ${err.message}]\x1b[0m\r\n`, 'stderr');
    });
  }

  /**
   * Sends raw terminal keystrokes (arrows, Tab, Ctrl+C, interactive prompts) directly to PTY.
   */
  writeRaw(data: string): void {
    if (!this.ptyProc && (!this.pipeProc || this.pipeProc.killed)) {
      this.start(this.cwd);
    }
    if (this.ptyProc) {
      this.ptyProc.write(data);
      return;
    }
    // Pipe fallback: basic line editing
    if (this.pipeProc) {
      if (data === '\x03') {
        this.interrupt();
        return;
      }
      this.events.onData(data === '\r' ? '\r\n' : data, 'stdout');
      this.pipeProc.stdin.write(data === '\r' ? '\r\n' : data);
    }
  }

  write(command: string): void {
    if (!this.ptyProc && (!this.pipeProc || this.pipeProc.killed)) {
      this.start(this.cwd);
    }
    const clean = command.replace(/\r?\n$/, '');
    if (this.ptyProc) {
      this.ptyProc.write(`${clean}\r`);
      return;
    }
    if (this.pipeProc) {
      this.events.onData(`\x1b[36mPS>\x1b[0m ${clean}\r\n`, 'system');
      this.pipeProc.stdin.write(`${clean}\r\n`);
    }
  }

  resize(cols: number, rows: number): void {
    const safeCols = Math.max(20, Math.min(400, Math.floor(cols || 100)));
    const safeRows = Math.max(6, Math.min(160, Math.floor(rows || 28)));
    this.cols = safeCols;
    this.rows = safeRows;
    if (this.ptyProc) {
      try {
        this.ptyProc.resize(safeCols, safeRows);
      } catch {
        // ignore resize race on exited pty
      }
    }
  }

  interrupt(): void {
    if (this.ptyProc) {
      this.ptyProc.write('\x03');
      return;
    }
    if (!this.pipeProc) return;
    this.events.onData('\r\n\x1b[33m^C [Interrupted — restarting shell session]\x1b[0m\r\n', 'system');
    const prevCwd = this.cwd;
    this.start(prevCwd);
  }

  dispose(): void {
    if (this.ptyProc) {
      const old = this.ptyProc;
      this.ptyProc = null;
      try {
        old.kill();
      } catch {
        // ignore
      }
      this.events.onStatus(false, this.cwd, this.mode);
    }
    if (this.pipeProc) {
      const old = this.pipeProc;
      this.pipeProc = null;
      try {
        old.kill();
      } catch {
        // ignore
      }
      this.events.onStatus(false, this.cwd, this.mode);
    }
  }
}
