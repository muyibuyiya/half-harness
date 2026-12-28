import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { defaultConfig } from '../electron/core/configStore';
import {
  cleanWhisperOutput,
  normalizeTranscriptionUrl,
  VoiceService
} from '../electron/core/voiceService';
import { encodeWavFromPcm16 } from '../src/utils/voiceRecorder';

describe('VoiceService & WAV encoder', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const d of tempDirs) {
      try {
        rmSync(d, { recursive: true, force: true });
      } catch {
        // ignore
      }
    }
    tempDirs.length = 0;
  });

  it('normalizes OpenAI-compatible transcription URLs cleanly', () => {
    expect(normalizeTranscriptionUrl('https://api.openai.com/v1')).toBe(
      'https://api.openai.com/v1/audio/transcriptions'
    );
    expect(normalizeTranscriptionUrl('https://api.siliconflow.cn/')).toBe(
      'https://api.siliconflow.cn/v1/audio/transcriptions'
    );
    expect(normalizeTranscriptionUrl('https://proxy.example.com/v1/audio/transcriptions')).toBe(
      'https://proxy.example.com/v1/audio/transcriptions'
    );
  });

  it('cleans whisper.cpp timestamps and blank audio markers', () => {
    expect(cleanWhisperOutput('[00:00:00.000 --> 00:00:02.500]  你好世界 \n[BLANK_AUDIO]')).toBe(
      '你好世界'
    );
  });

  it('encodes valid 16kHz mono 16-bit RIFF WAV headers', () => {
    const pcm = new Int16Array([0, 1200, -1200, 32767]);
    const wav = encodeWavFromPcm16(pcm, 16000);
    expect(wav.byteLength).toBe(44 + pcm.length * 2);
    expect(String.fromCharCode(...wav.slice(0, 4))).toBe('RIFF');
    expect(String.fromCharCode(...wav.slice(8, 12))).toBe('WAVE');
    const view = new DataView(wav.buffer);
    expect(view.getUint16(22, true)).toBe(1); // mono
    expect(view.getUint32(24, true)).toBe(16000); // 16kHz
    expect(view.getUint16(34, true)).toBe(16); // 16-bit
  });

  it('reports clear guidance when neither cloud endpoint nor local whisper model is configured', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'hh-voice-test-'));
    tempDirs.push(dir);
    const svc = new VoiceService(dir);
    const cfg = defaultConfig();
    const res = await svc.transcribe(Buffer.from(encodeWavFromPcm16(new Int16Array(160))), cfg);
    expect(res.ok).toBe(false);
    expect(res.error).toContain('设置 → 语音');
  });
});
