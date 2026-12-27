import { useEffect, useRef, useState } from 'react';
import {
  AppWindow,
  Check,
  Compass,
  Eye,
  Loader2,
  Monitor,
  Play,
  RefreshCw,
  X,
  ZoomIn,
  ZoomOut
} from 'lucide-react';
import { assistantRoute } from '../../shared/assistantModels';
import type { ComputerMode, LocalPreview, ObservationSource, SourceKind } from '../../shared/computer';
import { useI18n } from '../i18n';
import type { HarnessConfig, PaneState } from '../types';
import { ComputerStep } from './ComputerStep';
import { actionLabels } from './actionLabels';
import type { ActionMenu, ComputerPermission } from '../../shared/computer';
import { computerLabels } from './computerLabels';
import { HalfSkyIcon } from './HalfSkyIcon';

type Stage = 'action' | 'list' | 'loading' | 'capturing' | 'preview' | 'sending' | 'review' | 'error';

const modeCopy = {
  'zh-CN': {
    observe: '观察',
    guide: '指引',
    execute: '执行',
    advanced: '高级控制模式',
    subtitle: '桌面操控'
  },
  'zh-TW': {
    observe: '觀察',
    guide: '指引',
    execute: '執行',
    advanced: '進階控制模式',
    subtitle: '桌面操控'
  },
  'en-US': {
    observe: 'Observe',
    guide: 'Guide',
    execute: 'Execute',
    advanced: 'Advanced control mode',
    subtitle: 'Computer Use'
  },
  'ja-JP': {
    observe: '観察',
    guide: 'ガイド',
    execute: '実行',
    advanced: '詳細制御モード',
    subtitle: 'デスクトップ操作'
  }
} as const;

export default function ComputerDialog({
  config,
  cid,
  pane,
  panes,
  selectPane,
  proposal,
  close,
  settings,
  insert
}: {
  config: HarnessConfig;
  cid: string | null;
  pane: PaneState;
  panes: PaneState[];
  proposal?: import('../../shared/computer').ComputerProposal;
  selectPane: (id: string) => void;
  close: () => void;
  settings: () => void;
  insert: (text: string) => void;
}) {
  const { locale } = useI18n();
  const t = computerLabels[locale];
  const api = window.halfHarness.computer;
  const route = assistantRoute(config, 'vision');
  const modal = useRef<HTMLDialogElement>(null);
  const current = useRef('');
  const labels = actionLabels[locale];
  const mc = modeCopy[locale];
  const [mode, setMode] = useState<ComputerMode>('guide');
  const [permission, setPermission] = useState<ComputerPermission>('step');
  const [kind, setKind] = useState<SourceKind>('window');
  const [sources, setSources] = useState<ObservationSource[]>([]);
  const [token, select] = useState('');
  const [menu, setMenu] = useState<ActionMenu | null>();
  const [preview, setPreview] = useState<LocalPreview>();
  const [zoom, setZoom] = useState(false);
  const [description, edit] = useState('');
  const [stage, setStage] = useState<Stage>('loading');
  const [error, setError] = useState('');
  const picking = stage === 'list' || stage === 'loading';
  const busy = stage === 'sending' || stage === 'capturing';
  const SourceIcon = kind === 'window' ? AppWindow : Monitor;

  function stop() {
    const id = current.current;
    current.current = '';
    if (id) api.stop(id);
  }
  async function load(next: SourceKind, access = permission) {
    stop();
    if (!route) return;
    const id = (current.current = crypto.randomUUID());
    setZoom(false);
    setStage('loading');
    setKind(next);
    setPreview(undefined);
    setSources([]);
    select('');
    setError('');
    const result = await api
      .list(id, next, {
        cid,
        permission: next === 'screen' ? 'observe' : access,
        paneId: pane.id,
        vision: { endpointId: route.endpoint.id, model: route.model }
      }, proposal?.id)
      .catch(() => null);
    if (current.current !== id) return;
    if (!result) setError(t.failed);
    setSources(result ?? []);
    setStage('list');
  }
  useEffect(() => {
    const dialog = modal.current!;
    dialog.showModal();
    const unsubscribe = api.onStop((id) => {
      if (current.current === id) {
        current.current = '';
        close();
      }
    });
    void load('window');
    return () => {
      unsubscribe();
      stop();
      dialog.close();
    };
  }, []);

  async function capture() {
    const id = current.current;
    if (!id || !token || !picking) return;
    setStage('capturing');
    setSources([]);
    const result = await api.preview(id, token).catch(() => null);
    if (id !== current.current) return;
    if (!result) {
      setError(t.failed);
      setStage('error');
      return;
    }
    setPreview(result);
    setStage('preview');
  }
  async function prepareAction() {
    const id = current.current;
    if (!id || kind !== 'window' || stage !== 'preview') return;
    setZoom(false);
    setMenu(undefined);
    setStage('action');
    const result = await api.controls(id).catch(() => null);
    if (current.current === id) setMenu(result);
  }
  async function describe() {
    const id = current.current;
    if (!id || stage !== 'preview') return;
    setZoom(false);
    setStage('sending');
    const text = await api.describe(id, locale).catch(() => '');
    if (id !== current.current) return;
    setPreview(undefined);
    if (!text) {
      setError(t.error);
      setStage('error');
      return;
    }
    edit(text);
    setStage('review');
  }

  return (
    <dialog
      ref={modal}
      aria-label="HalfSky"
      data-computer={route ? stage : 'setup'}
      onCancel={(event) => {
        event.preventDefault();
        if (zoom) setZoom(false);
        else close();
      }}
      className="hh-modal-panel m-auto max-w-[94vw] rounded-3xl border border-[var(--hh-border)] bg-[var(--hh-popover)] text-[13px] text-[var(--hh-fg)] shadow-2xl backdrop:bg-black/25 backdrop:backdrop-blur-sm"
      style={{ width: zoom ? '94vw' : 560, backdropFilter: 'var(--hh-popover-blur)' }}
    >
      <header className="flex items-center gap-2 px-5 pt-4">
        <HalfSkyIcon size={19} className="text-[var(--hh-accent)]" />
        <h2 className="text-[16px] font-semibold">HalfSky</h2>
        <span className="rounded-full bg-[var(--hh-accent-soft)] px-2 py-1 text-[11px] font-medium text-[var(--hh-accent)]">
          {stage === 'action' ? mc[mode] : mc.subtitle}
        </span>
        <button className="hh-btn-icon ml-auto" aria-label={t.cancel} onClick={close}>
          <X size={17} />
        </button>
      </header>
      {proposal && <p className="mx-5 mt-3 break-words rounded-xl bg-[var(--hh-accent-soft)] p-3">
        <strong>{pane.handle} · </strong><bdi>{proposal.goal}</bdi>
      </p>}
      {stage === 'action' && preview ? (
        <ComputerStep
          mode={mode}
          permission={permission}
          initialGoal={proposal?.goal}
          id={current.current}
          menu={menu}
          preview={preview}
          close={close}
          restart={() => void load('window')}
        />
      ) : (
        <>
          <section className="space-y-3 px-5 py-4">
            {!route ? (
              <p className="leading-6">{t.need}</p>
            ) : (
              <>
                <div className="flex items-center justify-between gap-4">
                  <label className="shrink-0 text-[var(--hh-fg-muted)]" htmlFor="computer-pane">
                    {t.target}
                  </label>
                  {picking && panes.length > 1 ? (
                    <select
                      id="computer-pane"
                      className="max-w-[72%] truncate rounded-xl bg-[var(--hh-well)] px-3 py-1.5"
                      value={pane.id}
                      onChange={(e) => selectPane(e.target.value)}
                    >
                      {panes.map((p) => (
                        <option key={p.id} value={p.id}>
                          @{p.handle} · {p.model}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="truncate font-medium">
                      @{pane.handle} · {pane.model}
                    </span>
                  )}
                </div>
                {picking && (
                  <>
                    <div className="flex items-center justify-between">
                      <div className="hh-segmented">
                        {(['window', 'screen'] as const).filter(item => !proposal || item === 'window').map((item) => (
                          <button
                            key={item}
                            className="hh-segmented-item px-4 py-1.5"
                            data-active={kind === item}
                            aria-pressed={kind === item}
                            onClick={() => {
                              if (kind !== item) void load(item);
                            }}
                          >
                            {t[item]}
                          </button>
                        ))}
                      </div>
                      <button
                        className="hh-btn-icon"
                        aria-label={t.refresh}
                        onClick={() => void load(kind)}
                        disabled={stage === 'loading'}
                      >
                        <RefreshCw size={15} className={stage === 'loading' ? 'animate-spin' : ''} />
                      </button>
                    </div>
                    {kind === 'window' && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-[13px] text-[var(--hh-fg-muted)]">{labels.access}</span>
                          <div className="hh-segmented">
                            {([
                              { id: 'observe' as const, icon: Eye, perm: 'observe' as ComputerPermission },
                              { id: 'guide' as const, icon: Compass, perm: 'step' as ComputerPermission },
                              { id: 'execute' as const, icon: Play, perm: 'step' as ComputerPermission }
                            ]).map((item) => {
                              const Icon = item.icon;
                              return (
                                <button
                                  key={item.id}
                                  type="button"
                                  data-active={mode === item.id}
                                  aria-pressed={mode === item.id}
                                  onClick={() => {
                                    setMode(item.id);
                                    setPermission(item.perm);
                                    void load('window', item.perm);
                                  }}
                                  className="hh-segmented-item flex items-center gap-1 px-3 py-1 text-[12px]"
                                >
                                  <Icon size={13} />
                                  {mc[item.id]}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                        <details className="text-[12px] text-[var(--hh-fg-muted)]">
                          <summary className="cursor-pointer select-none hover:text-[var(--hh-fg)]">
                            {mc.advanced} · {labels[permission]}
                          </summary>
                          <label className="mt-2 flex items-center justify-between gap-3 text-[12.5px]">
                            <span>{labels.access}</span>
                            <select
                              data-computer-permission
                              className="rounded-xl border border-[var(--hh-border)] bg-[var(--hh-well)] px-3 py-1.5 text-[var(--hh-fg)]"
                              value={permission}
                              onChange={(event) => {
                                const access = event.target.value as ComputerPermission;
                                setPermission(access);
                                setMode(access === 'observe' ? 'observe' : 'guide');
                                void load('window', access);
                              }}
                            >
                              {(['observe', 'step', 'scroll', 'foreground', 'pointer'] as const).map((m) => (
                                <option key={m} value={m}>
                                  {labels[m]}
                                </option>
                              ))}
                            </select>
                          </label>
                        </details>
                      </div>
                    )}
                    <div
                      className="max-h-[32vh] min-h-28 space-y-1 overflow-y-auto rounded-2xl border border-[var(--hh-border)] bg-[var(--hh-well)] p-1.5"
                      role="group"
                      aria-label={t.pick}
                    >
                      {sources.map((s) => (
                        <button
                          key={s.token}
                          aria-pressed={s.token === token}
                          onClick={() => select(s.token)}
                          className={
                            'flex w-full items-center gap-3 rounded-xl p-3 text-left ' +
                            (token === s.token
                              ? 'bg-[var(--hh-accent-soft)] font-medium text-[var(--hh-accent)]'
                              : 'hover:bg-[var(--hh-muted)]')
                          }
                        >
                          <SourceIcon size={16} className="shrink-0" />
                          <span className="truncate" dir="auto">
                            {s.label}
                          </span>
                          {token === s.token && <Check size={16} className="ml-auto shrink-0" />}
                        </button>
                      ))}
                      {!sources.length && stage === 'list' && (
                        <p role="status" className="p-6 text-center">
                          {error || t.empty}
                        </p>
                      )}
                    </div>
                    <p className="leading-5 text-[var(--hh-fg-secondary)]">
                      {kind === 'window' ? t.info : t.warning}
                    </p>
                  </>
                )}
                {stage === 'capturing' && (
                  <div role="status" className="flex items-center justify-center gap-2 py-16">
                    <Loader2 size={16} className="animate-spin" />
                    {kind === 'window' ? t.taking : t.switch}
                  </div>
                )}
                {preview && (
                  <>
                    <div className="relative">
                      <button
                        type="button"
                        aria-label={zoom ? t.fit : t.zoom}
                        aria-expanded={zoom}
                        className={
                          'block w-full overflow-auto rounded-xl border border-[var(--hh-border)] bg-[var(--hh-well)] ' +
                          (zoom ? 'max-h-[calc(90vh-240px)] cursor-zoom-out' : 'cursor-zoom-in')
                        }
                        onClick={() => setZoom(!zoom)}
                      >
                        <img
                          src={preview.image}
                          draggable={false}
                          alt={t.preview}
                          className={zoom ? 'm-auto max-w-none' : 'max-h-[40vh] w-full object-contain'}
                        />
                        <span className="pointer-events-none absolute right-2 top-2 rounded-full bg-black/60 p-2 text-white">
                          {zoom ? <ZoomOut size={16} /> : <ZoomIn size={16} />}
                        </span>
                      </button>
                    </div>
                    <div className="flex items-start justify-between gap-4">
                      <span className="shrink-0 text-[var(--hh-fg-muted)]">{t.recipient}</span>
                      <bdi className="break-all text-right font-medium">{preview.receiver}</bdi>
                    </div>
                    <p className="leading-5 text-[var(--hh-fg-secondary)]">{busy ? t.sent : t.privacy}</p>
                  </>
                )}
                {stage === 'review' && (
                  <>
                    <textarea
                      value={description}
                      aria-label={t.result}
                      onChange={(e) => edit(e.target.value)}
                      className="h-[28vh] w-full resize-none rounded-2xl border border-[var(--hh-border)] bg-[var(--hh-well)] p-3 leading-6"
                    />
                    <p className="leading-5 text-[var(--hh-fg-secondary)]">{t.edit}</p>
                  </>
                )}
                {stage === 'error' && (
                  <p role="alert" className="py-6 text-center">
                    {error}
                  </p>
                )}
              </>
            )}
          </section>
          <footer className="flex flex-wrap items-center justify-end gap-2 px-5 pb-5">
            {route && (stage === 'preview' || stage === 'error') && (
              <button className="mr-auto text-[var(--hh-accent)]" onClick={() => void load(kind)}>
                {t.back}
              </button>
            )}
            {stage === 'preview' && kind === 'window' && permission !== 'observe' && (
              <button data-action-mode className="hh-btn-secondary px-4 py-2" onClick={prepareAction}>
                <HalfSkyIcon size={15} />
                {permission === 'step' ? labels.title : labels[permission]}
              </button>
            )}
            <button className="hh-btn-secondary px-4 py-2" onClick={close}>
              {stage === 'sending' ? t.stop : t.cancel}
            </button>
            {!route ? (
              <button className="hh-btn-primary px-4 py-2" onClick={settings}>
                {t.setup}
              </button>
            ) : picking ? (
              <button className="hh-btn-primary px-4 py-2" disabled={!token} onClick={capture}>
                <Eye size={15} />
                {kind === 'window' ? t.capture : t.delayed}
              </button>
            ) : preview ? (
              <button className="hh-btn-primary px-4 py-2" disabled={busy} onClick={describe}>
                {busy && <Loader2 className="animate-spin" size={15} />}
                {busy ? t.sending : t.send}
              </button>
            ) : stage === 'review' ? (
              <button
                className="hh-btn-primary px-4 py-2"
                disabled={!description.trim()}
                onClick={() => insert('[HH Vision] ' + t.untrusted + '\n' + description.trim())}
              >
                {t.insert}
              </button>
            ) : null}
          </footer>
        </>
      )}
    </dialog>
  );
}
