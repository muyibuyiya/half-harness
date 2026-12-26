import { useState, useEffect, useRef } from 'react';
import { Users, X, Trash2 } from 'lucide-react';
import { useI18n } from '../i18n';
import { presetLabels } from './presetLabels';
import { choices } from '../utils/presets';
import { problems, type Preset } from '../../shared/ensemblePresets';
import {
  allowedModel,
  invitationText,
  workerLimit,
  shareText,
  type Invite,
  type JoinRequest
} from '../../shared/team';
import type {
  PaneState,
  HarnessConfig,
  EnsembleSuggestion,
  ProjectRecord,
  WorktreeInfo
} from '../types';

export const teamText = {
  'zh-CN': [
    '邀请协作',
    '临时席位',
    '保留席位',
    '协奏模型池',
    '仅勾选的 API 模型可用于动态邀请，每次仍需确认。',
    '请先在设置 → 编排器中授权模型。',
    '共享内容',
    '提出建议时的任务',
    '任务与近期摘录',
    '截至建议时的对话文本',
    '以下内容发送给每个新席位，可编辑。仅提取当前分屏文字，不带图片、工具记录和转发。项目规则、共享笔记与白板仍按设置生效。',
    '分工',
    '将当前席位设为总控',
    '立即发送各自任务和共享内容',
    '仅添加席位',
    '确认并发送',
    '等待当前工作结束后再确认',
    '新建独立组',
    '同组共享一个从 Git HEAD 创建的新工作树，不含未提交改动。',
    '预览发送文本',
    '关闭临时席位将移除该分屏的对话，任务记录和工作树会保留。确定关闭？',
    '请先处理正在运行的任务、审批和待发送消息。',
    '邀请后保留当前对话。其他模型只在确认后加入。',
    '原组合或模型不可用，已从授权池预选模型。请核对每个接收方。',
    '仅建席时任务和共享内容将保留为草稿。',
    '工作区',
    '临时席位默认只读，可在授权范围内选择询问。'
  ],
  'zh-TW': [
    '邀請協作',
    '臨時席位',
    '保留席位',
    '協奏模型池',
    '僅勾選的 API 模型可參與動態邀請，每次仍需確認。',
    '請先在設定 → 編排器授權模型。',
    '共用內容',
    '建議當時的任務',
    '任務與近期摘錄',
    '截至建議時的對話文字',
    '可編輯傳給每個新席位的文字。不含圖片、工具記錄與轉傳。專案規則、共用筆記和白板仍依設定生效。',
    '分工',
    '將目前席位設為總控',
    '立即傳送個別任務及共用內容',
    '僅新增席位',
    '確認並傳送',
    '請等待目前工作結束',
    '新增獨立組',
    '同組共用從 Git HEAD 建立的工作樹，不含未提交變更。',
    '預覽傳送文字',
    '關閉會移除該席位對話，任務記錄與工作樹會保留。確認關閉？',
    '請先處理執行中的任務、審批與待傳送訊息。',
    '保留目前對話，確認後才邀請其他模型。',
    '原組合或模型無法使用，已從授權池預選模型。請核對每個接收方。',
    '僅新增時，任務與共用內容會保留為草稿。',
    '工作區',
    '預設唯讀，可在授權範圍內選擇詢問。'
  ],
  'en-US': [
    'Invite collaborators',
    'Temporary',
    'Keep seat',
    'Ensemble model pool',
    'Only selected API models can be invited. Each invitation requires confirmation.',
    'Authorize models under Settings → Orchestrator first.',
    'Shared text',
    'Task at suggestion time',
    'Task and recent excerpts',
    'Conversation up to this suggestion',
    'Edit the text for every new seat. Only this pane’s text is included. Images, tool logs and forwards are excluded. Project rules, shared notes and board settings still apply.',
    'Assignment',
    'Make the current seat lead',
    'Send individual assignments and shared text now',
    'Add seats only',
    'Confirm and send',
    'Wait for current work to finish',
    'New isolated group',
    'Each group shares a fresh worktree from Git HEAD without uncommitted changes.',
    'Preview outgoing text',
    'Closing removes this chat pane. Task records and worktrees remain. Close?',
    'Resolve running work, approvals and queued messages first.',
    'Keep this conversation. Other models join only after confirmation.',
    'Preset or model unavailable. Check each recipient selected from the authorized pool.',
    'Adding only keeps the assignments and shared text as drafts.',
    'Workspace',
    'Workers default to read-only. Ask mode is available within the permission limit.'
  ],
  'ja-JP': [
    '協力を依頼',
    '一時席',
    '席を保持',
    '協奏モデルプール',
    '選択した API モデルのみ招待でき、毎回確認が必要です。',
    '設定のオーケストレーターでモデルを許可してください。',
    '共有内容',
    '提案時のタスク',
    'タスクと最近の抜粋',
    '提案時点までの会話',
    '各席に送るテキストを編集できます。画像、ツール履歴、転送は含みません。ルール、共有ノート、ボード設定は適用されます。',
    '担当',
    '現在の席をリードにする',
    '担当と共有内容を今すぐ送信',
    '席のみ追加',
    '確認して送信',
    '現在の処理が終わるまでお待ちください',
    '新規独立グループ',
    '同じグループは Git HEAD から作成した作業ツリーを共有します。未コミットの変更は含みません。',
    '送信内容を確認',
    'この席の会話は削除されます。タスク記録と作業ツリーは残ります。閉じますか？',
    '実行中の作業、承認、送信待ちを確認してください。',
    '現在の会話を保持し、確認後に招待します。',
    '構成またはモデルが利用できません。許可済みモデルから選ばれた各送信先を確認してください。',
    '席のみ追加すると下書きが残ります。',
    '作業領域',
    '既定は読み取り専用です。権限の範囲で確認モードを選択できます。'
  ]
};
const field =
  'w-full min-w-0 p-2 rounded-lg border border-[var(--hh-border)] bg-[var(--hh-well)] text-xs';
export function WorkerPool({
  config,
  update
}: {
  config: HarnessConfig;
  update: (pool: NonNullable<HarnessConfig['ensemble']['workerPool']>) => void;
}) {
  const t = teamText[useI18n().locale];
  const pool = config.ensemble.workerPool ?? [];
  return (
    <section className="p-4 space-y-2 rounded-2xl border border-[var(--hh-border)] text-xs">
      <b>{t[3]}</b>
      <p className="text-[var(--hh-fg-muted)]">{t[4]}</p>
      <div className="max-h-48 overflow-auto grid gap-2 sm:grid-cols-2">
        {choices(config)
          .filter((x) => x.ep.protocol !== 'local-cli')
          .map(({ ep, m }, i) => (
            <label key={i} className="flex items-center gap-2 break-all">
              <input
                type="checkbox"
                checked={allowedModel(config, ep.id, m.id)}
                onChange={(e) =>
                  update(
                    e.target.checked
                      ? [...pool, { endpointId: ep.id, model: m.id }]
                      : pool.filter((x) => x.endpointId !== ep.id || x.model !== m.id)
                  )
                }
              />
              {ep.name} · {m.id}
            </label>
          ))}
      </div>
    </section>
  );
}
export type TeamPreview = {
  source: string;
  messageId: string;
  s: EnsembleSuggestion;
  conversationId: string;
};
export function TeamDialog({
  preview,
  panes,
  config,
  project,
  close,
  submit,
  settings
}: {
  preview: TeamPreview;
  panes: PaneState[];
  config: HarnessConfig;
  project?: ProjectRecord;
  close: () => void;
  submit: (req: JoinRequest) => Promise<void>;
  settings: () => void;
}) {
  const { locale } = useI18n(),
    t = teamText[locale],
    l = presetLabels[locale];
  const { s, conversationId, messageId } = preview;
  const source = panes.find((x) => x.id === preview.source)!;
  const modal = useRef<HTMLDialogElement>(null);
  const pool = choices(config).filter((x) => allowedModel(config, x.ep.id, x.m.id));
  const [workers, set] = useState<Invite[]>([]),
    [busy, wait] = useState(true),
    [error, warn] = useState('');
  const [mode, choose] = useState<'task' | 'summary' | 'full'>('summary');
  const [context, edit] = useState(() => shareText(source.messages, 'summary', messageId));
  const [send, enable] = useState(false),
    [promote, lead] = useState(false);
  const [trees, update] = useState<WorktreeInfo[]>([]);
  const canAsk =
    workerLimit(source, config, project?.approvalModeOverride) === 'ask' &&
    s.invite?.approval !== 'read-only';
  const max = 4 - panes.length;
  function seats(p?: Preset) {
    const taken = new Set(panes.map((x) => x.handle.toLowerCase()));
    const plan = p?.seats.filter(
      (_, i) =>
        i !==
        Math.max(
          0,
          p.seats.findIndex((x) => x.role === 'orchestrator')
        )
    );
    return (plan ?? s.workers.slice(1)).slice(0, max).map((_, i): Invite => {
      const preset = plan?.[i];
      const proposed = s.invite?.handle ?? preset?.handle ?? 'worker' + (i + 1);
      let handle = proposed,
        n = 1;
      while (!/^[a-zA-Z0-9_-]{1,48}$/.test(handle) || taken.has(handle.toLowerCase()))
        handle = 'worker' + n++;
      taken.add(handle.toLowerCase());
      const requested = pool.find((x) =>
        preset ? x.ep.id === preset.endpointId && x.m.id === preset.model : x.m.id === s.invite?.model
      );
      if (!requested && (preset || s.invite?.model) && pool.length) warn(t[23]);
      const pick = requested ?? pool[i % pool.length];
      const profile = preset?.promptProfileId ?? s.invite?.profile ?? 'code-review';
      return {
        handle,
        model: pick?.m.id ?? '',
        endpointId: pick?.ep.id ?? '',
        approvalMode: 'read-only',
        task: s.workers[i + 1] ?? '',
        promptProfileId:
          config.promptProfiles.find((p) => p.id === profile)?.id ?? config.activePromptProfileId,
        workspaceId: preset?.isolation ? 'new-' + preset.isolation : source.workspaceId
      };
    });
  }
  useEffect(() => {
    const el = modal.current!;
    el.showModal();
    let active = true;
    void (async () => {
      let match: Preset | undefined;
      try {
        if (project)
          update((await window.halfHarness.workspaceAction(conversationId, { type: 'list' })).items);
        if (s.presetId && config.ensemble.preferPresets !== false)
          match = (
            await window.halfHarness.ensemblePresets(project?.id ?? null, { type: 'list' })
          ).items.find((p) => p.id === s.presetId && p.recommendable && !problems(p, config).length);
        if (s.presetId && !match && pool.length) warn(t[23]);
      } catch (e) {
        warn(String(e));
      }
      if (active) {
        set(seats(match));
        wait(false);
      }
    })();
    return () => {
      active = false;
      el.close();
    };
  }, []);
  const patch = (i: number, change: Partial<Invite>) =>
    set(workers.map((w, j) => (i === j ? { ...w, ...change } : w)));
  const handles = [...panes, ...workers].map((x) => x.handle.toLowerCase());
  const running = panes.some((p) => p.running || p.dispatching);
  const invalid =
    running ||
    !workers.length ||
    workers.length > max ||
    context.length > 64000 ||
    new Set(handles).size !== handles.length ||
    workers.some(
      (w) =>
        !allowedModel(config, w.endpointId, w.model) ||
        !config.promptProfiles.some((p) => p.id === w.promptProfileId) ||
        !/^[\w-]{1,48}$/.test(w.handle) ||
        (send && !w.task.trim()) ||
        (w.approvalMode === 'ask' && !canAsk) ||
        (w.workspaceId &&
          !trees.some((x) => x.id === w.workspaceId) &&
          !(project && w.workspaceId.startsWith('new-')))
    );
  async function confirm() {
    wait(true);
    try {
      await submit({
        conversationId,
        source: source.id,
        projectId: project?.id ?? null,
        messageId,
        workers,
        context,
        promote,
        send
      });
      close();
    } catch (e) {
      warn(String(e));
      wait(false);
    }
  }
  return (
    <dialog
      ref={modal}
      aria-label={t[0]}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
      className="m-auto w-[800px] max-w-[96vw] rounded-2xl bg-[var(--hh-card)] text-[var(--hh-fg)] shadow-2xl backdrop:bg-black/30 backdrop:backdrop-blur-sm"
    >
      <fieldset disabled={busy} className="flex flex-col max-h-[90vh] min-w-0 text-xs">
        <header className="p-4 border-b border-[var(--hh-border)] flex gap-2 items-center">
          <Users size={17} />
          <b className="text-sm">
            {t[0]} · @{source.handle}
          </b>
          {project?.name}
          <button aria-label={l.close} className="ml-auto" onClick={close}>
            <X size={16} />
          </button>
        </header>
        <div className="p-4 overflow-y-auto space-y-3">
          <p>{s.reason}</p>
          {!pool.length && (
            <button className="hh-btn-secondary p-2" onClick={settings}>
              {t[5]}
            </button>
          )}
          {pool.length > 0 && (
            <>
              <div className="flex gap-2 items-center">
                <b>{t[6]}</b>
                <select
                  className={field + ' max-w-52'}
                  value={mode}
                  onChange={(e) => {
                    const m = e.target.value as typeof mode;
                    choose(m);
                    edit(shareText(source.messages, m, messageId));
                  }}
                >
                  {['task', 'summary', 'full'].map((m, i) => (
                    <option value={m} key={m}>
                      {t[i + 7]}
                    </option>
                  ))}
                </select>
                <span className="ml-auto">{context.length}/64000</span>
              </div>
              <textarea
                aria-label={t[6]}
                className={field}
                rows={4}
                value={context}
                onChange={(e) => edit(e.target.value)}
              />
              <p className="text-[var(--hh-fg-muted)]">
                {t[10]} {t[26]}
              </p>
              {workers.map((w, i) => (
                <section key={i} className="rounded-xl border border-[var(--hh-border)] p-3 space-y-2">
                  <div className="flex gap-2 items-center">
                    <b>@</b>
                    <input
                      className={field + ' max-w-32'}
                      aria-label={l.handle}
                      maxLength={48}
                      value={w.handle}
                      onChange={(e) => patch(i, { handle: e.target.value })}
                    />
                    <select
                      className={field + ' flex-1'}
                      aria-label={l.model}
                      value={pool.findIndex((x) => x.ep.id === w.endpointId && x.m.id === w.model)}
                      onChange={(e) => {
                        const x = pool[Number(e.target.value)];
                        patch(i, { endpointId: x.ep.id, model: x.m.id });
                      }}
                    >
                      {pool.map(({ ep, m }, j) => (
                        <option value={j} key={j}>
                          {ep.name} · {m.id}
                        </option>
                      ))}
                    </select>
                    <button
                      title={l.remove}
                      disabled={workers.length === 1}
                      onClick={() => set(workers.filter((_, j) => j !== i))}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <label>
                      {l.profile}
                      <select
                        className={field}
                        value={w.promptProfileId}
                        onChange={(e) => patch(i, { promptProfileId: e.target.value })}
                      >
                        {config.promptProfiles.map((p) => (
                          <option value={p.id} key={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      {l.access}
                      <select
                        className={field}
                        value={w.approvalMode}
                        onChange={(e) =>
                          patch(i, { approvalMode: e.target.value as Invite['approvalMode'] })
                        }
                      >
                        <option value="read-only">{l.permissions[0]}</option>
                        {canAsk && <option value="ask">{l.permissions[1]}</option>}
                      </select>
                    </label>
                    <label>
                      {t[25]}
                      <select
                        className={field}
                        value={w.workspaceId ?? ''}
                        onChange={(e) => patch(i, { workspaceId: e.target.value || undefined })}
                      >
                        <option value="">{l.shared}</option>
                        {trees.map((x) => (
                          <option value={x.id} key={x.id}>
                            {x.branch}
                          </option>
                        ))}
                        {project &&
                          [1, 2, 3, 4].map((n) => (
                            <option key={n} value={'new-' + n}>
                              {t[17]} {n}
                            </option>
                          ))}
                      </select>
                    </label>
                  </div>
                  <textarea
                    aria-label={t[11]}
                    className={field}
                    value={w.task}
                    maxLength={4000}
                    placeholder={t[11]}
                    onChange={(e) => patch(i, { task: e.target.value })}
                  />
                  <details>
                    <summary className="cursor-pointer text-[var(--hh-accent)]">{t[19]}</summary>
                    <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-all select-text">
                      {invitationText(w.task, context)}
                    </pre>
                  </details>
                </section>
              ))}
              {workers.some((x) => x.workspaceId?.startsWith('new-')) && <p>{t[18]}</p>}
              {config.orchestrator.enabled && !panes.some((x) => x.role === 'orchestrator') && (
                <label className="flex gap-2">
                  <input type="checkbox" checked={promote} onChange={(e) => lead(e.target.checked)} />
                  {t[12]}
                </label>
              )}
            </>
          )}
        </div>
        <footer className="p-4 border-t border-[var(--hh-border)] space-y-2">
          {error && (
            <p role="alert" className="text-red-500">
              {error}
            </p>
          )}
          {running && <p>{t[16]}</p>}
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={send} onChange={(e) => enable(e.target.checked)} />
              {t[13]}
            </label>
            <button className="hh-btn-secondary ml-auto p-2" onClick={close}>
              {l.close}
            </button>
            <button className="hh-btn-primary p-2" onClick={() => void confirm()} disabled={!!invalid}>
              {send ? t[15] : t[14]}
            </button>
          </div>
          {!send && <p>{t[24]}</p>}
        </footer>
      </fieldset>
    </dialog>
  );
}
