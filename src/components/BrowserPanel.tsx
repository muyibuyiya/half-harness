import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Code2,
  ExternalLink,
  Globe,
  RotateCw,
  Settings,
  X
} from 'lucide-react';
import { useI18n } from '../i18n';

interface ElectronWebviewElement extends HTMLElement {
  src: string;
  loadURL?: (url: string) => Promise<void>;
  goBack?: () => void;
  goForward?: () => void;
  reload?: () => void;
  stop?: () => void;
  canGoBack?: () => boolean;
  canGoForward?: () => boolean;
  openDevTools?: () => void;
  getURL?: () => string;
}

export const BrowserPanel: React.FC<{
  url: string;
  onUrlChange: (nextUrl: string) => void;
  onOpenSettings: () => void;
}> = ({ url, onUrlChange, onOpenSettings }) => {
  const { t } = useI18n();
  const webviewRef = useRef<ElectronWebviewElement | null>(null);
  const mountedSrcRef = useRef<string>(url);
  const navigatedUrlRef = useRef<string>('');
  const [addressInput, setAddressInput] = useState(url);
  const [loading, setLoading] = useState(false);
  const [canBack, setCanBack] = useState(false);
  const [canForward, setCanForward] = useState(false);

  if (!url) {
    mountedSrcRef.current = '';
  } else if (!mountedSrcRef.current) {
    mountedSrcRef.current = url;
  }

  useEffect(() => {
    setAddressInput(url);
    if (!url) {
      navigatedUrlRef.current = '';
      return;
    }
    const wv = webviewRef.current;
    if (!wv) return;
    if (navigatedUrlRef.current === url) return;
    let currentUrl = '';
    try {
      currentUrl = wv.getURL?.() || '';
    } catch {
      // ignore before dom-ready
    }
    if (currentUrl && currentUrl === url) return;
    navigatedUrlRef.current = url;
    try {
      void wv.loadURL?.(url)?.catch(() => {
        // Ignore ERR_ABORTED from immediate redirects or superseded navigations
      });
    } catch {
      // ignore if webview is not yet attached
    }
  }, [url]);

  useEffect(() => {
    const wv = webviewRef.current;
    if (!wv) return;

    const syncNav = () => {
      try {
        setCanBack(Boolean(wv.canGoBack?.()));
        setCanForward(Boolean(wv.canGoForward?.()));
        const cur = wv.getURL?.();
        if (cur && cur !== 'about:blank') {
          setAddressInput(cur);
        }
      } catch {
        // ignore before dom-ready
      }
    };

    const onStart = () => setLoading(true);
    const onStop = () => {
      setLoading(false);
      syncNav();
    };
    const onNavigate = (e: Event) => {
      const navUrl = (e as unknown as { url?: string }).url;
      if (navUrl && navUrl !== 'about:blank') {
        navigatedUrlRef.current = navUrl;
        setAddressInput(navUrl);
        onUrlChange(navUrl);
      }
      syncNav();
    };

    wv.addEventListener('did-start-loading', onStart);
    wv.addEventListener('did-stop-loading', onStop);
    wv.addEventListener('did-navigate', onNavigate);
    wv.addEventListener('did-navigate-in-page', onNavigate);
    return () => {
      wv.removeEventListener('did-start-loading', onStart);
      wv.removeEventListener('did-stop-loading', onStop);
      wv.removeEventListener('did-navigate', onNavigate);
      wv.removeEventListener('did-navigate-in-page', onNavigate);
    };
  }, [url ? 'mounted' : 'empty']);

  const navigateTo = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    const normalized = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : /^(localhost|127\.0\.0\.1)(:|\/|$)/i.test(trimmed)
        ? `http://${trimmed}`
        : `https://${trimmed}`;
    setAddressInput(normalized);
    onUrlChange(normalized);
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Compact Browser Navigation Bar */}
      <div
        className="flex shrink-0 items-center gap-1 px-2 py-1.5"
        style={{ borderBottom: '1px solid var(--hh-divider)' }}
      >
        <button
          type="button"
          disabled={!canBack}
          title={t('browser.back')}
          onClick={() => webviewRef.current?.goBack?.()}
          className="hh-btn-icon !h-7 !w-7 disabled:opacity-30"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          disabled={!canForward}
          title={t('browser.forward')}
          onClick={() => webviewRef.current?.goForward?.()}
          className="hh-btn-icon !h-7 !w-7 disabled:opacity-30"
        >
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title={t('browser.reload')}
          onClick={() =>
            loading ? webviewRef.current?.stop?.() : webviewRef.current?.reload?.()
          }
          className="hh-btn-icon !h-7 !w-7"
        >
          {loading ? <X className="h-3.5 w-3.5" /> : <RotateCw className="h-3.5 w-3.5" />}
        </button>

        <form
          className="min-w-0 flex-1"
          onSubmit={(e) => {
            e.preventDefault();
            navigateTo(addressInput);
          }}
        >
          <input
            value={addressInput}
            onChange={(e) => setAddressInput(e.target.value)}
            placeholder={t('browser.placeholder')}
            className="hh-code-font w-full rounded-full px-3 py-1 text-[11.5px] outline-none"
            style={{
              backgroundColor: 'var(--hh-well)',
              border: '1px solid var(--hh-border)',
              color: 'var(--hh-fg)'
            }}
          />
        </form>

        {url && (
          <>
            <button
              type="button"
              title={t('browser.devtools')}
              onClick={() => webviewRef.current?.openDevTools?.()}
              className="hh-btn-icon !h-7 !w-7"
            >
              <Code2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title={t('browser.openExternal')}
              onClick={() => void window.halfHarness.openExternalUrl(url)}
              className="hh-btn-icon !h-7 !w-7"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </button>
          </>
        )}
        <button
          type="button"
          title={t('browser.settings')}
          onClick={onOpenSettings}
          className="hh-btn-icon !h-7 !w-7"
        >
          <Settings className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Embedded Chromium Webview Surface */}
      <div className="relative min-h-0 flex-1" style={{ backgroundColor: 'var(--hh-well)' }}>
        {url ? (
          React.createElement('webview', {
            ref: webviewRef,
            src: mountedSrcRef.current || url,
            partition: 'persist:hh-browser',
            allowpopups: 'true',
            style: { width: '100%', height: '100%', display: 'flex', border: 'none' }
          })
        ) : (
          <div className="flex h-full flex-col items-center justify-center p-6 text-center">
            <div
              className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl"
              style={{
                backgroundColor: 'var(--hh-card)',
                border: '1px solid var(--hh-border)'
              }}
            >
              <Globe className="h-6 w-6 opacity-65" style={{ color: 'var(--hh-accent)' }} />
            </div>
            <div className="text-[14px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
              {t('browser.emptyTitle')}
            </div>
            <p className="mt-1 max-w-xs text-[12px] leading-5" style={{ color: 'var(--hh-fg-muted)' }}>
              {t('browser.emptyDesc')}
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-1.5">
              {['http://localhost:5173', 'http://localhost:3000', 'https://github.com'].map(
                (preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => navigateTo(preset)}
                    className="hh-code-font hh-btn-secondary px-2.5 py-1 text-[11px]"
                  >
                    {preset.replace(/^https?:\/\//, '')}
                  </button>
                )
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
