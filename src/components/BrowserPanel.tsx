import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Code2,
  ExternalLink,
  Globe,
  MousePointerClick,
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
  getTitle?: () => string;
  getWebContentsId?: () => number;
  executeJavaScript?: <T = unknown>(code: string) => Promise<T>;
}

const ELEMENT_PICKER_SCRIPT = `(() => {
  return new Promise((resolve) => {
    if (window.__hhPickerCleanup) {
      window.__hhPickerCleanup();
    }
    const overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483647;border:2px solid #2670ec;background:rgba(38,112,236,0.14);border-radius:4px;transition:all 40ms ease;';
    document.documentElement.appendChild(overlay);
    let lastEl = null;
    const buildSelector = (el) => {
      if (!el || el === document.body) return 'body';
      if (el.id) return '#' + CSS.escape(el.id);
      const tag = el.tagName.toLowerCase();
      const cls = typeof el.className === 'string'
        ? el.className.trim().split(/\\s+/).filter(Boolean).slice(0, 2).map((c) => '.' + CSS.escape(c)).join('')
        : '';
      return tag + cls;
    };
    const cleanup = () => {
      overlay.remove();
      window.removeEventListener('mousemove', onMove, true);
      window.removeEventListener('click', onClick, true);
      window.removeEventListener('keydown', onKey, true);
      delete window.__hhPickerCleanup;
    };
    const onMove = (e) => {
      const el = document.elementFromPoint(e.clientX, e.clientY);
      if (!el || el === overlay) return;
      lastEl = el;
      const r = el.getBoundingClientRect();
      overlay.style.left = r.left + 'px';
      overlay.style.top = r.top + 'px';
      overlay.style.width = r.width + 'px';
      overlay.style.height = r.height + 'px';
    };
    const onClick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const el = lastEl || document.elementFromPoint(e.clientX, e.clientY);
      cleanup();
      if (!el) return resolve(null);
      resolve({
        tag: el.tagName.toLowerCase(),
        selector: buildSelector(el),
        text: (el.innerText || el.getAttribute('aria-label') || el.getAttribute('placeholder') || '').trim().slice(0, 240),
        href: el.getAttribute('href') || '',
        url: location.href,
        title: document.title || ''
      });
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        cleanup();
        resolve(null);
      }
    };
    window.__hhPickerCleanup = cleanup;
    window.addEventListener('mousemove', onMove, true);
    window.addEventListener('click', onClick, true);
    window.addEventListener('keydown', onKey, true);
  });
})()`;

export const BrowserPanel: React.FC<{
  url: string;
  active?: boolean;
  onUrlChange: (nextUrl: string) => void;
  onMetaChange?: (meta: { title?: string; favicon?: string; url?: string }) => void;
  onOpenNewTab?: (url: string) => void;
  onAttachScreenshotToChat?: (dataUrl: string, caption: string) => void;
  onSendReferenceToChat?: (text: string) => void;
  onOpenSettings: () => void;
}> = ({
  url,
  active = true,
  onUrlChange,
  onMetaChange,
  onOpenNewTab,
  onAttachScreenshotToChat,
  onSendReferenceToChat,
  onOpenSettings
}) => {
  const { t } = useI18n();
  const webviewRef = useRef<ElectronWebviewElement | null>(null);
  const mountedSrcRef = useRef<string>(url);
  const navigatedUrlRef = useRef<string>('');
  const domReadyRef = useRef(false);
  const [addressInput, setAddressInput] = useState(url);
  const [loading, setLoading] = useState(false);
  const [canBack, setCanBack] = useState(false);
  const [canForward, setCanForward] = useState(false);
  const [pickingElement, setPickingElement] = useState(false);
  const [capturing, setCapturing] = useState(false);

  if (!url) {
    mountedSrcRef.current = '';
    domReadyRef.current = false;
  } else if (!mountedSrcRef.current) {
    mountedSrcRef.current = url;
  }

  const syncActiveWebContents = () => {
    if (!active || !domReadyRef.current) return;
    try {
      const id = webviewRef.current?.getWebContentsId?.();
      if (typeof id === 'number' && id > 0) {
        void window.halfHarness.setActiveBrowserWebContents(id);
      }
    } catch {
      // ignore before dom-ready
    }
  };

  useEffect(() => {
    syncActiveWebContents();
  }, [active]);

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

    const onDomReady = () => {
      domReadyRef.current = true;
      syncActiveWebContents();
      syncNav();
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
        onMetaChange?.({ url: navUrl });
      }
      syncNav();
    };
    const onTitle = (e: Event) => {
      const title = (e as unknown as { title?: string }).title;
      if (title) onMetaChange?.({ title });
    };
    const onFavicon = (e: Event) => {
      const favicons = (e as unknown as { favicons?: string[] }).favicons;
      if (Array.isArray(favicons) && favicons[0]) {
        onMetaChange?.({ favicon: favicons[0] });
      }
    };
    const onNewWindow = (e: Event) => {
      const targetUrl = (e as unknown as { url?: string }).url;
      if (targetUrl && /^https?:\/\//i.test(targetUrl) && onOpenNewTab) {
        e.preventDefault();
        onOpenNewTab(targetUrl);
      }
    };

    wv.addEventListener('dom-ready', onDomReady);
    wv.addEventListener('did-start-loading', onStart);
    wv.addEventListener('did-stop-loading', onStop);
    wv.addEventListener('did-navigate', onNavigate);
    wv.addEventListener('did-navigate-in-page', onNavigate);
    wv.addEventListener('page-title-updated', onTitle);
    wv.addEventListener('page-favicon-updated', onFavicon);
    wv.addEventListener('new-window', onNewWindow);
    return () => {
      wv.removeEventListener('dom-ready', onDomReady);
      wv.removeEventListener('did-start-loading', onStart);
      wv.removeEventListener('did-stop-loading', onStop);
      wv.removeEventListener('did-navigate', onNavigate);
      wv.removeEventListener('did-navigate-in-page', onNavigate);
      wv.removeEventListener('page-title-updated', onTitle);
      wv.removeEventListener('page-favicon-updated', onFavicon);
      wv.removeEventListener('new-window', onNewWindow);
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

  const handleCaptureScreenshot = async () => {
    if (!onAttachScreenshotToChat || capturing) return;
    setCapturing(true);
    try {
      syncActiveWebContents();
      const res = await window.halfHarness.captureBrowserDataUrl();
      if (res.ok && res.dataUrl) {
        const caption = res.title ? `${res.title} (${res.url || url})` : res.url || url;
        onAttachScreenshotToChat(res.dataUrl, caption);
      }
    } finally {
      setCapturing(false);
    }
  };

  const handlePickElement = async () => {
    const wv = webviewRef.current;
    if (!wv?.executeJavaScript || !onSendReferenceToChat) return;
    if (pickingElement) {
      setPickingElement(false);
      await wv.executeJavaScript('window.__hhPickerCleanup?.()').catch(() => undefined);
      return;
    }
    setPickingElement(true);
    try {
      const picked = await wv.executeJavaScript<{
        tag: string;
        selector: string;
        text: string;
        href: string;
        url: string;
        title: string;
      } | null>(ELEMENT_PICKER_SCRIPT);
      if (picked) {
        const lines = [
          `[网页元素引用] ${picked.title || picked.url}`,
          `- URL: ${picked.url}`,
          `- Selector: \`${picked.selector}\` (\`<${picked.tag}>\`)`,
          picked.text ? `- Text: ${picked.text}` : '',
          picked.href ? `- Href: ${picked.href}` : ''
        ].filter(Boolean);
        onSendReferenceToChat(lines.join('\n'));
      }
    } catch {
      // ignore if navigation happened during pick
    } finally {
      setPickingElement(false);
    }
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
            {onSendReferenceToChat && (
              <button
                type="button"
                title={pickingElement ? '点击取消元素拾取（Esc）' : '拾取页面元素并引用到对话'}
                onClick={() => void handlePickElement()}
                className="hh-btn-icon !h-7 !w-7"
                style={
                  pickingElement
                    ? { backgroundColor: 'var(--hh-accent-soft)', color: 'var(--hh-accent)' }
                    : undefined
                }
              >
                <MousePointerClick className="h-3.5 w-3.5" />
              </button>
            )}
            {onAttachScreenshotToChat && (
              <button
                type="button"
                disabled={capturing}
                title="截取当前网页并添加到对话输入框"
                onClick={() => void handleCaptureScreenshot()}
                className="hh-btn-icon !h-7 !w-7 disabled:opacity-40"
              >
                <Camera className="h-3.5 w-3.5" />
              </button>
            )}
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
