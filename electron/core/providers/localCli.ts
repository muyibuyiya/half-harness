import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  ApiEndpointConfig,
  DetectedCliInfo,
  LlmMessage,
  LlmTurnResult,
  LocalCliKind,
  ReasoningEffort
} from '../types';

function findInPath(names: string[]): string | null {
  const pathEnv = process.env.PATH || process.env.Path || '';
  const dirs = pathEnv.split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    for (const name of names) {
      const candidate = path.join(dir, name);
      if (existsSync(candidate)) return candidate;
    }
  }
  return null;
}

function firstExisting(candidates: string[]): string | null {
  for (const c of candidates) {
    if (c && existsSync(c)) return c;
  }
  return null;
}

/**
 * Scans standard system locations and PATH for officially installed local coding CLIs
 * (DeepSeek Harness CLI, Codex CLI, Claude Code CLI).
 */
export function detectLocalClis(): DetectedCliInfo[] {
  const home = os.homedir();
  const isWin = process.platform === 'win32';
  const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
  const localAppData = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
  const posixBinDirs = ['/opt/homebrew/bin', '/usr/local/bin', path.join(home, '.local', 'bin'), path.join(home, '.npm-global', 'bin')];

  const dshPath =
    findInPath(isWin ? ['dsh.cmd', 'dsh.exe', 'dsh'] : ['dsh']) ??
    firstExisting(
      isWin
        ? [
            'C:\\Program Files\\DeepSeek Harness\\resources\\runtime\\cli\\bin\\dsh.cmd',
            path.join(localAppData, 'Programs', 'DeepSeek Harness', 'resources', 'runtime', 'cli', 'bin', 'dsh.cmd')
          ]
        : [
            ...posixBinDirs.map((d) => path.join(d, 'dsh')),
            '/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh'
          ]
    );

  const codexPath =
    findInPath(isWin ? ['codex.cmd', 'codex.exe', 'codex'] : ['codex']) ??
    firstExisting(
      isWin
        ? [
            path.join(appData, 'npm', 'codex.cmd'),
            path.join(home, '.local', 'bin', 'codex.exe'),
            path.join(localAppData, 'Programs', 'codex', 'codex.exe')
          ]
        : posixBinDirs.map((d) => path.join(d, 'codex'))
    );

  const claudePath =
    findInPath(isWin ? ['claude.cmd', 'claude.exe', 'claude'] : ['claude']) ??
    firstExisting(
      isWin
        ? [
            path.join(appData, 'npm', 'claude.cmd'),
            path.join(home, '.local', 'bin', 'claude.exe'),
            path.join(localAppData, 'Programs', 'claude', 'claude.exe')
          ]
        : posixBinDirs.map((d) => path.join(d, 'claude'))
    );

  const geminiPath =
    findInPath(isWin ? ['gemini.cmd', 'gemini.exe', 'gemini'] : ['gemini']) ??
    firstExisting(
      isWin
        ? [
            path.join(appData, 'npm', 'gemini.cmd'),
            path.join(home, '.local', 'bin', 'gemini.exe')
          ]
        : posixBinDirs.map((d) => path.join(d, 'gemini'))
    );

  const opencodePath =
    findInPath(isWin ? ['opencode.cmd', 'opencode.exe', 'opencode'] : ['opencode']) ??
    firstExisting(
      isWin
        ? [
            path.join(appData, 'npm', 'opencode.cmd'),
            path.join(home, '.local', 'bin', 'opencode.exe'),
            path.join(localAppData, 'Programs', 'opencode', 'opencode.exe')
          ]
        : posixBinDirs.map((d) => path.join(d, 'opencode'))
    );

  return [
    {
      kind: 'dsh',
      name: 'DeepSeek Harness CLI (dsh)',
      binaryPath: dshPath ?? '',
      found: Boolean(dshPath),
      defaultModel: 'dsh-headless',
      description: '通过本机 dsh headless 引擎执行任务，复用 DSH 已登录的模型与工具环境'
    },
    {
      kind: 'codex',
      name: 'Codex CLI',
      binaryPath: codexPath ?? '',
      found: Boolean(codexPath),
      defaultModel: 'codex-cli',
      description: '通过本机官方 Codex CLI (codex exec --json) 执行任务'
    },
    {
      kind: 'claude',
      name: 'Claude Code CLI',
      binaryPath: claudePath ?? '',
      found: Boolean(claudePath),
      defaultModel: 'claude-code-cli',
      description: '通过本机官方 Claude Code CLI (claude -p --output-format stream-json) 执行任务'
    },
    {
      kind: 'gemini',
      name: 'Gemini CLI',
      binaryPath: geminiPath ?? '',
      found: Boolean(geminiPath),
      defaultModel: 'gemini-cli',
      description: '通过本机 Google Gemini CLI (gemini -p --output-format stream-json) 执行任务'
    },
    {
      kind: 'opencode',
      name: 'OpenCode CLI',
      binaryPath: opencodePath ?? '',
      found: Boolean(opencodePath),
      defaultModel: 'opencode-cli',
      description: '通过本机 OpenCode CLI (opencode run --format json) 执行任务'
    },
    {
      kind: 'custom',
      name: '自定义本地 CLI',
      binaryPath: '',
      found: false,
      defaultModel: 'custom-cli',
      description: '填写任意本机可执行路径与参数模板（支持 {{prompt}} 与 {{model}}，否则通过 stdin 传入提示词）'
    }
  ];
}

function formatConversationPrompt(messages: LlmMessage[], resumingSession = false): string {
  const usable = messages.filter((m) => m.role === 'user' || m.role === 'assistant');
  if (usable.length === 0) return '';
  const last = usable[usable.length - 1];
  // When resuming a native CLI session (claude --resume / codex exec resume / dsh --session),
  // send only the newest user message so the CLI retains its native conversation history cleanly.
  if (resumingSession || (usable.length === 1 && usable[0].role === 'user')) {
    return last.content;
  }
  // Include brief prior context so fresh stateless headless CLI calls keep continuity
  const recent = usable.slice(-8);
  const prior = recent.slice(0, -1);
  if (prior.length === 0) return last.content;
  const ctxLines = prior.map(
    (m) => `[${m.role === 'user' ? 'User' : 'Assistant'}]\n${m.content.slice(0, 1500)}`
  );
  return `Earlier conversation context:\n${ctxLines.join('\n\n')}\n\nCurrent request:\n${last.content}`;
}

export function buildCustomCliArgs(
  template: string,
  prompt: string,
  model: string
): { args: string[]; usedPromptPlaceholder: boolean } {
  const raw = template.trim();
  if (!raw) return { args: [], usedPromptPlaceholder: false };
  const tokens = raw.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) ?? [];
  let usedPromptPlaceholder = false;
  const args: string[] = [];
  for (const tok of tokens) {
    const unquoted =
      (tok.startsWith('"') && tok.endsWith('"')) || (tok.startsWith("'") && tok.endsWith("'"))
        ? tok.slice(1, -1)
        : tok;
    if (unquoted.includes('{{prompt}}')) {
      usedPromptPlaceholder = true;
      args.push(unquoted.replace(/\{\{prompt\}\}/g, prompt));
    } else if (unquoted.includes('{{model}}')) {
      if (model) args.push(unquoted.replace(/\{\{model\}\}/g, model));
    } else {
      args.push(unquoted);
    }
  }
  return { args, usedPromptPlaceholder };
}

// Native CLIs build their own system instructions. Pass only explicitly
// selected reference notes alongside the request, including on session resume.
export function cliRequest(messages:LlmMessage[],resume:boolean,notes?:string) {
  const request=formatConversationPrompt(messages,resume);
  return notes && request.trim() ? notes+'\n\nCurrent request:\n'+request : request;
}

function extractTextFromJsonEvent(
  obj: Record<string, unknown>,
  kind: LocalCliKind
): {
  textDelta?: string;
  reasoningDelta?: string;
  finalText?: string;
  inputTokens?: number;
  outputTokens?: number;
  sessionId?: string;
  error?: string;
} {
  const type = String(obj.type ?? '');
  const detectedSessionId =
    (typeof obj.session_id === 'string' && obj.session_id.trim()) ||
    (typeof obj.sessionId === 'string' && obj.sessionId.trim()) ||
    (typeof obj.thread_id === 'string' && obj.thread_id.trim()) ||
    (typeof obj.threadId === 'string' && obj.threadId.trim()) ||
    undefined;

  // Common error shapes
  if (type === 'error' || type === 'turn.failed' || type === 'response.failed') {
    const errObj = obj.error as { message?: string } | string | undefined;
    const msg =
      typeof errObj === 'string'
        ? errObj
        : errObj?.message || (typeof obj.message === 'string' ? obj.message : undefined);
    if (msg) return { error: msg, sessionId: detectedSessionId };
  }

  // Claude Code stream-json
  if (kind === 'claude') {
    if (type === 'system' && detectedSessionId) {
      return { sessionId: detectedSessionId };
    }
    if (type === 'stream_event') {
      const ev = obj.event as Record<string, unknown> | undefined;
      const delta = ev?.delta as { type?: string; text?: string; thinking?: string } | undefined;
      if (delta?.type === 'text_delta' && delta.text)
        return { textDelta: delta.text, sessionId: detectedSessionId };
      if (delta?.type === 'thinking_delta' && delta.thinking)
        return { reasoningDelta: delta.thinking, sessionId: detectedSessionId };
    }
    if (type === 'assistant') {
      const message = obj.message as { content?: Array<{ type?: string; text?: string; thinking?: string }> } | undefined;
      const texts = (message?.content ?? [])
        .filter((b) => b.type === 'text' && b.text)
        .map((b) => b.text!)
        .join('');
      if (texts) return { finalText: texts, sessionId: detectedSessionId };
    }
    if (type === 'result') {
      const usage = obj.usage as { input_tokens?: number; output_tokens?: number } | undefined;
      const resultStr = typeof obj.result === 'string' ? obj.result : undefined;
      return {
        finalText: resultStr,
        inputTokens: usage?.input_tokens,
        outputTokens: usage?.output_tokens,
        sessionId: detectedSessionId
      };
    }
  }

  // Codex CLI exec --json
  if (kind === 'codex') {
    if (type === 'thread.started' && detectedSessionId) {
      return { sessionId: detectedSessionId };
    }
    if (type === 'item.completed' || type === 'item.updated') {
      const item = obj.item as { type?: string; text?: string } | undefined;
      if (item?.type === 'agent_message' && item.text)
        return { finalText: item.text, sessionId: detectedSessionId };
      if (item?.type === 'reasoning' && item.text)
        return { reasoningDelta: item.text, sessionId: detectedSessionId };
    }
    if (type === 'turn.completed') {
      const usage = obj.usage as { input_tokens?: number; output_tokens?: number } | undefined;
      return {
        inputTokens: usage?.input_tokens,
        outputTokens: usage?.output_tokens,
        sessionId: detectedSessionId
      };
    }
  }

  // DeepSeek Harness `dsh --profile headless --json` & generic NDJSON event patterns
  if (typeof obj.delta === 'string' && obj.delta.length > 0) {
    if (/reason|think/i.test(type)) return { reasoningDelta: obj.delta, sessionId: detectedSessionId };
    if (/text|content|output|assistant/i.test(type)) return { textDelta: obj.delta, sessionId: detectedSessionId };
  }
  if (typeof obj.text === 'string' && obj.text.length > 0) {
    if (/reason|think/i.test(type)) return { reasoningDelta: obj.text, sessionId: detectedSessionId };
    if (/delta|chunk/i.test(type)) return { textDelta: obj.text, sessionId: detectedSessionId };
    if (/final|complete|result|message|answer|assistant/i.test(type))
      return { finalText: obj.text, sessionId: detectedSessionId };
  }
  if (typeof obj.content === 'string' && obj.content.length > 0) {
    if (/assistant|message|final|result|answer/i.test(type))
      return { finalText: obj.content, sessionId: detectedSessionId };
  }
  if (typeof obj.answer === 'string' && obj.answer.length > 0) {
    return { finalText: obj.answer, sessionId: detectedSessionId };
  }
  const usage = (obj.usage ?? (obj.metrics as Record<string, unknown> | undefined)) as
    | { input_tokens?: number; output_tokens?: number; inputTokens?: number; outputTokens?: number }
    | undefined;
  if (usage) {
    return {
      inputTokens: usage.input_tokens ?? usage.inputTokens,
      outputTokens: usage.output_tokens ?? usage.outputTokens,
      sessionId: detectedSessionId
    };
  }

  return detectedSessionId ? { sessionId: detectedSessionId } : {};
}

/**
 * Executes a turn through a legitimately installed local official CLI
 * (DeepSeek Harness `dsh`, OpenAI `codex`, or Anthropic `claude`) via documented headless mode.
 */
export async function runLocalCliTurn(opts: {
  endpoint: ApiEndpointConfig;
  model: string;
  reasoningEffort: ReasoningEffort;
  systemPrompt: string;
  projectNotes?: string;
  messages: LlmMessage[];
  workspaceDir?: string;
  resumeSessionId?: string;
  onSessionId?: (sessionId: string) => void;
  onTextDelta: (delta: string) => void;
  onReasoningDelta?: (delta: string) => void;
  signal: AbortSignal;
}): Promise<LlmTurnResult> {
  const {
    endpoint,
    model,
    messages,
    workspaceDir,
    resumeSessionId,
    onSessionId,
    onTextDelta,
    onReasoningDelta,
    signal
  } = opts;
  const kind: LocalCliKind = endpoint.cliKind ?? 'dsh';
  let binPath = (endpoint.cliBinaryPath || endpoint.baseUrl || '').trim();

  if (!binPath) {
    const detected = detectLocalClis().find((c) => c.kind === kind && c.found);
    if (detected) binPath = detected.binaryPath;
  }

  if (!binPath) {
    throw new Error(`未找到本地 CLI 可执行文件（${kind}），请在「设置 → 模型与 API」中填写正确的 CLI 路径。`);
  }

  const isSpecificModel =
    Boolean(model) &&
    ![
      'dsh-headless',
      'codex-cli',
      'claude-code-cli',
      'gemini-cli',
      'opencode-cli',
      'custom-cli',
      'default'
    ].includes(model.toLowerCase());

  const runOnce = (activeResumeId?: string): Promise<LlmTurnResult> => {
    const promptText = cliRequest(messages, Boolean(activeResumeId), opts.projectNotes);
    if (!promptText.trim()) {
      return Promise.resolve({ text: '', toolCalls: [] });
    }

    let args: string[];
    let passPromptViaStdin = true;
    if (kind === 'dsh') {
      args = ['--profile', 'headless', '--json', '--approval-policy', 'never'];
      if (activeResumeId) args.push('--session', activeResumeId);
      args.push('-');
    } else if (kind === 'codex') {
      if (activeResumeId) {
        args = ['exec', 'resume', activeResumeId, '--json'];
      } else {
        args = ['exec', '--json'];
      }
      if (isSpecificModel) args.push('--model', model);
      args.push('-');
    } else if (kind === 'claude') {
      args = activeResumeId
        ? ['--resume', activeResumeId, '-p', '--output-format', 'stream-json', '--verbose']
        : ['-p', '--output-format', 'stream-json', '--verbose'];
      if (isSpecificModel) args.push('--model', model);
    } else if (kind === 'gemini') {
      args = ['-p', promptText, '--output-format', 'stream-json'];
      if (isSpecificModel) args.push('--model', model);
      passPromptViaStdin = false;
    } else if (kind === 'opencode') {
      args = ['run', '--format', 'json', promptText];
      if (isSpecificModel) args.push('--model', model);
      passPromptViaStdin = false;
    } else {
      const built = buildCustomCliArgs(endpoint.cliArgsTemplate || '', promptText, isSpecificModel ? model : '');
      args = built.args;
      passPromptViaStdin = !built.usedPromptPlaceholder;
    }

    const childEnv: Record<string, string | undefined> = { ...process.env };
    delete childEnv.ELECTRON_RUN_AS_NODE;

    const cwd = workspaceDir && existsSync(workspaceDir) ? workspaceDir : os.homedir();
    const isCmdScript = process.platform === 'win32' && /\.(cmd|bat)$/i.test(binPath);

    return new Promise<LlmTurnResult>((resolve, reject) => {
      const child = isCmdScript
        ? spawn('cmd.exe', ['/d', '/s', '/c', binPath, ...args], {
            cwd,
            env: childEnv,
            windowsHide: true
          })
        : spawn(binPath, args, {
            cwd,
            env: childEnv,
            windowsHide: true
          });

      let stdoutBuf = '';
      let stderrText = '';
      let streamedText = '';
      let finalSnapshotText = '';
      let fullReasoning = '';
      let inputTokens = 0;
      let outputTokens = 0;
      let cliError = '';
      let capturedSessionId = activeResumeId || '';

      const onAbort = () => {
        try {
          if (process.platform === 'win32' && child.pid) {
            spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true });
          } else {
            child.kill('SIGTERM');
          }
        } catch {
          // ignore kill error
        }
      };
      if (signal.aborted) {
        onAbort();
        reject(new Error('Aborted'));
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });

      const processLine = (rawLine: string) => {
        const line = rawLine.trim();
        if (!line) return;

        if (line.startsWith('{') && line.endsWith('}')) {
          try {
            const parsed = JSON.parse(line) as Record<string, unknown>;
            const ev = extractTextFromJsonEvent(parsed, kind);
            if (ev.sessionId && ev.sessionId !== capturedSessionId) {
              capturedSessionId = ev.sessionId;
              onSessionId?.(ev.sessionId);
            }
            if (ev.error) cliError = ev.error;
            if (ev.reasoningDelta) {
              fullReasoning += ev.reasoningDelta;
              onReasoningDelta?.(ev.reasoningDelta);
            }
            if (ev.textDelta) {
              streamedText += ev.textDelta;
              onTextDelta(ev.textDelta);
            }
            if (ev.finalText) {
              finalSnapshotText = ev.finalText;
            }
            if (typeof ev.inputTokens === 'number') inputTokens = ev.inputTokens;
            if (typeof ev.outputTokens === 'number') outputTokens = ev.outputTokens;
            return;
          } catch {
            // fall through to plain text handling
          }
        }

        // Plain text fallback for CLIs that output plain markdown/text
        const chunk = streamedText ? `\n${rawLine}` : rawLine;
        streamedText += chunk;
        onTextDelta(chunk);
      };

      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk: string) => {
        stdoutBuf += chunk;
        const lines = stdoutBuf.split(/\r?\n/);
        stdoutBuf = lines.pop() ?? '';
        for (const l of lines) processLine(l);
      });

      child.stderr.setEncoding('utf8');
      child.stderr.on('data', (chunk: string) => {
        stderrText += chunk;
        if (stderrText.length > 8000) stderrText = stderrText.slice(-8000);
      });

      child.on('error', (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(new Error(`启动本地 CLI 失败：${err.message}`));
      });

      child.on('close', (code) => {
        signal.removeEventListener('abort', onAbort);
        if (stdoutBuf.trim()) processLine(stdoutBuf);

        if (signal.aborted) {
          reject(new Error('Aborted'));
          return;
        }

        let resultText = streamedText;
        if (!resultText && finalSnapshotText) {
          resultText = finalSnapshotText;
          onTextDelta(resultText);
        }

        if (cliError && !resultText) {
          reject(new Error(`本地 CLI (${kind}) 返回错误：${cliError}`));
          return;
        }
        if (code !== 0 && !resultText) {
          const detail = (stderrText || cliError || `退出码 ${code}`).trim().slice(0, 420);
          reject(new Error(`本地 CLI (${kind}) 执行失败：${detail}`));
          return;
        }

        if (inputTokens === 0) inputTokens = Math.max(1, Math.round(promptText.length / 3.5));
        if (outputTokens === 0) {
          outputTokens = Math.max(1, Math.round((resultText.length + fullReasoning.length) / 3.5));
        }

        resolve({
          text: resultText,
          reasoningContent: fullReasoning || undefined,
          toolCalls: [],
          usage: { inputTokens, outputTokens }
        });
      });

      try {
        if (passPromptViaStdin) {
          child.stdin.write(promptText, 'utf8');
        }
        child.stdin.end();
      } catch {
        // ignore stdin write error if process exited early
      }
    });
  };

  if (resumeSessionId) {
    try {
      return await runOnce(resumeSessionId);
    } catch (err) {
      if (signal.aborted) throw err;
      const msg = err instanceof Error ? err.message : String(err);
      // If the CLI rejected a stale/unknown resume session ID or flag, cleanly fall back to fresh turn
      if (/session|resume|thread|unknown option|unrecognized|not found|invalid/i.test(msg)) {
        return runOnce(undefined);
      }
      throw err;
    }
  }

  return runOnce(undefined);
}
