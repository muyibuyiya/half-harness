import React, { useEffect, useMemo, useRef } from 'react';
import type { PluginPanelDescriptor } from '../types';

/**
 * Renders a plugin's custom HTML/JS UI inside a sandboxed iframe while automatically
 * injecting Half Harness live theme CSS variables (Light/Dark/Frosted/Liquid)
 * and the `window.halfHarnessPlugin` bridge SDK (callTool, sendToChat, toast, state).
 */
export const PluginPanelFrame: React.FC<{
  panel: PluginPanelDescriptor;
  themeNonce: string;
  onSendToChat: (text: string) => void;
  onToast: (msg: string) => void;
}> = ({ panel, themeNonce, onSendToChat, onToast }) => {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const srcDoc = useMemo(() => {
    // Capture current CSS custom properties from the host document so plugins match all 4 themes
    const cs = getComputedStyle(document.documentElement);
    const vars = [
      '--hh-bg',
      '--hh-sheet',
      '--hh-card',
      '--hh-well',
      '--hh-muted',
      '--hh-fg',
      '--hh-fg-secondary',
      '--hh-fg-muted',
      '--hh-fg-subtle',
      '--hh-border',
      '--hh-border-strong',
      '--hh-divider',
      '--hh-accent',
      '--hh-accent-fg',
      '--hh-accent-soft',
      '--hh-green',
      '--hh-green-bg',
      '--hh-red',
      '--hh-red-bg',
      '--hh-amber',
      '--hh-amber-bg'
    ];
    const cssVarLines = vars
      .map((v) => `  ${v}: ${cs.getPropertyValue(v).trim() || 'inherit'};`)
      .join('\n');

    const storageKey = `hh-plugin-state:${panel.pluginId}:${panel.id}`;
    const initialStateRaw = (() => {
      try {
        return localStorage.getItem(storageKey) || 'null';
      } catch {
        return 'null';
      }
    })();

    const sdkScript = `
<style>
:root {
${cssVarLines}
}
* { box-sizing: border-box; }
body {
  margin: 0;
  padding: 12px;
  font-family: -apple-system, BlinkMacSystemFont, "MiSans", "Segoe UI", sans-serif;
  background: transparent;
  color: var(--hh-fg);
  font-size: 13px;
  line-height: 1.5;
}
button, input, textarea, select {
  font-family: inherit;
  color: var(--hh-fg);
}
</style>
<script>
(function() {
  let reqSeq = 1;
  const pending = new Map();
  let cachedState = ${initialStateRaw};

  window.addEventListener('message', function(ev) {
    const data = ev.data;
    if (!data || data.__hhPluginReply !== true) return;
    const entry = pending.get(data.reqId);
    if (!entry) return;
    pending.delete(data.reqId);
    if (data.ok) entry.resolve(data.result);
    else entry.reject(new Error(data.error || 'Plugin bridge error'));
  });

  window.halfHarnessPlugin = {
    panelId: ${JSON.stringify(panel.id)},
    pluginId: ${JSON.stringify(panel.pluginId)},
    callTool: function(name, args) {
      return new Promise(function(resolve, reject) {
        const reqId = reqSeq++;
        pending.set(reqId, { resolve: resolve, reject: reject });
        window.parent.postMessage({
          __hhPluginMsg: true,
          panelId: ${JSON.stringify(panel.id)},
          pluginId: ${JSON.stringify(panel.pluginId)},
          reqId: reqId,
          type: 'callTool',
          name: name,
          args: args || {}
        }, '*');
      });
    },
    sendToChat: function(text) {
      window.parent.postMessage({
        __hhPluginMsg: true,
        panelId: ${JSON.stringify(panel.id)},
        pluginId: ${JSON.stringify(panel.pluginId)},
        type: 'sendToChat',
        text: String(text || '')
      }, '*');
    },
    toast: function(message) {
      window.parent.postMessage({
        __hhPluginMsg: true,
        panelId: ${JSON.stringify(panel.id)},
        pluginId: ${JSON.stringify(panel.pluginId)},
        type: 'toast',
        message: String(message || '')
      }, '*');
    },
    getState: function() {
      return cachedState;
    },
    setState: function(next) {
      cachedState = next;
      window.parent.postMessage({
        __hhPluginMsg: true,
        panelId: ${JSON.stringify(panel.id)},
        pluginId: ${JSON.stringify(panel.pluginId)},
        type: 'setState',
        storageKey: ${JSON.stringify(storageKey)},
        state: next
      }, '*');
    }
  };
})();
</script>`;

    const raw = panel.html || '<div>Empty plugin panel</div>';
    if (/<head[^>]*>/i.test(raw)) {
      return raw.replace(/<head[^>]*>/i, (m) => `${m}\n${sdkScript}`);
    }
    return `<!doctype html><html><head><meta charset="utf-8" />${sdkScript}</head><body>${raw}</body></html>`;
  }, [panel.html, panel.id, panel.pluginId, themeNonce]);

  useEffect(() => {
    const onMessage = async (ev: MessageEvent) => {
      if (!iframeRef.current || ev.source !== iframeRef.current.contentWindow) return;
      const msg = ev.data as Record<string, unknown> | null;
      if (!msg || msg.__hhPluginMsg !== true) return;

      const reply = (reqId: unknown, ok: boolean, result?: unknown, error?: string) => {
        iframeRef.current?.contentWindow?.postMessage(
          { __hhPluginReply: true, reqId, ok, result, error },
          '*'
        );
      };

      if (msg.type === 'sendToChat' && typeof msg.text === 'string') {
        onSendToChat(msg.text);
        return;
      }
      if (msg.type === 'toast' && typeof msg.message === 'string') {
        onToast(msg.message);
        return;
      }
      if (msg.type === 'setState' && typeof msg.storageKey === 'string') {
        try {
          localStorage.setItem(msg.storageKey, JSON.stringify(msg.state ?? null));
        } catch {
          // ignore storage quota
        }
        return;
      }
      if (msg.type === 'callTool' && typeof msg.name === 'string') {
        try {
          const res = await window.halfHarness.invokePluginTool(
            String(msg.pluginId ?? panel.pluginId),
            msg.name,
            (msg.args && typeof msg.args === 'object' ? msg.args : {}) as Record<string, unknown>
          );
          if (res.ok) reply(msg.reqId, true, res.output);
          else reply(msg.reqId, false, undefined, res.error);
        } catch (err) {
          reply(msg.reqId, false, undefined, err instanceof Error ? err.message : String(err));
        }
      }
    };

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [onSendToChat, onToast, panel.pluginId]);

  return (
    <iframe
      ref={iframeRef}
      title={panel.title}
      sandbox="allow-scripts allow-forms"
      srcDoc={srcDoc}
      className="h-full w-full flex-1 border-0 bg-transparent"
    />
  );
};
