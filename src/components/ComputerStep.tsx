import { useEffect, useState } from 'react';
import { CircleCheck, CircleAlert, Sparkles, Loader2, OctagonX, ShieldCheck } from 'lucide-react';
import type { ActionMenu, ActionResult, LocalPreview, ComputerPermission } from '../../shared/computer';
import { useI18n } from '../i18n';
import { actionLabels } from './actionLabels';

export function ComputerStep({
  id,
  initialGoal,
  permission,
  menu: initialMenu,
  preview: initialPreview,
  close,
  restart
}: {
  id: string;
  initialGoal?: string;
  permission: ComputerPermission;
  menu?: ActionMenu | null;
  preview: LocalPreview;
  close: () => void;
  restart: () => void;
}) {
  const t = actionLabels[useI18n().locale];
  const api = window.halfHarness.computer;
  const [updatedMenu, setMenu] = useState<ActionMenu>();
  const menu = updatedMenu ?? initialMenu;
  const [preview, setPreview] = useState(initialPreview);
  const [round, setRound] = useState(1);
  const [count, setCount] = useState(1);
  const [result, setResult] = useState<ActionResult>();
  const nextRound = round + (result === 'paused' ? 1 : count);
  const pointer = permission === 'pointer';
  const foreground = permission === 'foreground';
  const scrolling = permission === 'scroll';
  const [refreshing, setRefreshing] = useState(false);
  async function continueTask() {
    if (refreshing) return;
    setRefreshing(true);
    const fresh = await api.next(id, round).catch(() => null);
    setRefreshing(false);
    if (!fresh) { setResult('blocked'); return; }
    setMenu(fresh.menu);
    setPreview(fresh.preview);
    setRound(nextRound);
    setResult(undefined);
    setSuggestion(undefined);
    setSeconds(3);
    choose(-1);
    setPhase('select');
  }
  const [index, setIndex] = useState(-1);
  const [goal, setGoal] = useState(initialGoal ?? '');
  const [text, setText] = useState('');
  const [suggestion, setSuggestion] = useState<number | null>();
  const [phase, setPhase] = useState<'select' | 'suggest' | 'review' | 'running'>('select');
  const [seconds, setSeconds] = useState(3);
  const [ready, setReady] = useState(false);
  const choice = menu?.controls[index];
  const running = phase === 'running';
  const reviewing = phase === 'review';
  const thinking = phase === 'suggest';
  useEffect(() => {
    if (!reviewing) return;
    // Don't let a double-click on Review also approve the action.
    const timer = setTimeout(() => setReady(true), 650);
    return () => clearTimeout(timer);
  }, [reviewing]);
  useEffect(() => {
    if (!running || result) return;
    const timer = setInterval(() => setSeconds((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(timer);
  }, [running, result]);

  function choose(i: number) {
    setCount(1);
    setIndex(i);
    setText('');
    setReady(false);
  }
  async function suggest() {
    setPhase('suggest');
    const next = await api.suggest(id, goal).catch(() => null);
    setSuggestion(next);
    choose(next ?? -1);
    setPhase('select');
  }
  async function execute() {
    if (!reviewing || !ready || !choice) return;
    setPhase('running');
    setResult(await api.execute(id, index, text, round, count).catch(() => 'uncertain' as const));
  }
  const error = menu === null || !!(result && result !== 'issued');
  const field =
    'w-full min-w-0 rounded-xl border border-[var(--hh-border-strong)] bg-[var(--hh-well)] px-3 py-2 text-[13px]';
  const primary = 'hh-btn-primary px-4 py-2';
  const secondary = 'hh-btn-secondary px-4 py-2';
  const muted = 'text-[12px] leading-5 text-[var(--hh-fg-muted)]';
  if (!menu || result)
    return (
      <div data-step={result ?? (error ? 'unsupported' : 'loading')} className="px-5 py-5">
        <div role="status" className="flex items-start gap-3 py-4 leading-6">
          {error ? (
            <CircleAlert size={20} className="shrink-0 text-amber-600" />
          ) : result ? (
            <CircleCheck size={20} className="shrink-0 text-[var(--hh-green)]" />
          ) : (
            <Loader2 size={18} className="animate-spin" />
          )}
          {result ? t[result] : error ? (pointer ? t.noButtons : t.unsupported) : t.preparing}
        </div>
        <div className="mt-3 flex justify-end gap-2">
          {(result === 'issued' || result === 'paused') && nextRound <= 8 && (
            <button data-next-step className={secondary} disabled={refreshing} onClick={continueTask}>
              {result === 'paused' ? t.resume : t.next} · {nextRound}/8
            </button>
          )}
          {(result || error) && (
            <button className={secondary} onClick={restart}>
              {t.again}
            </button>
          )}
          <button className={primary} onClick={close}>
            {result || error ? t.done : t.cancel}
          </button>
        </div>
      </div>
    );
  const label = (n: number) => {
    const c = menu.controls[n];
    if (foreground) {
      const key: Record<string,string> = {pageUp:'Page Up', pageDown:'Page Down', homeKey:'Home', endKey:'End'};
      return t[c.action] + (key[c.action] ? ' · ' + key[c.action] : '');
    }
    return (
      n +
      1 +
      ' · ' +
      t[c.action] +
      (c.label ? ' · ' + c.label : '') +
      ' (' +
      Math.round(c.x) +
      '%, ' +
      Math.round(c.y) +
      '%)'
    );
  };
  return (
    <div data-step={phase} className="space-y-3 px-5 pb-5 pt-3">
      <div className="flex items-center gap-3 text-[12px]">
        <span className="shrink-0 font-medium">{round}/8 · {menu.app}</span>
        <bdi className="ml-auto truncate text-[var(--hh-fg-muted)]" title={menu.title}>
          {menu.title}
        </bdi>
      </div>
      <div className="flex justify-center overflow-hidden rounded-xl border border-[var(--hh-border)] bg-[var(--hh-well)]">
        <div className="relative w-fit max-w-full">
          <img
            src={preview.image}
            alt={menu.title}
            className="block max-h-[29vh] max-w-full"
            draggable={false}
          />
          {choice && !foreground && (
            <div
              aria-hidden
              className="absolute grid h-4 w-4 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-white bg-[var(--hh-accent)] text-[9px] font-bold text-white shadow-lg"
              style={{
                left: 'clamp(12px,' + choice.x + '%,100% - 12px)',
                top: 'clamp(12px,' + choice.y + '%,100% - 12px)'
              }}
            >
              {index + 1}
            </div>
          )}
        </div>
      </div>
      {reviewing || running ? (
        <>
          {reviewing && <p className="leading-5">{pointer ? (choice?.action === 'hover' ? t.hoverWarning : t.buttonWarning) : foreground ? t.foregroundWarning : scrolling ? t.scopeScroll : t.warning}</p>}
          <div className="space-y-1 rounded-xl bg-[var(--hh-accent-soft)] p-3 text-[var(--hh-fg)]">
            <div className="break-all font-semibold">{label(index)}{scrolling && ' × ' + count}</div>
            {text && <bdi className="block whitespace-pre-wrap break-all font-mono">{text}</bdi>}
          </div>
          <div role="status" className="flex items-center gap-2">
            {running && (
              <>
                <Loader2 size={15} className="animate-spin" />
                {seconds ? seconds + ' ' + t.wait : t.running}
              </>
            )}
            {!running && <span>{t.stop}</span>}
            <kbd className="ml-auto rounded-md bg-[var(--hh-well)] px-2 py-1 text-xs">
              Ctrl + Alt + Shift + X
            </kbd>
          </div>
          <p className={muted}>{foreground || pointer ? t.foregroundHint : t.hint}</p>
        </>
      ) : (
        <>
          {foreground && <p className={muted}>{t.foregroundWarning}</p>}
          {pointer && <p className={muted}>{t.pointerHint}</p>}
          {!pointer && !foreground && suggestion === undefined && (
            <>
              <div className="flex items-center gap-2">
                <input
                  className={field}
                  placeholder={t.goal}
                  aria-label={t.goal}
                  value={goal}
                  maxLength={300}
                  disabled={thinking}
                  onChange={(e) => setGoal(e.target.value)}
                />
                <button
                  className={secondary + ' shrink-0'}
                  data-suggest
                  disabled={thinking || !goal.trim()}
                  onClick={suggest}
                >
                  {thinking ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                  {thinking ? t.thinking : t.suggest}
                </button>
              </div>
              <p className={muted}>
                {t.scope} <bdi className="break-all font-medium text-[var(--hh-fg)]">{preview.receiver}</bdi>
              </p>
            </>
          )}
          {suggestion !== undefined && (
            <p role="status" className="break-all text-[var(--hh-accent)]">
              {suggestion === null ? t.none : t.suggestion + ' · ' + label(suggestion)}
            </p>
          )}
          <select
            className={field}
            aria-label={t.choose}
            disabled={thinking}
            value={index}
            onChange={(e) => choose(Number(e.target.value))}
          >
            <option value={-1} disabled>
              {t.choose}
            </option>
            {menu.controls.map((c, i) => (
              <option key={i} value={i}>
                {label(i)}
              </option>
            ))}
          </select>
          {scrolling && choice && (
            <label className="flex items-center justify-between gap-3">
              {t.pages}
              <select className={field + ' !w-24'} value={count} disabled={thinking}
                onChange={e => setCount(Number(e.target.value))}>
                {[1,2,3].filter(n => round+n <= 9).map(n => <option key={n}>{n}</option>)}
              </select>
            </label>
          )}
          {choice?.action === 'type' && (
            <div className="space-y-1">
              <input
                className={field}
                aria-label={t.input}
                placeholder={t.input}
                maxLength={240}
                autoComplete="off"
                spellCheck={false}
                disabled={thinking}
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
              <p className={muted}>{t.local}</p>
            </div>
          )}
        </>
      )}
      <div className="flex items-center justify-end gap-2 pt-1">
        {running ? (
          <button
            className="flex items-center gap-2 rounded-full bg-red-600 px-5 py-2 font-medium text-white"
            onClick={close}
          >
            <OctagonX size={16} />
            {t.stop}
          </button>
        ) : (
          <>
            <button
              className={secondary}
              onClick={
                reviewing
                  ? () => {
                      setReady(false);
                      setPhase('select');
                    }
                  : close
              }
            >
              {reviewing ? t.change : t.cancel}
            </button>
            {reviewing ? (
              <button className={primary} disabled={!ready} onClick={execute}>
                <ShieldCheck size={15} />
                {scrolling ? t.allowScroll : t.approve}
              </button>
            ) : (
              <button
                className={primary}
                disabled={thinking || !choice || (choice.action === 'type' && !text.trim())}
                onClick={() => setPhase('review')}
              >
                {t.review}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
