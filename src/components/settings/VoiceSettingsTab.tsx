import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Download, Loader2, Mic, RefreshCw, Trash2, Volume2, X } from 'lucide-react';
import type {
  HarnessConfig,
  VoiceConfig,
  VoiceEngineMode,
  VoiceLocalModelId,
  VoiceLocalStatus
} from '../../types';
import { startVoiceRecording, type VoiceRecorderHandle } from '../../utils/voiceRecorder';
import { PopoverMenu } from '../PopoverMenu';
import { SETTINGS_INPUT_STYLE, ToggleSwitch } from './shared';

const DEFAULT_VOICE: VoiceConfig = {
  enabled: true,
  engine: 'auto',
  deviceId: '',
  language: 'auto',
  localModel: 'base',
  cloudEndpointId: '',
  cloudModel: 'whisper-1'
};

function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

export const VoiceSettingsTab: React.FC<{
  config: HarnessConfig;
  onUpdateConfig: (patch: Partial<HarnessConfig>) => Promise<void>;
}> = ({ config, onUpdateConfig }) => {
  const voice: VoiceConfig = { ...DEFAULT_VOICE, ...(config.voice ?? {}) };
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [localStatus, setLocalStatus] = useState<VoiceLocalStatus | null>(null);
  const [testingMic, setTestingMic] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [micError, setMicError] = useState<string | null>(null);
  const testRecorderRef = useRef<VoiceRecorderHandle | null>(null);

  const patchVoice = (patch: Partial<VoiceConfig>) => {
    void onUpdateConfig({ voice: { ...voice, ...patch } });
  };

  const refreshDevices = async () => {
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      setDevices(all.filter((d) => d.kind === 'audioinput'));
    } catch {
      setDevices([]);
    }
  };

  const refreshLocalStatus = async (modelId = voice.localModel) => {
    try {
      const st = await window.halfHarness.voiceGetStatus(modelId);
      setLocalStatus(st);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void refreshDevices();
    void refreshLocalStatus(voice.localModel);
    const off = window.halfHarness.onAgentEvent((ev) => {
      if (ev.type === 'voice_download_progress') {
        setLocalStatus(ev.status);
      }
    });
    return () => {
      off();
      testRecorderRef.current?.cancel();
    };
  }, []);

  useEffect(() => {
    void refreshLocalStatus(voice.localModel);
  }, [voice.localModel]);

  const toggleMicTest = async () => {
    if (testingMic) {
      testRecorderRef.current?.cancel();
      testRecorderRef.current = null;
      setTestingMic(false);
      setMicLevel(0);
      return;
    }
    setMicError(null);
    try {
      const handle = await startVoiceRecording({
        deviceId: voice.deviceId || undefined,
        onLevel: (lvl) => setMicLevel(lvl)
      });
      testRecorderRef.current = handle;
      setTestingMic(true);
      void refreshDevices();
    } catch (err) {
      setMicError(err instanceof Error ? err.message : '无法打开麦克风');
    }
  };

  const cloudCandidates = config.endpoints.filter(
    (e) => e.enabled && (e.protocol === 'openai-chat' || e.protocol === 'openai-responses')
  );

  const isLocalReady = Boolean(localStatus?.binaryReady && localStatus?.modelReady);

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-[20px] font-semibold tracking-tight" style={{ color: 'var(--hh-fg)' }}>
          语音
        </h3>
        <p className="mt-1 text-[13px]" style={{ color: 'var(--hh-fg-muted)' }}>
          配置语音听写开关、麦克风输入设备与本机离线 / 云端转写引擎。
        </p>
      </div>

      {/* Primary Voice Controls Card (Antigravity-inspired clean layout) */}
      <div>
        <div className="mb-2 text-[12.5px] font-semibold" style={{ color: 'var(--hh-fg-secondary)' }}>
          语音听写
        </div>
        <div
          className="divide-y divide-[var(--hh-border)] rounded-2xl"
          style={{
            backgroundColor: 'var(--hh-card)',
            border: '1px solid var(--hh-border)',
            borderColor: 'var(--hh-border)'
          }}
        >
          {/* Master Toggle */}
          <div className="flex items-center justify-between gap-4 px-4 py-3.5">
            <div>
              <div className="text-[13.5px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                启用语音输入
              </div>
              <div className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
                在对话与协奏空间输入框中显示麦克风按钮，关闭后完全隐藏
              </div>
            </div>
            <ToggleSwitch
              label="启用语音输入"
              checked={voice.enabled}
              onChange={(val) => patchVoice({ enabled: val })}
            />
          </div>

          {/* Microphone Device */}
          <div className="px-4 py-3.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-[13.5px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                  麦克风
                </div>
                <div className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
                  用于语音听写的输入设备
                </div>
              </div>
              <div className="flex items-center gap-2">
                <PopoverMenu
                  value={voice.deviceId}
                  direction="down"
                  align="right"
                  widthClass="w-72"
                  maxLabelWidthClass="max-w-[240px]"
                  triggerClassName="rounded-xl px-3 py-1.5 text-[12.5px]"
                  options={[
                    { value: '', label: '系统默认设置' },
                    ...devices
                      .filter((d) => d.deviceId && d.deviceId !== 'default')
                      .map((d, idx) => ({
                        value: d.deviceId,
                        label: d.label || `麦克风 ${idx + 1}`
                      }))
                  ]}
                  onChange={(val) => patchVoice({ deviceId: val })}
                />
                <button
                  type="button"
                  onClick={() => void toggleMicTest()}
                  className="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[12px] font-medium transition hover:opacity-90"
                  style={{
                    backgroundColor: testingMic ? 'var(--hh-red-bg)' : 'var(--hh-well)',
                    color: testingMic ? 'var(--hh-red)' : 'var(--hh-fg)',
                    border: '1px solid var(--hh-border)'
                  }}
                >
                  <Volume2 className="h-3.5 w-3.5" />
                  {testingMic ? '停止测试' : '测试'}
                </button>
              </div>
            </div>

            {testingMic && (
              <div className="mt-3 flex items-center gap-2.5">
                <Mic className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--hh-accent)' }} />
                <div
                  className="h-2 flex-1 overflow-hidden rounded-full"
                  style={{ backgroundColor: 'var(--hh-well)' }}
                >
                  <div
                    className="h-full rounded-full transition-all duration-75"
                    style={{
                      width: `${Math.round(micLevel * 100)}%`,
                      backgroundColor: micLevel > 0.8 ? 'var(--hh-red)' : 'var(--hh-accent)'
                    }}
                  />
                </div>
                <span className="hh-code-font w-9 text-right text-[11px]" style={{ color: 'var(--hh-fg-muted)' }}>
                  {Math.round(micLevel * 100)}%
                </span>
              </div>
            )}
            {micError && (
              <div className="mt-2 text-[11.5px]" style={{ color: 'var(--hh-red)' }}>
                {micError}
              </div>
            )}
          </div>

          {/* Language Preference */}
          <div className="flex items-center justify-between gap-4 px-4 py-3.5">
            <div>
              <div className="text-[13.5px] font-medium" style={{ color: 'var(--hh-fg)' }}>
                识别语言
              </div>
              <div className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
                中英混说推荐「自动检测」或「中文」
              </div>
            </div>
            <PopoverMenu
              value={voice.language}
              direction="down"
              align="right"
              widthClass="w-48"
              triggerClassName="rounded-xl px-3 py-1.5 text-[12.5px]"
              options={[
                { value: 'auto', label: '自动检测' },
                { value: 'zh', label: '中文（简体/混合）' },
                { value: 'en', label: 'English' },
                { value: 'ja', label: '日本語' }
              ]}
              onChange={(val) => patchVoice({ language: val as VoiceConfig['language'] })}
            />
          </div>
        </div>
      </div>

      {/* Recognition Engine Card */}
      <div>
        <div className="mb-2 text-[12.5px] font-semibold" style={{ color: 'var(--hh-fg-secondary)' }}>
          识别引擎（无免费云端额度时可零成本离线使用）
        </div>
        <div
          className="space-y-4 rounded-2xl p-4"
          style={{
            backgroundColor: 'var(--hh-card)',
            border: '1px solid var(--hh-border)'
          }}
        >
          <div className="hh-segmented w-full text-[12px]">
            {(
              [
                ['auto', '自动回退（云端优先 → 离线兜底）'],
                ['local', '仅本机离线（永久免费）'],
                ['cloud', '仅云端 API']
              ] as Array<[VoiceEngineMode, string]>
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                data-active={voice.engine === mode}
                onClick={() => patchVoice({ engine: mode })}
                className="hh-segmented-item flex-1 py-1.5"
              >
                {label}
              </button>
            ))}
          </div>

          {/* Local whisper.cpp section */}
          {(voice.engine === 'local' || voice.engine === 'auto') && (
            <div
              className="space-y-3 rounded-xl p-3.5"
              style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2 text-[13px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                    <span>本机离线引擎（whisper.cpp）</span>
                    {isLocalReady ? (
                      <span
                        className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold"
                        style={{ backgroundColor: 'var(--hh-green-bg)', color: 'var(--hh-green)' }}
                      >
                        <CheckCircle2 className="h-3 w-3" />
                        已就绪 · {formatBytes(localStatus?.modelBytes ?? 0)}
                      </span>
                    ) : (
                      <span
                        className="rounded-full px-2 py-0.5 text-[10.5px] font-medium"
                        style={{ backgroundColor: 'var(--hh-amber-bg)', color: 'var(--hh-amber)' }}
                      >
                        未下载
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                    按需下载到本机数据目录，不增大安装包；下完后断网可用、永久零 API 费用。
                  </p>
                </div>

                <div className="flex items-center gap-1.5">
                  <select
                    value={voice.localModel}
                    disabled={Boolean(localStatus?.downloading)}
                    onChange={(e) => patchVoice({ localModel: e.target.value as VoiceLocalModelId })}
                    className="rounded-xl px-2.5 py-1.5 text-[12px] outline-none"
                    style={SETTINGS_INPUT_STYLE}
                  >
                    <option value="base">Whisper Base Q5（~59 MB · 轻快）</option>
                    <option value="small">Whisper Small Q5（~190 MB · 更准）</option>
                  </select>

                  {localStatus?.downloading ? (
                    <button
                      type="button"
                      onClick={() => void window.halfHarness.voiceCancelDownload()}
                      className="inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-[12px] font-medium"
                      style={{ backgroundColor: 'var(--hh-red-bg)', color: 'var(--hh-red)' }}
                    >
                      <X className="h-3.5 w-3.5" />
                      取消
                    </button>
                  ) : isLocalReady ? (
                    <button
                      type="button"
                      onClick={async () => {
                        const st = await window.halfHarness.voiceDeleteLocalModel(voice.localModel);
                        setLocalStatus(st);
                      }}
                      className="inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-[12px] font-medium transition hover:opacity-90"
                      style={{ backgroundColor: 'var(--hh-surface)', color: 'var(--hh-fg-muted)', border: '1px solid var(--hh-border)' }}
                      title="删除该离线模型以释放磁盘空间"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      删除
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={async () => {
                        const st = await window.halfHarness.voiceDownloadLocal(voice.localModel);
                        setLocalStatus(st);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[12px] font-semibold transition hover:opacity-90"
                      style={{ backgroundColor: 'var(--hh-accent)', color: 'var(--hh-accent-fg)' }}
                    >
                      <Download className="h-3.5 w-3.5" />
                      一键下载
                    </button>
                  )}
                </div>
              </div>

              {localStatus?.downloading && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                    <span className="inline-flex items-center gap-1.5">
                      <Loader2 className="h-3 w-3 animate-spin" />
                      {localStatus.stage || '正在下载…'}
                    </span>
                    <span className="hh-code-font">{localStatus.progress ?? 0}%</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full" style={{ backgroundColor: 'var(--hh-surface)' }}>
                    <div
                      className="h-full rounded-full transition-all duration-200"
                      style={{
                        width: `${localStatus.progress ?? 0}%`,
                        backgroundColor: 'var(--hh-accent)'
                      }}
                    />
                  </div>
                </div>
              )}

              {localStatus?.error && !localStatus.downloading && (
                <div className="flex items-center justify-between gap-2 text-[11.5px]" style={{ color: 'var(--hh-red)' }}>
                  <span>{localStatus.error}</span>
                  <button
                    type="button"
                    onClick={() => void refreshLocalStatus(voice.localModel)}
                    className="inline-flex shrink-0 items-center gap-1 underline"
                  >
                    <RefreshCw className="h-3 w-3" />
                    刷新状态
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Cloud Whisper-compatible API section */}
          {(voice.engine === 'cloud' || voice.engine === 'auto') && (
            <div
              className="space-y-3 rounded-xl p-3.5"
              style={{ backgroundColor: 'var(--hh-well)', border: '1px solid var(--hh-border)' }}
            >
              <div>
                <div className="text-[13px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                  云端转写 API（OpenAI / Groq / 硅基流动 Whisper 兼容）
                </div>
                <p className="mt-0.5 text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                  复用「模型与 API」中已配置的 OpenAI 兼容端点调用 `/v1/audio/transcriptions`；不选时在「自动回退」模式下会直接使用本机离线模型。
                </p>
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <div className="mb-1 text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                    转写端点
                  </div>
                  <select
                    value={voice.cloudEndpointId}
                    onChange={(e) => patchVoice({ cloudEndpointId: e.target.value })}
                    className="w-full rounded-xl px-3 py-1.5 text-[12.5px] outline-none"
                    style={SETTINGS_INPUT_STYLE}
                  >
                    <option value="">不启用云端（仅用本机离线）</option>
                    {cloudCandidates.map((ep) => (
                      <option key={ep.id} value={ep.id}>
                        {ep.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <div className="mb-1 text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                    转写模型名
                  </div>
                  <input
                    type="text"
                    value={voice.cloudModel}
                    onChange={(e) => patchVoice({ cloudModel: e.target.value })}
                    placeholder="whisper-1 / FunAudioLLM/SenseVoiceSmall"
                    className="w-full rounded-xl px-3 py-1.5 text-[12.5px] outline-none"
                    style={SETTINGS_INPUT_STYLE}
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
