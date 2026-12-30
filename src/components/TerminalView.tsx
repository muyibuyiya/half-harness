import React, { useEffect, useRef } from 'react';
import { FitAddon } from '@xterm/addon-fit';
import { Terminal } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import type { TerminalChunk } from './RightDrawer';

export const TerminalView: React.FC<{
  chunks: TerminalChunk[];
  clearNonce: number;
  active: boolean;
}> = ({ chunks, clearNonce, active }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const writtenIdRef = useRef<number>(0);

  // Initialize xterm.js once per mount
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const term = new Terminal({
      cursorBlink: true,
      cursorStyle: 'bar',
      fontFamily: "'Google Sans Code', 'JetBrains Mono', 'Cascadia Code', 'Fira Code', Consolas, monospace",
      fontSize: 12.5,
      lineHeight: 1.35,
      scrollback: 4000,
      allowProposedApi: true,
      theme: {
        background: '#121318',
        foreground: '#e4e4e7',
        cursor: '#60a5fa',
        cursorAccent: '#121318',
        selectionBackground: 'rgba(96, 165, 250, 0.30)',
        black: '#18181b',
        red: '#f87171',
        green: '#4ade80',
        yellow: '#fbbf24',
        blue: '#60a5fa',
        magenta: '#c084fc',
        cyan: '#22d3ee',
        white: '#e4e4e7',
        brightBlack: '#71717a',
        brightRed: '#fca5a5',
        brightGreen: '#86efac',
        brightYellow: '#fde047',
        brightBlue: '#93c5fd',
        brightMagenta: '#d8b4fe',
        brightCyan: '#67e8f9',
        brightWhite: '#ffffff'
      }
    });

    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(el);
    termRef.current = term;
    fitRef.current = fit;

    // Replay existing buffered logs on mount
    for (const c of chunks) {
      term.write(c.text);
      writtenIdRef.current = Math.max(writtenIdRef.current, c.id);
    }

    const doFit = () => {
      try {
        fit.fit();
        if (term.cols > 0 && term.rows > 0) {
          void window.halfHarness.resizeTerminal(term.cols, term.rows);
        }
      } catch {
        // ignore layout race when hidden
      }
    };

    const rafId = requestAnimationFrame(doFit);

    // Handle Ctrl+C copy when text is selected, otherwise send SIGINT (\x03), and Ctrl+V paste
    term.attachCustomKeyEventHandler((ev) => {
      if (ev.type !== 'keydown') return true;
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'c' && term.hasSelection()) {
        const sel = term.getSelection();
        if (sel) void navigator.clipboard.writeText(sel);
        term.clearSelection();
        return false;
      }
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'v') {
        void navigator.clipboard.readText().then((txt) => {
          if (txt) void window.halfHarness.writeTerminalRaw(txt);
        });
        return false;
      }
      return true;
    });

    const dataSub = term.onData((data) => {
      void window.halfHarness.writeTerminalRaw(data);
    });

    const observer = new ResizeObserver(() => {
      doFit();
    });
    observer.observe(el);

    return () => {
      cancelAnimationFrame(rafId);
      dataSub.dispose();
      observer.disconnect();
      term.dispose();
      termRef.current = null;
      fitRef.current = null;
      writtenIdRef.current = 0;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Stream newly arrived chunks incrementally into xterm
  useEffect(() => {
    const term = termRef.current;
    if (!term) return;
    if (chunks.length === 0) {
      writtenIdRef.current = 0;
      return;
    }
    for (const c of chunks) {
      if (c.id > writtenIdRef.current) {
        term.write(c.text);
        writtenIdRef.current = c.id;
      }
    }
  }, [chunks]);

  // Clear xterm screen when user clicks Clear
  useEffect(() => {
    if (clearNonce > 0) {
      termRef.current?.clear();
      writtenIdRef.current = 0;
    }
  }, [clearNonce]);

  // Re-fit & focus when Terminal tab becomes active
  useEffect(() => {
    if (!active) return;
    const t = setTimeout(() => {
      try {
        fitRef.current?.fit();
        const term = termRef.current;
        if (term && term.cols > 0 && term.rows > 0) {
          void window.halfHarness.resizeTerminal(term.cols, term.rows);
          term.focus();
        }
      } catch {
        // ignore
      }
    }, 30);
    return () => clearTimeout(t);
  }, [active]);

  return (
    <div
      ref={containerRef}
      onClick={() => termRef.current?.focus()}
      className="min-h-0 flex-1 overflow-hidden rounded-xl p-2"
      style={{
        backgroundColor: '#121318',
        border: '1px solid var(--hh-border)'
      }}
    />
  );
};
