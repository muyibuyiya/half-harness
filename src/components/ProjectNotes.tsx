import { useState, useEffect } from 'react';
import { BookOpen, RefreshCw, Plus } from 'lucide-react';
import { useI18n } from '../i18n';
import type { ProjectNote, NoteKind, NotesAction, ProjectOverview } from '../types';

const labels = {
  'zh-CN': {
    title: '项目上下文',
    suggestions: '待审建议',
    review: '审阅',
    dismiss: '拒绝',
    original: '原文',
    stale: '原笔记已更改或取消共享，无法覆盖。',
    access: '共享方式',
    searchable: '仅按需检索',
    accept: '确认保存',
    background: '项目背景',
    decision: '架构决策',
    constraint: '用户约束',
    todo: '未完成事项',
    handoff: '交接记录',
    create: '新建笔记',
    activity: '项目动态',
    notes: '笔记',
    pin: '随项目规则发送给模型',
    local: '仅本地',
    save: '保存',
    cancel: '取消',
    edit: '编辑',
    remove: '删除',
    confirm: '确认删除此笔记？',
    refresh: '刷新',
    draft: '整理为交接草稿',
    empty: '暂无记录',
    search: '搜索笔记、任务或文件',
    incomplete: '仅展示最近 100 条记录，部分内容可能未加载',
    hint: '启用项目规则后，API 分屏可检索共享笔记。按需检索的内容不会自动随每轮发送。',
    applied: '已应用',
    isolated: '隔离区',
    pending: '待处理',
    blocked: '等待依赖',
    running: '运行中',
    reviewing: '待验收',
    completed: '已完成',
    failed: '失败',
    cancelled: '已取消',
    paused: '已暂停',
    noProject: '选择项目后可使用项目上下文',
    disabled: '当前提示词未启用项目规则'
  },
  'zh-TW': {
    title: '專案上下文',
    suggestions: '待審建議',
    review: '審閱',
    dismiss: '拒絕',
    original: '原文',
    stale: '原筆記已修改或取消共用，無法覆寫。',
    access: '共用方式',
    searchable: '僅按需檢索',
    accept: '確認儲存',
    background: '專案背景',
    decision: '架構決策',
    constraint: '使用者限制',
    todo: '待辦事項',
    handoff: '交接紀錄',
    create: '新增筆記',
    activity: '專案動態',
    notes: '筆記',
    pin: '隨專案規則傳送給模型',
    local: '僅本機',
    save: '儲存',
    cancel: '取消',
    edit: '編輯',
    remove: '刪除',
    confirm: '確定刪除此筆記？',
    refresh: '重新整理',
    draft: '整理為交接草稿',
    empty: '尚無紀錄',
    search: '搜尋筆記、任務或檔案',
    incomplete: '僅顯示最近 100 筆紀錄，部分內容可能未載入',
    hint: '啟用專案規則後，API 分屏可檢索共用筆記。按需檢索的內容不會自動傳送。',
    applied: '已套用',
    isolated: '隔離區',
    pending: '待處理',
    blocked: '等待相依',
    running: '執行中',
    reviewing: '待驗收',
    completed: '已完成',
    failed: '失敗',
    cancelled: '已取消',
    paused: '已暫停',
    noProject: '請先選擇專案',
    disabled: '目前提示詞未啟用專案規則'
  },
  'en-US': {
    title: 'Project context',
    suggestions: 'Pending suggestions',
    review: 'Review',
    dismiss: 'Dismiss',
    original: 'Original',
    stale: 'The note changed or is no longer shared. Replacement is unavailable.',
    access: 'Visibility',
    searchable: 'On-demand search only',
    accept: 'Confirm and save',
    background: 'Background',
    decision: 'Architecture decision',
    constraint: 'User constraint',
    todo: 'Open item',
    handoff: 'Handoff',
    create: 'New note',
    activity: 'Activity',
    notes: 'Notes',
    pin: 'Send with project rules',
    local: 'Local only',
    save: 'Save',
    cancel: 'Cancel',
    edit: 'Edit',
    remove: 'Delete',
    confirm: 'Delete this note?',
    refresh: 'Refresh',
    draft: 'Draft handoff',
    empty: 'No records',
    search: 'Search notes, tasks or files',
    incomplete: 'Showing up to 100 recent records. Some records may be unavailable.',
    hint: 'API panes with project rules enabled can search shared notes. On-demand notes are omitted from automatic prompts.',
    applied: 'Applied',
    isolated: 'Isolated',
    pending: 'Queued',
    blocked: 'Blocked',
    running: 'Running',
    reviewing: 'Review',
    completed: 'Completed',
    failed: 'Failed',
    cancelled: 'Cancelled',
    paused: 'Paused',
    noProject: 'Choose a project to use project context',
    disabled: 'This prompt has project rules disabled'
  },
  'ja-JP': {
    title: 'プロジェクト情報',
    suggestions: '確認待ちの提案',
    review: '確認',
    dismiss: '却下',
    original: '元の内容',
    stale: '変更または共有解除されたため上書きできません。',
    access: '共有範囲',
    searchable: '必要なときのみ検索',
    accept: '確認して保存',
    background: '背景',
    decision: '設計判断',
    constraint: 'ユーザー制約',
    todo: '未完了項目',
    handoff: '引き継ぎ',
    create: '新規ノート',
    activity: '履歴',
    notes: 'ノート',
    pin: 'プロジェクトルールと一緒に送信',
    local: 'ローカルのみ',
    save: '保存',
    cancel: 'キャンセル',
    edit: '編集',
    remove: '削除',
    confirm: 'このノートを削除しますか？',
    refresh: '更新',
    draft: '引き継ぎ案を作成',
    empty: '記録なし',
    search: 'ノート、タスク、ファイルを検索',
    incomplete: '最新100件まで表示。一部読み込めない場合があります。',
    hint: 'ルールが有効な API ペインは共有ノートを検索できます。検索専用ノートは自動送信されません。',
    applied: '反映済み',
    isolated: '隔離',
    pending: '待機',
    blocked: '依存待ち',
    running: '実行中',
    reviewing: '確認待ち',
    completed: '完了',
    failed: '失敗',
    cancelled: '取消',
    paused: '一時停止',
    noProject: 'プロジェクトを選択してください',
    disabled: 'プロジェクトルールは無効です'
  }
};
const kinds: NoteKind[] = ['background', 'decision', 'constraint', 'todo', 'handoff'];
const btn = 'hh-btn-secondary px-2.5 py-1 text-xs';
const field = 'rounded-lg border border-[var(--hh-border)] bg-[var(--hh-well)] px-2 py-1.5 min-w-0';
type Draft = Omit<ProjectNote, 'updatedAt' | 'id'> & { id?: string; proposalId?: string };

export function ProjectNotes({
  project,
  name,
  onChange,
  enabled
}: {
  project: string;
  name: string;
  onChange: () => void;
  enabled: boolean;
}) {
  const { locale } = useI18n();
  const t = labels[locale];
  const [data, set] = useState<ProjectOverview>();
  const [activity, tab] = useState(false);
  const [draft, edit] = useState<Draft>();
  const [error, warn] = useState('');
  const [busy, wait] = useState(false);
  const [search, query] = useState('');
  const [expanded, expand] = useState(false);
  const [incoming, refresh] = useState(false);
  const [dirty, mark] = useState(false);
  const matches = (str: string) => str.toLowerCase().includes(search.trim().toLowerCase());
  async function act(action: NotesAction) {
    wait(true);
    warn('');
    try {
      const next = await window.halfHarness.projectNotes(project, action);
      set(next);
      mark(false);
      if (action.type !== 'list') {
        edit(undefined);
        query('');
        tab(false);
        onChange();
      }
    } catch (e) {
      warn(String(e));
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    if (!project) return;
    void act({ type: 'list' });
    return window.halfHarness.onAgentEvent((e) => {
      if (e.type === 'memory_proposed' && e.projectId === project) refresh(true);
      if (e.type === 'tasks_updated' || e.type === 'run_end') mark(true);
    });
  }, [project]);
  useEffect(() => {
    if (incoming && !draft && !busy) {
      refresh(false);
      void act({ type: 'list' });
    }
  }, [incoming, draft, busy]);
  if (!project) return <p className="text-xs text-[var(--hh-fg-muted)]">{t.noProject}</p>;
  const pending = data?.proposals ?? [];
  const original =
    draft?.proposalId && draft.id ? data?.notes.find((n) => n.id === draft.id) : undefined;
  const rows =
    data?.activity.filter((x) =>
      matches([x.conversation, x.task, x.title, x.assignee, ...x.files, x.output].join(' '))
    ) ?? [];
  const notes =
    data?.notes
      .filter((x) => matches(t[x.kind] + ' ' + x.content))
      .sort((a, b) => b.updatedAt - a.updatedAt) ?? [];
  return (
    <section className="rounded-2xl border border-[var(--hh-border)] bg-[var(--hh-card)] p-4 text-xs space-y-3">
      <div className="flex items-center gap-2 flex-wrap">
        <button
          className="flex items-center gap-2 font-semibold text-[13px]"
          onClick={() => expand(!expanded)}
          aria-expanded={expanded}
        >
          <BookOpen size={16} />
          {t.title} · {name} {expanded ? '▴' : '▾'}
        </button>
        <span className="text-[var(--hh-fg-muted)]">
          {data?.notes.length ?? 0} {t.notes} ·{' '}
          {enabled ? (data?.promptChars ?? 0) + ' / 6000' : t.disabled}
        </span>
        {pending.length > 0 && (
          <button
            className="hh-btn-primary px-2 py-1"
            disabled={busy || !!draft}
            onClick={() => {
              expand(true);
              tab(false);
              query('');
            }}
          >
            {t.suggestions} · {pending.length}
          </button>
        )}
        <button
          className={btn + ' ml-auto'}
          disabled={busy || !!draft}
          onClick={() => {
            expand(true);
            tab(true);
            if (dirty) void act({ type: 'list' });
          }}
        >
          {t.activity} {data?.activity.length ?? 0}
          {dirty ? ' •' : ''}
        </button>
        <button
          className={btn}
          disabled={!data || busy || !!draft}
          onClick={() => {
            expand(true);
            tab(false);
            edit({ content: '', kind: 'background', pinned: false });
          }}
        >
          <Plus size={13} />
          {t.create}
        </button>
      </div>
      {error && (
        <p role="alert" className="break-all text-red-500">
          {error}
        </p>
      )}
      {expanded && (
        <fieldset className="space-y-3" disabled={busy}>
          {draft ? (
            <form
              className="grid gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const { proposalId, ...note } = draft;
                void act({ type: 'save', note, proposalId, revision: data!.revision });
              }}
            >
              <div className="flex items-center gap-3 flex-wrap">
                <select
                  aria-label={t.notes}
                  className={field}
                  value={draft.kind}
                  onChange={(e) => edit({ ...draft, kind: e.target.value as NoteKind })}
                >
                  {kinds.map((k) => (
                    <option value={k} key={k}>
                      {t[k]}
                    </option>
                  ))}
                </select>
                <select
                  aria-label={t.access}
                  className={field}
                  value={draft.pinned ? 'pin' : draft.searchable ? 'search' : 'local'}
                  onChange={(e) =>
                    edit({
                      ...draft,
                      pinned: e.target.value === 'pin',
                      searchable: e.target.value === 'search'
                    })
                  }
                >
                  <option value="local">{t.local}</option>
                  <option value="search">{t.searchable}</option>
                  <option value="pin">{t.pin}</option>
                </select>
              </div>
              {original && (
                <div className="p-2 rounded-lg bg-[var(--hh-well)]">
                  <b>
                    {t.original} · {t[original.kind]}
                  </b>
                  <p className="max-h-32 overflow-auto whitespace-pre-wrap break-words select-text">
                    {original.content}
                  </p>
                </div>
              )}
              <textarea
                className={field + ' resize-y'}
                rows={5}
                maxLength={4000}
                required
                aria-label={t.notes}
                autoFocus
                value={draft.content}
                onChange={(e) => edit({ ...draft, content: e.target.value })}
              />
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[var(--hh-fg-muted)]">
                  {t.hint} · {draft.content.length}/4000
                </span>
                <button
                  type="button"
                  className={btn + ' ml-auto'}
                  onClick={() => {
                    edit(undefined);
                    warn('');
                  }}
                >
                  {t.cancel}
                </button>
                <button className="hh-btn-primary px-3 py-1" disabled={!draft.content.trim()}>
                  {draft.proposalId ? t.accept : t.save}
                </button>
              </div>
            </form>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  className={!activity ? 'hh-btn-primary px-3 py-1' : btn}
                  aria-pressed={!activity}
                  onClick={() => tab(false)}
                >
                  {t.notes}
                </button>
                <button
                  className={activity ? 'hh-btn-primary px-3 py-1' : btn}
                  aria-pressed={activity}
                  onClick={() => tab(true)}
                >
                  {t.activity}
                </button>
                <input
                  className={field + ' flex-1'}
                  placeholder={t.search}
                  value={search}
                  onChange={(e) => query(e.target.value)}
                />
                <button className={btn} onClick={() => void act({ type: 'list' })}>
                  <RefreshCw size={13} />
                  {t.refresh}
                  {dirty ? ' •' : ''}
                </button>
              </div>
              {!activity && pending.length > 0 && (
                <div className="rounded-xl border border-[var(--hh-border)] p-3 space-y-2">
                  <strong>
                    {t.suggestions} · {pending.length}
                  </strong>
                  <div className="max-h-56 overflow-auto divide-y divide-[var(--hh-border)]">
                    {pending.map((p) => {
                      const prior = data?.notes.find((n) => n.id === p.targetId);
                      const stale =
                        !!p.targetId &&
                        (!prior ||
                          prior.updatedAt !== p.targetUpdatedAt ||
                          (!prior.pinned && !prior.searchable));
                      return (
                        <article key={p.id} className="py-2 space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <b>{t[p.kind]}</b>
                            <span>
                              @{p.handle} · {p.model}
                            </span>
                            <time>{new Date(p.createdAt).toLocaleString(locale)}</time>
                            <button
                              className={btn + ' ml-auto'}
                              onClick={() =>
                                void act({ type: 'dismiss', id: p.id, revision: data!.revision })
                              }
                            >
                              {t.dismiss}
                            </button>
                            <button
                              className="hh-btn-primary px-2 py-1"
                              disabled={stale}
                              onClick={() =>
                                edit({
                                  id: p.targetId,
                                  proposalId: p.id,
                                  kind: p.kind,
                                  content: p.content,
                                  pinned: prior?.pinned ?? false,
                                  searchable: prior?.searchable ?? false
                                })
                              }
                            >
                              {t.review}
                            </button>
                          </div>
                          {stale && <p className="text-red-500">{t.stale}</p>}
                          <p className="whitespace-pre-wrap break-words select-text max-h-28 overflow-auto">
                            {p.content}
                          </p>
                        </article>
                      );
                    })}
                  </div>
                </div>
              )}
              {activity && data?.incomplete && <p>{t.incomplete}</p>}
              <div className="max-h-72 overflow-auto divide-y divide-[var(--hh-border)]">
                {!(activity ? rows : notes).length && (
                  <p className="text-[var(--hh-fg-muted)] py-2">{t.empty}</p>
                )}
                {activity
                  ? rows.map((x, i) => {
                      const headline = [
                        x.conversation,
                        x.task,
                        '@' + x.assignee,
                        x.status && t[x.status],
                        x.isolated && (x.integrated ? t.applied : t.isolated)
                      ]
                        .filter(Boolean)
                        .join(' · ');
                      const content = [headline, x.title, x.files.join(', '), x.output]
                        .filter(Boolean)
                        .join('\n');
                      return (
                        <article key={i} className="py-2 space-y-1 break-words">
                          <div className="flex flex-wrap items-center gap-2">
                            <strong>{headline}</strong>
                            <time>{new Date(x.createdAt).toLocaleString(locale)}</time>
                            <button
                              className={btn + ' ml-auto'}
                              onClick={() =>
                                edit({ kind: 'handoff', pinned: false, content: content.slice(0, 4000) })
                              }
                            >
                              {t.draft}
                            </button>
                          </div>
                          <p>{x.title}</p>
                          <code className="break-all">{x.files.join(' · ')}</code>
                          {x.output && (
                            <details>
                              <summary className="cursor-pointer">{t.handoff}</summary>
                              <p className="whitespace-pre-wrap select-text">{x.output}</p>
                            </details>
                          )}
                        </article>
                      );
                    })
                  : notes.map((x) => (
                      <article key={x.id} className="space-y-1 py-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <b className="text-[var(--hh-accent)]">{t[x.kind]}</b>
                          <span>{x.pinned ? t.pin : x.searchable ? t.searchable : t.local}</span>
                          <time>{new Date(x.updatedAt).toLocaleString(locale)}</time>
                          <button className={btn + ' ml-auto'} onClick={() => edit(x)}>
                            {t.edit}
                          </button>
                          <button
                            className={btn}
                            onClick={() => {
                              if (window.confirm(t.confirm))
                                void act({ type: 'remove', id: x.id, revision: data!.revision });
                            }}
                          >
                            {t.remove}
                          </button>
                        </div>
                        <p className="whitespace-pre-wrap break-words select-text">{x.content}</p>
                      </article>
                    ))}
              </div>
            </>
          )}
        </fieldset>
      )}
    </section>
  );
}
