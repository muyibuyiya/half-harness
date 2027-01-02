import React, { useEffect, useState } from 'react';
import { CheckCircle2, Download, ExternalLink, Loader2, RefreshCw, Terminal } from 'lucide-react';
import type { HarnessConfig, WindowsShellPreference, WindowsShellStatus } from '../types';

interface WindowsShellSettingsCardProps {
  config: HarnessConfig;
  onUpdateConfig: (partial: Partial<HarnessConfig>) => void | Promise<void>;
}

const PREF_OPTIONS: Array<{ value: WindowsShellPreference; label: string; desc: string }> = [
  { value: 'auto', label: '自动（优先 pwsh）', desc: '已装 PowerShell 7 时优先使用，否则自动回退 5.1' },
  { value: 'pwsh', label: 'PowerShell 7 (pwsh)', desc: '优先使用 pwsh（未安装时仍安全回退 5.1）' },
  { value: 'powershell', label: 'Windows PowerShell 5.1', desc: '固定使用系统自带 5.1（兼容旧脚本/模块）' }
];

export const WindowsShellSettingsCard: React.FC<WindowsShellSettingsCardProps> = ({
  config,
  onUpdateConfig
}) => {
  const [status, setStatus] = useState<WindowsShellStatus | null>(null);
  const [installing, setInstalling] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean | null; text: string; url?: string } | null>(null);
  const [lastLog, setLastLog] = useState<string | null>(null);

  const refresh = async () => {
    try {
      const next = await window.halfHarness.getShellStatus();
      setStatus(next);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void refresh();
  }, [config.windowsShellPreference]);

  useEffect(() => {
    const off = window.halfHarness.onPwshInstallLog((line) => {
      setLastLog(line);
    });
    return off;
  }, []);

  if (!status || status.platform !== 'win32') return null;

  const pref: WindowsShellPreference = config.windowsShellPreference ?? 'auto';

  const handleSelectPref = async (nextPref: WindowsShellPreference) => {
    await onUpdateConfig({ windowsShellPreference: nextPref });
    const next = await window.halfHarness.getShellStatus();
    setStatus(next);
    setNotice({
      ok: true,
      text: `已切换偏好为「${PREF_OPTIONS.find((o) => o.value === nextPref)?.label ?? nextPref}」，新命令将立即生效；如需内置终端立即切换，请点击右侧“重启终端”。`
    });
  };

  const handleInstall = async () => {
    if (installing) return;
    if (!status.wingetAvailable) {
      void window.halfHarness.openExternalUrl('https://github.com/PowerShell/PowerShell/releases/latest');
      setNotice({
        ok: null,
        text: '已打开微软 PowerShell 7 官方发布页，安装完成后点击「重新检测」即可生效。'
      });
      return;
    }
    setInstalling(true);
    setLastLog(null);
    setNotice(null);
    try {
      const res = await window.halfHarness.installPwsh();
      setStatus(res.status);
      setNotice({ ok: res.ok, text: res.message, url: res.fallbackUrl });
      if (res.ok && config.windowsShellPreference === 'powershell') {
        await onUpdateConfig({ windowsShellPreference: 'auto' });
      }
    } catch (err) {
      setNotice({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setInstalling(false);
    }
  };

  const handleRestartTerminal = async () => {
    try {
      await window.halfHarness.restartTerminal();
      setNotice({ ok: true, text: '内置终端已按当前 Shell 偏好重启。' });
    } catch {
      // ignore
    }
  };

  return (
    <div
      className="overflow-hidden rounded-2xl p-4"
      style={{
        backgroundColor: 'var(--hh-card)',
        border: '1px solid var(--hh-border)'
      }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          <div
            className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
            style={{ backgroundColor: 'var(--hh-accent-soft)', color: 'var(--hh-accent)' }}
          >
            <Terminal size={15} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[13.5px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                Windows 终端与命令 Shell
              </span>
              <span
                className="hh-code-font rounded-full px-2 py-0.5 text-[10.5px] font-medium"
                style={{
                  backgroundColor:
                    status.activeKind === 'pwsh' ? 'rgba(16, 185, 129, 0.12)' : 'var(--hh-well)',
                  color: status.activeKind === 'pwsh' ? '#10b981' : 'var(--hh-fg-muted)'
                }}
              >
                当前：{status.activeKind === 'pwsh' ? 'PowerShell 7 (pwsh)' : 'PowerShell 5.1'}
              </span>
            </div>
            <p className="mt-0.5 text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
              统一控制右侧内置终端、AI 命令执行与后台进程，并自动告知模型对应语法规范。
            </p>
            <p className="hh-code-font mt-1 truncate text-[11px]" style={{ color: 'var(--hh-fg-subtle)' }}>
              {status.executable}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            disabled={installing}
            onClick={() => void refresh()}
            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium transition hover:opacity-85 disabled:opacity-40"
            style={{
              backgroundColor: 'var(--hh-well)',
              color: 'var(--hh-fg-secondary)',
              border: '1px solid var(--hh-border)'
            }}
          >
            <RefreshCw size={12} /> 重新检测
          </button>
          <button
            type="button"
            disabled={installing}
            onClick={() => void handleRestartTerminal()}
            className="rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium transition hover:opacity-85 disabled:opacity-40"
            style={{
              backgroundColor: 'var(--hh-well)',
              color: 'var(--hh-fg-secondary)',
              border: '1px solid var(--hh-border)'
            }}
          >
            重启终端
          </button>
          {!status.pwshInstalled && (
            <button
              type="button"
              disabled={installing}
              onClick={() => void handleInstall()}
              className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium transition disabled:opacity-60"
              style={{ backgroundColor: 'var(--hh-accent)', color: '#ffffff' }}
            >
              {installing ? (
                <>
                  <Loader2 size={12} className="animate-spin" /> 安装中…
                </>
              ) : (
                <>
                  <Download size={12} /> 一键安装 pwsh
                </>
              )}
            </button>
          )}
        </div>
      </div>

      <div className="mt-3.5 grid grid-cols-1 gap-2 sm:grid-cols-3">
        {PREF_OPTIONS.map((opt) => {
          const active = pref === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => void handleSelectPref(opt.value)}
              className="rounded-xl p-2.5 text-left transition"
              style={{
                backgroundColor: active ? 'var(--hh-accent-soft)' : 'var(--hh-well)',
                border: active ? '1px solid var(--hh-accent)' : '1px solid var(--hh-border)'
              }}
            >
              <div
                className="text-[12px] font-medium"
                style={{ color: active ? 'var(--hh-accent)' : 'var(--hh-fg)' }}
              >
                {opt.label}
              </div>
              <div className="mt-0.5 text-[11px] leading-snug" style={{ color: 'var(--hh-fg-muted)' }}>
                {opt.desc}
              </div>
            </button>
          );
        })}
      </div>

      {installing && lastLog && (
        <div
          className="hh-code-font mt-2.5 truncate rounded-lg px-2.5 py-1.5 text-[11px]"
          style={{ backgroundColor: 'var(--hh-well)', color: 'var(--hh-fg-muted)' }}
        >
          {lastLog}
        </div>
      )}

      {notice && (
        <div
          className="mt-2.5 flex items-start gap-1.5 rounded-xl px-3 py-2 text-[11.5px]"
          style={{
            backgroundColor:
              notice.ok === true
                ? 'rgba(16, 185, 129, 0.10)'
                : notice.ok === false
                  ? 'rgba(239, 68, 68, 0.10)'
                  : 'var(--hh-well)',
            color:
              notice.ok === true
                ? '#10b981'
                : notice.ok === false
                  ? 'var(--hh-danger)'
                  : 'var(--hh-fg-secondary)'
          }}
        >
          {notice.ok === true && <CheckCircle2 size={14} className="mt-0.5 shrink-0" />}
          <div className="min-w-0 flex-1">
            <span>{notice.text}</span>
            {notice.url && (
              <button
                type="button"
                onClick={() => void window.halfHarness.openExternalUrl(notice.url!)}
                className="ml-2 inline-flex items-center gap-0.5 underline"
                style={{ color: 'var(--hh-accent)' }}
              >
                官方下载页 <ExternalLink size={11} />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
