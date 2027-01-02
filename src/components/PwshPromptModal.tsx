import React, { useEffect, useState } from 'react';
import { CheckCircle2, Download, ExternalLink, Loader2, RefreshCw, Terminal, X } from 'lucide-react';
import type { WindowsShellStatus } from '../types';

interface PwshPromptModalProps {
  initialStatus: WindowsShellStatus;
  onDismissOnce: () => void;
  onDismissForever: () => void;
  onInstalled: (status: WindowsShellStatus) => void;
}

export const PwshPromptModal: React.FC<PwshPromptModalProps> = ({
  initialStatus,
  onDismissOnce,
  onDismissForever,
  onInstalled
}) => {
  const [status, setStatus] = useState<WindowsShellStatus>(initialStatus);
  const [installing, setInstalling] = useState(false);
  const [logs, setLogs] = useState<string[]>([]);
  const [resultMsg, setResultMsg] = useState<string | null>(null);
  const [resultOk, setResultOk] = useState<boolean | null>(null);
  const [fallbackUrl, setFallbackUrl] = useState<string | null>(null);

  useEffect(() => {
    const off = window.halfHarness.onPwshInstallLog((line) => {
      setLogs((prev) => [...prev.slice(-14), line]);
    });
    return off;
  }, []);

  const handleInstall = async () => {
    if (installing) return;
    if (!status.wingetAvailable) {
      void window.halfHarness.openExternalUrl('https://github.com/PowerShell/PowerShell/releases/latest');
      setResultMsg('已打开微软 PowerShell 7 官方发布页，安装完成后可点击下方「重新检测」。');
      setResultOk(null);
      return;
    }
    setInstalling(true);
    setLogs([]);
    setResultMsg(null);
    setResultOk(null);
    setFallbackUrl(null);
    try {
      const res = await window.halfHarness.installPwsh();
      setStatus(res.status);
      setResultOk(res.ok);
      setResultMsg(res.message);
      if (res.fallbackUrl) setFallbackUrl(res.fallbackUrl);
      if (res.ok) {
        onInstalled(res.status);
      }
    } catch (err) {
      setResultOk(false);
      setResultMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setInstalling(false);
    }
  };

  const handleRedetect = async () => {
    const next = await window.halfHarness.getShellStatus();
    setStatus(next);
    if (next.pwshInstalled) {
      setResultOk(true);
      setResultMsg(`已检测到 PowerShell 7（${next.pwshPath}），新命令与终端将自动使用 pwsh。`);
      onInstalled(next);
    } else {
      setResultOk(false);
      setResultMsg('暂未检测到 pwsh.exe，请确认已完成安装后再重试。');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(15, 23, 42, 0.42)', backdropFilter: 'blur(4px)' }}
    >
      <div
        className="w-full max-w-[460px] overflow-hidden rounded-2xl shadow-2xl"
        style={{
          backgroundColor: 'var(--hh-card)',
          border: '1px solid var(--hh-border-strong)'
        }}
      >
        <div
          className="flex items-center justify-between px-5 py-4"
          style={{ borderBottom: '1px solid var(--hh-divider)' }}
        >
          <div className="flex items-center gap-2.5">
            <div
              className="flex h-8 w-8 items-center justify-center rounded-xl"
              style={{ backgroundColor: 'var(--hh-accent-soft)', color: 'var(--hh-accent)' }}
            >
              <Terminal size={16} />
            </div>
            <div>
              <h3 className="text-[14.5px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
                推荐安装 PowerShell 7（pwsh）
              </h3>
              <p className="text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
                检测到当前系统仅安装了旧版 Windows PowerShell 5.1
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={installing}
            onClick={onDismissOnce}
            className="rounded-lg p-1.5 transition hover:opacity-80 disabled:opacity-40"
            style={{ color: 'var(--hh-fg-muted)' }}
            title="暂不安装"
          >
            <X size={16} />
          </button>
        </div>

        <div className="space-y-3.5 px-5 py-4 text-[12.5px]" style={{ color: 'var(--hh-fg-secondary)' }}>
          <p className="leading-relaxed">
            Half Harness 已支持现代跨平台的 <code className="hh-code-font">PowerShell 7 (pwsh)</code>，安装后可同时提升内置终端与 AI 命令执行体验：
          </p>
          <ul className="space-y-1.5 text-[12px]">
            <li className="flex items-start gap-2">
              <span style={{ color: 'var(--hh-accent)' }}>•</span>
              <span>
                原生支持 <code className="hh-code-font">&amp;&amp;</code> / <code className="hh-code-font">||</code> 链式命令，大幅降低 AI 执行命令时的语法报错率
              </span>
            </li>
            <li className="flex items-start gap-2">
              <span style={{ color: 'var(--hh-accent)' }}>•</span>
              <span>默认全链路 UTF-8 编码，彻底告别中文管道与脚本输出乱码</span>
            </li>
            <li className="flex items-start gap-2">
              <span style={{ color: 'var(--hh-accent)' }}>•</span>
              <span>与系统自带 PowerShell 5.1 共存互不影响，随时可在「设置 → 运行环境」切换回 5.1</span>
            </li>
          </ul>

          {status.wingetAvailable && !status.pwshInstalled && (
            <div
              className="rounded-xl px-3 py-2 text-[11.5px]"
              style={{
                backgroundColor: 'var(--hh-well)',
                color: 'var(--hh-fg-muted)',
                border: '1px solid var(--hh-border)'
              }}
            >
              将通过系统内置 <code className="hh-code-font">winget</code> 安装微软官方 <code className="hh-code-font">Microsoft.PowerShell</code>，过程中可能弹出一次 UAC 管理员授权确认。
            </div>
          )}

          {logs.length > 0 && (
            <div
              className="hh-code-font max-h-28 overflow-y-auto rounded-xl p-2.5 text-[11px] leading-relaxed"
              style={{
                backgroundColor: 'var(--hh-well)',
                color: 'var(--hh-fg-secondary)',
                border: '1px solid var(--hh-border)'
              }}
            >
              {logs.map((line, i) => (
                <div key={i} className="truncate">
                  {line}
                </div>
              ))}
            </div>
          )}

          {resultMsg && (
            <div
              className="flex items-start gap-2 rounded-xl px-3 py-2 text-[12px]"
              style={{
                backgroundColor:
                  resultOk === true
                    ? 'rgba(16, 185, 129, 0.10)'
                    : resultOk === false
                      ? 'rgba(239, 68, 68, 0.10)'
                      : 'var(--hh-well)',
                color:
                  resultOk === true
                    ? '#10b981'
                    : resultOk === false
                      ? 'var(--hh-danger)'
                      : 'var(--hh-fg-secondary)',
                border: '1px solid var(--hh-border)'
              }}
            >
              {resultOk === true && <CheckCircle2 size={15} className="mt-0.5 shrink-0" />}
              <div className="min-w-0 flex-1 space-y-1">
                <div>{resultMsg}</div>
                {fallbackUrl && (
                  <button
                    type="button"
                    onClick={() => void window.halfHarness.openExternalUrl(fallbackUrl)}
                    className="inline-flex items-center gap-1 text-[11.5px] font-medium underline"
                    style={{ color: 'var(--hh-accent)' }}
                  >
                    打开微软官方下载页 <ExternalLink size={11} />
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        <div
          className="flex items-center justify-between gap-2 px-5 py-3.5"
          style={{ borderTop: '1px solid var(--hh-divider)', backgroundColor: 'var(--hh-well)' }}
        >
          <button
            type="button"
            disabled={installing}
            onClick={onDismissForever}
            className="rounded-lg px-2.5 py-1.5 text-[12px] transition hover:opacity-80 disabled:opacity-40"
            style={{ color: 'var(--hh-fg-muted)' }}
          >
            不再提示
          </button>

          <div className="flex items-center gap-2">
            {status.pwshInstalled ? (
              <button
                type="button"
                onClick={onDismissOnce}
                className="rounded-xl px-4 py-1.5 text-[12.5px] font-medium transition"
                style={{ backgroundColor: 'var(--hh-accent)', color: '#ffffff' }}
              >
                完成
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={installing}
                  onClick={onDismissOnce}
                  className="rounded-xl px-3 py-1.5 text-[12px] font-medium transition disabled:opacity-40"
                  style={{
                    backgroundColor: 'var(--hh-card)',
                    color: 'var(--hh-fg-secondary)',
                    border: '1px solid var(--hh-border-strong)'
                  }}
                >
                  暂不安装
                </button>
                {!status.wingetAvailable && (
                  <button
                    type="button"
                    disabled={installing}
                    onClick={() => void handleRedetect()}
                    className="inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-[12px] font-medium transition disabled:opacity-40"
                    style={{
                      backgroundColor: 'var(--hh-card)',
                      color: 'var(--hh-fg)',
                      border: '1px solid var(--hh-border-strong)'
                    }}
                  >
                    <RefreshCw size={12} /> 重新检测
                  </button>
                )}
                <button
                  type="button"
                  disabled={installing}
                  onClick={() => void handleInstall()}
                  className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-[12.5px] font-medium transition disabled:opacity-60"
                  style={{ backgroundColor: 'var(--hh-accent)', color: '#ffffff' }}
                >
                  {installing ? (
                    <>
                      <Loader2 size={13} className="animate-spin" /> 正在安装…
                    </>
                  ) : status.wingetAvailable ? (
                    <>
                      <Download size={13} /> 一键安装 PowerShell 7
                    </>
                  ) : (
                    <>
                      <ExternalLink size={13} /> 前往官方下载
                    </>
                  )}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
