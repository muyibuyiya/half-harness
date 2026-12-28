import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { promisify } from 'node:util';
import type {
  ApiEndpointConfig,
  HarnessConfig,
  VoiceLocalModelId,
  VoiceLocalStatus,
  VoiceTranscribeResult
} from './types';

const execFileAsync = promisify(execFile);

export const VOICE_MODEL_CATALOG: Record<
  VoiceLocalModelId,
  { fileName: string; approxMb: number; label: string }
> = {
  base: {
    fileName: 'ggml-base-q5_1.bin',
    approxMb: 59,
    label: 'Whisper Base (Q5 · ~59 MB，轻快多语言)'
  },
  small: {
    fileName: 'ggml-small-q5_1.bin',
    approxMb: 190,
    label: 'Whisper Small (Q5 · ~190 MB，中英更精准)'
  }
};

const WHISPER_WIN_BIN_URLS = [
  'https://dl.halfharness.cn/voice/whisper-bin-x64.zip',
  'https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip',
  'https://github.com/ggml-org/whisper.cpp/releases/download/b5454/whisper-bin-x64.zip'
];

function getBestFetch(): typeof fetch {
  try {
    // In Electron main process, net.fetch uses Chromium's network stack and honors system proxy.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const electron = require('electron') as { net?: { fetch?: typeof fetch } };
    if (electron?.net?.fetch) return electron.net.fetch.bind(electron.net);
  } catch {
    // Vitest / plain Node fallback
  }
  return fetch;
}

function formatSizeMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatSpeed(bytesPerSec: number): string {
  if (bytesPerSec >= 1024 * 1024) return `${(bytesPerSec / (1024 * 1024)).toFixed(1)} MB/s`;
  if (bytesPerSec >= 1024) return `${Math.round(bytesPerSec / 1024)} KB/s`;
  return `${Math.round(bytesPerSec)} B/s`;
}

export function normalizeTranscriptionUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (trimmed.endsWith('/audio/transcriptions')) return trimmed;
  if (trimmed.endsWith('/v1')) return `${trimmed}/audio/transcriptions`;
  return `${trimmed}/v1/audio/transcriptions`;
}

export function resolveWhisperPrompt(
  voiceLang: 'auto' | 'zh' | 'en' | 'ja',
  uiLang?: 'system' | 'zh-CN' | 'zh-TW' | 'en-US' | 'ja-JP'
): string | undefined {
  if (voiceLang === 'en' || voiceLang === 'ja') return undefined;
  const effectiveUi =
    uiLang && uiLang !== 'system'
      ? uiLang
      : Intl.DateTimeFormat().resolvedOptions().locale;
  const lower = effectiveUi.toLowerCase();
  if (lower.includes('tw') || lower.includes('hk') || lower.includes('hant')) {
    return '以下是繁體中文的句子，請使用繁體中文和標點符號輸出。';
  }
  if (voiceLang === 'zh' || lower.startsWith('zh')) {
    return '以下是普通话的句子，请使用简体中文和标点符号输出。';
  }
  return undefined;
}

export function cleanWhisperOutput(raw: string): string {
  return raw
    .replace(/\[BLANK_AUDIO\]/gi, '')
    .replace(/\(blank audio\)/gi, '')
    .replace(/^\s*\[[0-9:.]+\s*-->\s*[0-9:.]+\]\s*/gm, '')
    .replace(/\r?\n+/g, ' ')
    .trim();
}

function findWhisperBinaryRecursive(dir: string): string | null {
  if (!existsSync(dir)) return null;
  const preferred = process.platform === 'win32' ? ['whisper-cli.exe'] : ['whisper-cli', 'whisper-cpp'];
  const fallback = process.platform === 'win32' ? ['main.exe'] : ['main'];
  let fallbackMatch: string | null = null;
  const stack = [dir];
  while (stack.length > 0) {
    const cur = stack.pop()!;
    let entries;
    try {
      entries = readdirSync(cur, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of entries) {
      const full = path.join(cur, ent.name);
      if (ent.isDirectory()) {
        stack.push(full);
      } else {
        const lower = ent.name.toLowerCase();
        if (preferred.includes(lower)) return full;
        if (!fallbackMatch && fallback.includes(lower)) fallbackMatch = full;
      }
    }
  }
  return fallbackMatch;
}

export class VoiceService {
  private voiceDir: string;
  private binDir: string;
  private modelsDir: string;
  private downloading = false;
  private downloadAbort: AbortController | null = null;
  private currentProgress = 0;
  private currentStage = '';
  private lastError = '';

  constructor(
    userDataDir: string,
    private onProgress?: (status: VoiceLocalStatus) => void
  ) {
    this.voiceDir = path.join(userDataDir, 'voice');
    this.binDir = path.join(this.voiceDir, 'bin');
    this.modelsDir = path.join(this.voiceDir, 'models');
  }

  private getModelPath(modelId: VoiceLocalModelId): string {
    return path.join(this.modelsDir, VOICE_MODEL_CATALOG[modelId].fileName);
  }

  private resolveBinaryPath(): string {
    const localFound = findWhisperBinaryRecursive(this.binDir);
    if (localFound) return localFound;
    return '';
  }

  getLocalStatus(modelId: VoiceLocalModelId = 'base'): VoiceLocalStatus {
    const binaryPath = this.resolveBinaryPath();
    const modelPath = this.getModelPath(modelId);
    let modelBytes = 0;
    let modelReady = false;
    if (existsSync(modelPath)) {
      try {
        modelBytes = statSync(modelPath).size;
        modelReady = modelBytes > 1024 * 1024; // > 1 MB sanity check
      } catch {
        modelReady = false;
      }
    }
    return {
      binaryReady: Boolean(binaryPath),
      binaryPath,
      modelId,
      modelReady,
      modelPath,
      modelBytes,
      downloading: this.downloading,
      progress: this.downloading ? this.currentProgress : undefined,
      stage: this.downloading ? this.currentStage : undefined,
      error: this.lastError || undefined
    };
  }

  private emitStatus(modelId: VoiceLocalModelId): void {
    this.onProgress?.(this.getLocalStatus(modelId));
  }

  cancelDownload(): void {
    this.downloadAbort?.abort();
    this.downloadAbort = null;
    this.downloading = false;
    this.currentStage = '';
  }

  deleteLocalModel(modelId: VoiceLocalModelId): VoiceLocalStatus {
    const p = this.getModelPath(modelId);
    try {
      if (existsSync(p)) rmSync(p, { force: true });
      if (existsSync(`${p}.part`)) rmSync(`${p}.part`, { force: true });
    } catch {
      // ignore
    }
    return this.getLocalStatus(modelId);
  }

  private async downloadFileWithFallback(
    urls: string[],
    destPath: string,
    signal: AbortSignal,
    onProgress: (info: { pct: number; received: number; total: number; speedBps: number }) => void
  ): Promise<void> {
    mkdirSync(path.dirname(destPath), { recursive: true });
    const partPath = `${destPath}.part`;
    let lastErr: unknown = null;
    const fetchImpl = getBestFetch();

    for (const url of urls) {
      if (signal.aborted) throw new Error('下载已取消');
      const attemptAbort = new AbortController();
      const onParentAbort = () => attemptAbort.abort();
      signal.addEventListener('abort', onParentAbort, { once: true });
      const connectTimer = setTimeout(() => attemptAbort.abort(), 15_000);
      try {
        const res = await fetchImpl(url, { redirect: 'follow', signal: attemptAbort.signal });
        clearTimeout(connectTimer);
        if (!res.ok || !res.body) {
          throw new Error(`HTTP ${res.status}`);
        }
        const total = Number(res.headers.get('content-length') || 0);
        let received = 0;
        const startedAt = Date.now();
        let lastEmitAt = 0;
        const out = createWriteStream(partPath);
        const reader = Readable.fromWeb(res.body as unknown as import('node:stream/web').ReadableStream);
        await new Promise<void>((resolve, reject) => {
          const abortHandler = () => {
            reader.destroy(new Error('下载已取消'));
            out.destroy();
            reject(new Error('下载已取消'));
          };
          signal.addEventListener('abort', abortHandler, { once: true });
          reader.on('data', (chunk: Buffer) => {
            received += chunk.length;
            const now = Date.now();
            if (now - lastEmitAt >= 200) {
              lastEmitAt = now;
              const elapsedSec = Math.max(0.1, (now - startedAt) / 1000);
              const pct = total > 0 ? Math.min(99, Math.round((received / total) * 100)) : 0;
              onProgress({ pct, received, total, speedBps: received / elapsedSec });
            }
          });
          reader.on('error', reject);
          out.on('error', reject);
          out.on('finish', () => {
            signal.removeEventListener('abort', abortHandler);
            resolve();
          });
          reader.pipe(out);
        });
        if (existsSync(destPath)) rmSync(destPath, { force: true });
        renameSync(partPath, destPath);
        onProgress({ pct: 100, received, total: total || received, speedBps: 0 });
        return;
      } catch (err) {
        clearTimeout(connectTimer);
        lastErr = err;
        try {
          if (existsSync(partPath)) rmSync(partPath, { force: true });
        } catch {
          // ignore
        }
        if (signal.aborted) throw new Error('下载已取消');
      } finally {
        signal.removeEventListener('abort', onParentAbort);
      }
    }

    throw new Error(`下载失败：${lastErr instanceof Error ? lastErr.message : String(lastErr)}`);
  }

  async downloadLocalAssets(modelId: VoiceLocalModelId): Promise<VoiceLocalStatus> {
    if (this.downloading) return this.getLocalStatus(modelId);
    this.downloading = true;
    this.lastError = '';
    this.currentProgress = 0;
    this.downloadAbort = new AbortController();
    const signal = this.downloadAbort.signal;

    try {
      mkdirSync(this.binDir, { recursive: true });
      mkdirSync(this.modelsDir, { recursive: true });

      // 1. Download whisper.cpp binary if missing (Windows x64 prebuilt zip)
      if (!this.resolveBinaryPath()) {
        if (process.platform !== 'win32') {
          throw new Error('当前非 Windows 平台，请先通过包管理器安装 whisper-cpp（例如 brew install whisper-cpp）。');
        }
        this.currentStage = '正在连接并下载 whisper.cpp 推理引擎…';
        this.emitStatus(modelId);
        const zipPath = path.join(this.voiceDir, 'whisper-bin-x64.zip');
        await this.downloadFileWithFallback(WHISPER_WIN_BIN_URLS, zipPath, signal, ({ pct, received, total, speedBps }) => {
          this.currentProgress = Math.round(pct * 0.25);
          this.currentStage = total > 0
            ? `正在下载 whisper.cpp 引擎（${formatSizeMb(received)} / ${formatSizeMb(total)} · ${formatSpeed(speedBps)}）…`
            : `正在下载 whisper.cpp 引擎（${formatSizeMb(received)}）…`;
          this.emitStatus(modelId);
        });

        this.currentStage = '正在解压推理引擎…';
        this.emitStatus(modelId);
        await execFileAsync(
          'powershell.exe',
          [
            '-NoProfile',
            '-Command',
            `Expand-Archive -Path '${zipPath.replace(/'/g, "''")}' -DestinationPath '${this.binDir.replace(/'/g, "''")}' -Force`
          ],
          { timeout: 60_000, windowsHide: true }
        );
        try {
          rmSync(zipPath, { force: true });
        } catch {
          // ignore
        }
        if (!this.resolveBinaryPath()) {
          throw new Error('已解压引擎包但未找到 whisper-cli.exe');
        }
      }

      // 2. Download GGML quantized model with China mirror + HuggingFace fallback
      const modelPath = this.getModelPath(modelId);
      const spec = VOICE_MODEL_CATALOG[modelId];
      if (!existsSync(modelPath) || statSync(modelPath).size < 1024 * 1024) {
        this.currentStage = `正在下载 ${spec.fileName}（约 ${spec.approxMb} MB）…`;
        this.emitStatus(modelId);
        const urls = [
          `https://hf-mirror.com/ggerganov/whisper.cpp/resolve/main/${spec.fileName}`,
          `https://huggingface.co/ggerganov/whisper.cpp/resolve/main/${spec.fileName}`
        ];
        await this.downloadFileWithFallback(urls, modelPath, signal, ({ pct, received, total, speedBps }) => {
          this.currentProgress = 25 + Math.round(pct * 0.75);
          this.currentStage = total > 0
            ? `正在下载语音模型（${formatSizeMb(received)} / ${formatSizeMb(total)} · ${formatSpeed(speedBps)}）…`
            : `正在下载语音模型（${formatSizeMb(received)}）…`;
          this.emitStatus(modelId);
        });
      }

      this.currentProgress = 100;
      this.currentStage = '准备就绪';
      return this.getLocalStatus(modelId);
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
      return this.getLocalStatus(modelId);
    } finally {
      this.downloading = false;
      this.downloadAbort = null;
      this.emitStatus(modelId);
    }
  }

  async transcribeLocal(
    wavBuffer: Buffer,
    modelId: VoiceLocalModelId,
    language: 'auto' | 'zh' | 'en' | 'ja' = 'auto',
    prompt?: string
  ): Promise<string> {
    const status = this.getLocalStatus(modelId);
    if (!status.binaryReady || !status.modelReady) {
      throw new Error('本地离线语音模型尚未下载完成');
    }

    const tmpWav = path.join(os.tmpdir(), `hh-voice-${crypto.randomUUID().slice(0, 8)}.wav`);
    writeFileSync(tmpWav, wavBuffer);
    try {
      const args = [
        '-m',
        status.modelPath,
        '-f',
        tmpWav,
        '-l',
        language,
        '-nt',
        '--no-prints'
      ];
      if (prompt) {
        args.push('--prompt', prompt);
      }
      const { stdout } = await execFileAsync(status.binaryPath, args, {
        cwd: path.dirname(status.binaryPath),
        timeout: 90_000,
        windowsHide: true,
        maxBuffer: 4 * 1024 * 1024
      });
      return cleanWhisperOutput(stdout);
    } finally {
      try {
        rmSync(tmpWav, { force: true });
      } catch {
        // ignore
      }
    }
  }

  async transcribeCloud(
    wavBuffer: Buffer,
    endpoint: ApiEndpointConfig,
    model: string,
    language: 'auto' | 'zh' | 'en' | 'ja' = 'auto',
    prompt?: string
  ): Promise<string> {
    const url = normalizeTranscriptionUrl(endpoint.baseUrl);
    if (!url) throw new Error('云端转写端点未配置 Base URL');

    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(wavBuffer)], { type: 'audio/wav' }), 'audio.wav');
    form.append('model', model.trim() || 'whisper-1');
    if (language !== 'auto') {
      form.append('language', language);
    }
    if (prompt) {
      form.append('prompt', prompt);
    }

    const headers: Record<string, string> = {};
    if (endpoint.apiKey) {
      headers.Authorization = `Bearer ${endpoint.apiKey}`;
    }

    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: form
    });
    const raw = await res.text();
    if (!res.ok) {
      throw new Error(`云端转写失败 (HTTP ${res.status}): ${raw.slice(0, 160)}`);
    }
    try {
      const parsed = JSON.parse(raw) as { text?: string };
      return String(parsed.text ?? '').trim();
    } catch {
      return raw.trim();
    }
  }

  async transcribe(
    wavBuffer: Buffer,
    config: HarnessConfig,
    overrides?: { language?: 'auto' | 'zh' | 'en' | 'ja' }
  ): Promise<VoiceTranscribeResult> {
    const startedAt = Date.now();
    const voice = config.voice ?? {
      enabled: true,
      engine: 'auto' as const,
      deviceId: '',
      language: 'auto' as const,
      localModel: 'base' as const,
      cloudEndpointId: '',
      cloudModel: 'whisper-1'
    };
    const language = overrides?.language ?? voice.language ?? 'auto';
    const prompt = resolveWhisperPrompt(language, config.language);
    const localModel = voice.localModel ?? 'base';
    const localStatus = this.getLocalStatus(localModel);
    const localReady = localStatus.binaryReady && localStatus.modelReady;

    const cloudEndpoint = voice.cloudEndpointId
      ? config.endpoints.find((e) => e.id === voice.cloudEndpointId && e.enabled)
      : undefined;

    if (voice.engine === 'local') {
      try {
        const text = await this.transcribeLocal(wavBuffer, localModel, language, prompt);
        return { ok: true, text, engineUsed: 'local', durationMs: Date.now() - startedAt };
      } catch (err) {
        return {
          ok: false,
          text: '',
          durationMs: Date.now() - startedAt,
          error: err instanceof Error ? err.message : String(err)
        };
      }
    }

    if (voice.engine === 'cloud') {
      if (!cloudEndpoint) {
        return {
          ok: false,
          text: '',
          durationMs: Date.now() - startedAt,
          error: '请在「设置 → 语音」中选择支持转写的云端 API 端点。'
        };
      }
      try {
        const text = await this.transcribeCloud(wavBuffer, cloudEndpoint, voice.cloudModel, language, prompt);
        return { ok: true, text, engineUsed: 'cloud', durationMs: Date.now() - startedAt };
      } catch (err) {
        return {
          ok: false,
          text: '',
          durationMs: Date.now() - startedAt,
          error: err instanceof Error ? err.message : String(err)
        };
      }
    }

    // engine === 'auto': try configured cloud endpoint first, then fallback to free local whisper.cpp
    let cloudErr = '';
    if (cloudEndpoint) {
      try {
        const text = await this.transcribeCloud(wavBuffer, cloudEndpoint, voice.cloudModel, language, prompt);
        return { ok: true, text, engineUsed: 'cloud', durationMs: Date.now() - startedAt };
      } catch (err) {
        cloudErr = err instanceof Error ? err.message : String(err);
      }
    }

    if (localReady) {
      try {
        const text = await this.transcribeLocal(wavBuffer, localModel, language, prompt);
        return { ok: true, text, engineUsed: 'local', durationMs: Date.now() - startedAt };
      } catch (err) {
        return {
          ok: false,
          text: '',
          durationMs: Date.now() - startedAt,
          error: err instanceof Error ? err.message : String(err)
        };
      }
    }

    return {
      ok: false,
      text: '',
      durationMs: Date.now() - startedAt,
      error: cloudErr
        ? `${cloudErr}（且本机离线模型未安装，可在「设置 → 语音」一键下载免费离线模型作为兜底）`
        : '尚未配置语音引擎：请在「设置 → 语音」中一键下载免费离线模型（约 59 MB），或选择云端转写端点。'
    };
  }
}
