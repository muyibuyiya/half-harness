import { useState, useEffect, useRef } from 'react';
import { decodePreset, maxFileBytes } from '../../shared/presetFile';
import {
  Download,
  Upload,
  X,
  Copy,
  Trash2,
  ArrowUp,
  ArrowDown,
  Plus,
  Layers,
  Users,
  Check
} from 'lucide-react';
import { useI18n } from '../i18n';
import { suggestionLabels } from './EnsembleSuggestion';
import { presetLabels } from './presetLabels';
import {
  approvals,
  capture,
  problems,
  type Library,
  type Seat,
  type Preset,
  type PresetAction
} from '../../shared/ensemblePresets';
import { choices, makeSeat, template } from '../utils/presets';
import { clampEffortForProfile, getEffortOptionsForProfile } from '../utils/reasoning';
import type { PaneState, ProjectRecord, HarnessConfig, ReasoningEffort } from '../types';

const transfer = {
  'zh-CN': [
    '导入',
    '导出',
    '已导入为只读副本，尚未保存。请核对模型和提示词。',
    '文件无效、版本不支持或超过 64 KB。',
    '文件包含名称、说明、席位标题和代号、模型及提示词标识。分享前请检查这些文字。继续导出？',
    '组合已导出'
  ],
  'zh-TW': [
    '匯入',
    '匯出',
    '已匯入為唯讀副本，尚未儲存。請核對模型和提示詞。',
    '檔案無效、版本不支援或超過 64 KB。',
    '檔案包含名稱、說明、席位標題和代號、模型及提示詞識別碼。分享前請檢查文字。繼續匯出？',
    '組合已匯出'
  ],
  'en-US': [
    'Import',
    'Export',
    'Unsaved copy with read-only seats. Check the models and prompts.',
    'Invalid file, unsupported version or over 64 KB.',
    'The file includes names, descriptions, seat titles and handles, model and prompt IDs. Check these for private text before sharing. Export?',
    'Preset exported'
  ],
  'ja-JP': [
    'インポート',
    'エクスポート',
    '読み取り専用のコピーです。保存前にモデルとプロンプトを確認してください。',
    'ファイルが無効、非対応の形式、または 64 KB を超えています。',
    '名前、説明、席のタイトルとハンドル、モデルとプロンプトの ID が含まれます。共有する内容を確認しましたか？',
    'エクスポートしました'
  ]
};
const btn = 'hh-btn-secondary text-xs px-2 py-1.5';
const field =
  'w-full min-w-0 px-2 py-1.5 text-xs rounded-lg bg-[var(--hh-well)] border border-[var(--hh-border)]';
const small = 'text-[11px] text-[var(--hh-fg-muted)]';
export function PresetDialog({
  config,
  panes,
  project,
  unified,
  muted,
  toggleMute,
  close,
  launch
}: {
  config: HarnessConfig;
  panes: PaneState[];
  project?: ProjectRecord;
  unified: boolean;
  muted?: boolean;
  toggleMute?: () => void;
  close: () => void;
  launch: (p: Preset) => Promise<void>;
}) {
  const { locale, t: translate } = useI18n(),
    t = presetLabels[locale];
  const labels = suggestionLabels[locale];
  const pid = project?.id ?? null;
  const dialog = useRef<HTMLDialogElement>(null);
  const [library, setLibrary] = useState<Library>({ revision: 0, items: [] });
  const [busy, wait] = useState(true),
    [error, warn] = useState(''),
    [ack, check] = useState(false),
    [saved, mark] = useState(false);
  const [p, set] = useState(() => template(config, 0, t.names[0], t.info[0]));
  const fileInput = useRef<HTMLInputElement>(null);
  const [notice, notify] = useState('');
  const msg = transfer[locale];
  async function openFile(file: File) {
    wait(true);
    notify('');
    try {
      if (file.size > maxFileBytes) throw Error();
      change(decodePreset(await file.text(), config, pid));
      notify(msg[2]);
    } catch {
      warn(msg[3]);
    } finally {
      wait(false);
    }
  }
  async function exportFile() {
    if (!window.confirm(msg[4])) return;
    wait(true);
    warn('');
    notify('');
    try {
      if (await window.halfHarness.exportPreset(p)) notify(msg[5]);
    } catch (e) {
      warn(String(e));
    } finally {
      wait(false);
    }
  }
  const pool = choices(config);
  const issues = problems(p, config);
  const isolated = p.seats.some((s) => s.isolation);
  const override = project?.approvalModeOverride;
  const risky =
    p.seats.some((s) => ['auto', 'unrestricted'].includes(s.approvalMode)) ||
    !!(override && override !== 'inherit');
  const existing = library.items.some((x) => x.id === p.id);
  function change(next: Preset) {
    notify('');
    set(next);
    warn('');
    check(false);
    mark(false);
  }
  function patch(i: number, update: Partial<Seat>) {
    change({
      ...p,
      seats: p.seats.map((s, j) =>
        i === j ? { ...s, ...update } : update.role === 'orchestrator' ? { ...s, role: 'standard' } : s
      )
    });
  }
  function move(i: number, d: number) {
    const seats = p.seats.slice();
    [seats[i], seats[i + d]] = [seats[i + d], seats[i]];
    change({ ...p, seats });
  }
  const select = (i: number) => change(template(config, i, t.names[i], t.info[i]));
  async function act(action: PresetAction | 'launch') {
    wait(true);
    warn('');
    notify('');
    try {
      if (action === 'launch') {
        await launch(p);
        close();
        return;
      }
      const next = await window.halfHarness.ensemblePresets(pid, action);
      setLibrary(next);
      if (action.type === 'delete') select(0);
      if (action.type === 'save') {
        set(next.items.find((x) => x.id === p.id)!);
        mark(true);
      }
    } catch (e) {
      warn(String(e));
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    void act({ type: 'list' });
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-label={t.title}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
      className="m-auto w-[930px] max-w-[96vw] rounded-2xl border border-[var(--hh-border)] bg-[var(--hh-card)] text-[var(--hh-fg)] shadow-2xl backdrop:bg-black/30 backdrop:backdrop-blur-sm"
    >
      <fieldset disabled={busy} className="flex flex-col h-[min(760px,90vh)] text-xs min-w-0">
        <header className="flex items-center gap-2 p-4 border-b border-[var(--hh-border)]">
          <Layers size={17} />
          <b className="text-sm">{t.title}</b>
          <span className={small}>{project?.name}</span>
          {toggleMute && (
            <button className={btn} onClick={toggleMute}>
              {muted ? labels.resume : labels.mute}
            </button>
          )}
          <button
            className={btn + ' ml-auto'}
            disabled={panes.length < 2}
            onClick={() =>
              change({
                id: crypto.randomUUID(),
                seats: capture(panes),
                name: t.blank,
                description: '',
                projectId: null,
                unified
              })
            }
          >
            <Plus size={14} />
            {t.capture}
          </button>
          <button aria-label={t.close} className={btn} onClick={close}>
            <X size={15} />
          </button>
        </header>
        <div className="grid grid-cols-[minmax(160px,26%)_1fr] flex-1 min-h-0">
          <aside className="p-3 space-y-1 overflow-auto border-r border-[var(--hh-border)]">
            <input
              hidden
              type="file"
              accept=".json,application/json"
              ref={fileInput}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void openFile(file);
              }}
            />
            <div className="flex flex-wrap gap-1 pb-2">
              <button className={btn} onClick={() => fileInput.current?.click()}>
                <Upload size={13} />
                {msg[0]}
              </button>
              <button className={btn} disabled={!!issues.length} onClick={() => void exportFile()}>
                <Download size={13} />
                {msg[1]}
              </button>
            </div>
            <div className={small + ' px-2 pb-1'}>{t.templates}</div>
            {t.names.map((name, i) => (
              <button
                key={i}
                className="w-full text-left rounded-lg px-2 py-2 hover:bg-[var(--hh-well)]"
                onClick={() => select(i)}
              >
                <b>{name}</b>
                <div className={small + ' mt-1'}>{t.info[i]}</div>
              </button>
            ))}
            <div className={small + ' px-2 pt-4 pb-1'}>
              {t.mine} · {library.items.length}
            </div>
            {!library.items.length && <p className={small + ' px-2'}>{t.empty}</p>}
            {library.items.map((x) => (
              <button
                key={x.id}
                className={
                  'w-full text-left px-2 py-2 rounded-lg hover:bg-[var(--hh-well)] ' +
                  (x.id === p.id ? 'bg-[var(--hh-accent-soft)]' : '')
                }
                onClick={() => change(x)}
              >
                <div className="truncate font-medium">{x.name}</div>
                <span className={small}>
                  {x.projectId ? t.local : t.global} · {x.seats.length} {t.seat}{' '}
                  {problems(x, config).length ? ' · ' + t.repair : ''}
                </span>
              </button>
            ))}
          </aside>
          <div className="overflow-y-auto min-w-0 p-4 space-y-3">
            <div className="flex items-center gap-2">
              <input
                className={field + ' font-semibold flex-1'}
                aria-label={t.name}
                placeholder={t.name}
                maxLength={64}
                value={p.name}
                onChange={(e) => change({ ...p, name: e.target.value })}
              />
              <select
                className={field + ' max-w-32'}
                aria-label={t.scope}
                value={p.projectId ?? ''}
                onChange={(e) => change({ ...p, projectId: e.target.value || null })}
              >
                <option value="">{t.global}</option>
                {pid && <option value={pid}>{t.local}</option>}
              </select>
              {existing && (
                <>
                  <button
                    title={t.copy}
                    aria-label={t.copy}
                    className={btn}
                    onClick={() =>
                      change({
                        ...p,
                        id: crypto.randomUUID(),
                        name: p.name.slice(0, 52) + ' · ' + t.copy
                      })
                    }
                  >
                    <Copy size={14} />
                  </button>
                  <button
                    title={t.remove}
                    aria-label={t.remove}
                    className={btn}
                    onClick={() => {
                      if (window.confirm(t.confirm))
                        void act({ type: 'delete', id: p.id, revision: library.revision });
                    }}
                  >
                    <Trash2 size={14} />
                  </button>
                </>
              )}
            </div>
            <input
              className={field}
              aria-label={t.description}
              placeholder={t.description}
              value={p.description}
              maxLength={400}
              onChange={(e) => change({ ...p, description: e.target.value })}
            />
            <div className="flex items-center gap-2">
              <Users size={15} />
              <b>
                {t.seat} · {p.seats.length}/4
              </b>
              <label className="ml-auto flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={!!p.recommendable}
                  onChange={(e) => change({ ...p, recommendable: e.target.checked })}
                />
                {labels.allow}
              </label>
              <label className="flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={p.unified}
                  onChange={(e) => change({ ...p, unified: e.target.checked })}
                />
                {t.unified}
              </label>
              <button
                className={btn}
                disabled={p.seats.length >= 4}
                onClick={() => {
                  let n = 1;
                  while (p.seats.some((s) => s.handle === 'peer' + n)) n++;
                  change({ ...p, seats: [...p.seats, makeSeat(config, p.seats.length, 'peer' + n)] });
                }}
              >
                <Plus size={13} />
                {t.add}
              </button>
            </div>
            {p.seats.map((s, i) => {
              const index = pool.findIndex((x) => x.ep.id === s.endpointId && x.m.id === s.model);
              const profile = pool[index]?.profile ?? 'none';
              const efforts = getEffortOptionsForProfile(profile, translate);
              const missing = !config.promptProfiles.some((x) => x.id === s.promptProfileId);
              return (
                <section key={i} className="border border-[var(--hh-border)] rounded-xl p-3 space-y-2">
                  <div className="flex gap-1.5 items-center">
                    <b className="text-[var(--hh-accent)]">@</b>
                    <input
                      aria-label={t.handle}
                      maxLength={48}
                      className={field + ' flex-1'}
                      value={s.handle}
                      onChange={(e) => patch(i, { handle: e.target.value })}
                    />
                    <input
                      aria-label={t.label}
                      maxLength={100}
                      placeholder={t.label}
                      className={field + ' flex-1'}
                      value={s.title}
                      onChange={(e) => patch(i, { title: e.target.value })}
                    />
                    <label className="flex items-center gap-1">
                      <input
                        type="checkbox"
                        checked={s.role === 'orchestrator'}
                        disabled={
                          s.role !== 'orchestrator' &&
                          (!config.orchestrator.enabled || pool[index]?.ep.protocol === 'local-cli')
                        }
                        onChange={(e) =>
                          patch(i, { role: e.target.checked ? 'orchestrator' : 'standard' })
                        }
                      />
                      {t.lead}
                    </label>
                    <button
                      className={btn}
                      disabled={!i}
                      title={t.left}
                      aria-label={t.left}
                      onClick={() => move(i, -1)}
                    >
                      <ArrowUp size={13} />
                    </button>
                    <button
                      className={btn}
                      disabled={i === p.seats.length - 1}
                      title={t.right}
                      aria-label={t.right}
                      onClick={() => move(i, 1)}
                    >
                      <ArrowDown size={13} />
                    </button>
                    <button
                      className={btn}
                      disabled={p.seats.length <= 2}
                      title={t.remove}
                      aria-label={t.remove}
                      onClick={() => change({ ...p, seats: p.seats.filter((_, j) => i !== j) })}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <label className={small}>
                      {t.model}
                      <select
                        className={field}
                        value={index}
                        onChange={(e) => {
                          const { ep, m, profile } = pool[Number(e.target.value)];
                          patch(i, {
                            endpointId: ep.id,
                            model: m.id,
                            reasoningEffort: clampEffortForProfile(s.reasoningEffort, profile)
                          });
                        }}
                      >
                        {index < 0 && (
                          <option disabled value={-1}>
                            {t.missing} · {s.model}
                          </option>
                        )}
                        {pool.map(({ ep, m }, j) => (
                          <option value={j} key={j}>
                            {ep.name} · {m.id}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className={small}>
                      {t.profile}
                      <select
                        className={field}
                        value={s.promptProfileId}
                        onChange={(e) => patch(i, { promptProfileId: e.target.value })}
                      >
                        {missing && (
                          <option disabled value={s.promptProfileId}>
                            {t.missing} · {s.promptProfileId}
                          </option>
                        )}
                        {config.promptProfiles.map((x) => (
                          <option value={x.id} key={x.id}>
                            {x.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                    <label className={small}>
                      {t.reason}
                      <select
                        className={field}
                        disabled={!efforts.length}
                        value={clampEffortForProfile(s.reasoningEffort, profile)}
                        onChange={(e) =>
                          patch(i, { reasoningEffort: e.target.value as ReasoningEffort })
                        }
                      >
                        {!efforts.length && <option value="off">—</option>}
                        {efforts.map((o) => (
                          <option value={o.value} key={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className={small}>
                      {t.mode}
                      <select
                        className={field}
                        value={s.executionMode}
                        onChange={(e) =>
                          patch(i, { executionMode: e.target.value as Seat['executionMode'] })
                        }
                      >
                        <option value="execute">{t.execute}</option>
                        <option value="plan">{t.plan}</option>
                      </select>
                    </label>
                    <label className={small}>
                      {t.access}
                      <select
                        className={field}
                        value={s.approvalMode}
                        onChange={(e) =>
                          patch(i, { approvalMode: e.target.value as Seat['approvalMode'] })
                        }
                      >
                        {approvals.map((a, j) => (
                          <option key={a} value={a}>
                            {t.permissions[j]}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className={small}>
                      {t.workspace}
                      <select
                        className={field}
                        value={s.isolation}
                        onChange={(e) => patch(i, { isolation: Number(e.target.value) })}
                      >
                        <option value={0}>{t.shared}</option>
                        {[1, 2, 3, 4].map((n) => (
                          <option key={n} value={n}>
                            {t.group} {n}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                </section>
              );
            })}
          </div>
        </div>
        <footer className="p-3 border-t border-[var(--hh-border)] space-y-2">
          {notice && <p role="status">{notice}</p>}
          {isolated && <p>{pid ? t.git : t.need}</p>}
          {risky && (
            <label className="flex gap-2 items-center">
              <input type="checkbox" checked={ack} onChange={(e) => check(e.target.checked)} />
              {t.risk}{' '}
              {override && override !== 'inherit' ? t.permissions[approvals.indexOf(override)] : ''} ·{' '}
              {t.ack}
            </label>
          )}
          {(error || issues.length > 0) && (
            <p role="alert" className="text-red-500 break-words">
              {error || issues.map((k) => t.errors[k]).join(' · ')}
            </p>
          )}
          <div className="flex items-center gap-2">
            <p className={small + ' flex-1'}>
              {t.hint} {!config.ensemble.busEnabled && t.paused}
            </p>
            <button
              className={btn}
              disabled={!!issues.length}
              onClick={() => void act({ type: 'save', preset: p, revision: library.revision })}
            >
              {saved ? (
                <>
                  <Check size={13} />
                  {t.saved}
                </>
              ) : (
                t.save
              )}
            </button>
            <button
              className="hh-btn-primary px-3 py-1.5"
              disabled={!!issues.length || (risky && !ack) || (!!isolated && !pid)}
              onClick={() => void act('launch')}
            >
              {t.launch}
            </button>
          </div>
        </footer>
      </fieldset>
    </dialog>
  );
}
