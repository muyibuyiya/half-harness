import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Mic, Square } from 'lucide-react';
import type { VoiceConfig } from '../types';
import { startVoiceRecording, type VoiceRecorderHandle } from '../utils/voiceRecorder';

export const VoiceMicButton: React.FC<{
  voice?: VoiceConfig;
  disabled?: boolean;
  onTranscribed: (text: string) => void;
  onError?: (message: string) => void;
}> = ({ voice, disabled, onTranscribed, onError }) => {
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [level, setLevel] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);
  const recorderRef = useRef<VoiceRecorderHandle | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      recorderRef.current?.cancel();
    };
  }, []);

  if (!voice?.enabled) return null;

  const stopAndTranscribe = async () => {
    const rec = recorderRef.current;
    if (!rec) return;
    recorderRef.current = null;
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setRecording(false);
    setLevel(0);
    setTranscribing(true);
    try {
      const wavBase64 = await rec.stop();
      const res = await window.halfHarness.voiceTranscribe({
        wavBase64,
        language: voice.language
      });
      if (!res.ok) {
        onError?.(res.error || '语音转写失败');
        return;
      }
      if (res.text.trim()) {
        onTranscribed(res.text.trim());
      } else {
        onError?.('未检测到有效语音内容');
      }
    } catch (err) {
      onError?.(err instanceof Error ? err.message : '语音转写失败');
    } finally {
      setTranscribing(false);
      setElapsedSec(0);
    }
  };

  const handleToggle = async () => {
    if (disabled || transcribing) return;
    if (recording) {
      await stopAndTranscribe();
      return;
    }
    try {
      const handle = await startVoiceRecording({
        deviceId: voice.deviceId || undefined,
        onLevel: (lvl) => setLevel(lvl)
      });
      recorderRef.current = handle;
      setElapsedSec(0);
      setRecording(true);
      timerRef.current = window.setInterval(() => {
        setElapsedSec((s) => s + 1);
      }, 1000);
    } catch (err) {
      onError?.(
        err instanceof Error
          ? `无法访问麦克风：${err.message}`
          : '无法访问麦克风，请检查系统麦克风权限'
      );
    }
  };

  const fmtTime = `${Math.floor(elapsedSec / 60)}:${String(elapsedSec % 60).padStart(2, '0')}`;

  if (recording) {
    return (
      <button
        type="button"
        onClick={() => void handleToggle()}
        title="点击结束录音并转写文字"
        className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[11.5px] font-medium transition hover:opacity-90"
        style={{
          backgroundColor: 'var(--hh-red-bg)',
          color: 'var(--hh-red)',
          border: '1px solid var(--hh-red)'
        }}
      >
        <span className="flex items-end gap-[2px] h-3">
          {[0.55, 1, 0.7].map((weight, i) => (
            <span
              key={i}
              className="w-[2.5px] rounded-full transition-all duration-75"
              style={{
                backgroundColor: 'var(--hh-red)',
                height: `${Math.max(3, Math.round(3 + level * 9 * weight))}px`
              }}
            />
          ))}
        </span>
        <span className="hh-code-font tabular-nums">{fmtTime}</span>
        <Square className="h-2.5 w-2.5 fill-current" />
      </button>
    );
  }

  return (
    <button
      type="button"
      disabled={disabled || transcribing}
      onClick={() => void handleToggle()}
      title={transcribing ? '正在识别语音…' : '语音输入（点击开始录音）'}
      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition hover:opacity-90 disabled:opacity-45"
      style={{
        backgroundColor: 'var(--hh-well)',
        color: 'var(--hh-fg-secondary)',
        border: '1px solid var(--hh-border)'
      }}
    >
      {transcribing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Mic className="h-3.5 w-3.5" />}
    </button>
  );
};
