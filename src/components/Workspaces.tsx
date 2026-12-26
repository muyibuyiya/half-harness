import { useState } from 'react';
import { GitBranch } from 'lucide-react';
import { useI18n } from '../i18n';
import type { PaneState, WorkspaceAction, WorkspaceResult, WorktreeInfo } from '../types';

export function useWorkspaceLabels() {
  const { locale } = useI18n();
  const label = (cn: string, tw: string, en: string, ja: string) =>
    ({ 'zh-CN': cn, 'zh-TW': tw, 'en-US': en, 'ja-JP': ja }[locale]);
  return {
    title: label('工作区', '工作區', 'Workspaces', '作業領域'),
    main: label('共享主目录', '共用主目錄', 'Shared directory', '共有ディレクトリ'),
    inherit: label('跟随分屏', '跟隨窗格', 'Use pane default', 'ペインに従う'),
    create: label('创建隔离区', '建立隔離區', 'Create worktree', '作業ツリーを作成'),
    copy: label(
      '包含本地改动和未跟踪文件',
      '包含本機變更和未追蹤檔案',
      'Include local changes and untracked files',
      'ローカル変更と未追跡ファイルを含む'
    ),
    help: label(
      '需 Git 根目录。新分支从 HEAD 创建，忽略文件和依赖不会自动复制。工作区隔离不限制 Shell 的系统访问。右侧 Git 面板仍指向主目录。',
      '需 Git 根目錄。從 HEAD 建立，略過忽略檔案，不自動安裝依賴。Shell 仍可存取系統。右側 Git 面板指向主目錄。',
      'Requires a Git root. Starts at HEAD without ignored files or dependency setup. Shell access is not sandboxed. The Git sidebar stays on the main directory.',
      'Git ルートが必要です。HEAD から作成し、無視ファイルのコピーや依存関係の設定は行いません。シェルはサンドボックス外です。Git パネルは共有側です。'
    ),
    preview: label('审核差异', '檢視差異', 'Review changes', '差分を確認'),
    undo: label('撤回上次应用', '復原上次套用', 'Undo last application', '直前の反映を取り消す'),
    confirmUndo: label(
      '确认还原上次应用前的主目录文件？',
      '確定還原上次套用前的主目錄檔案？',
      'Restore shared files to the pre-application checkpoint?',
      '反映前の共有ファイルを復元しますか？'
    ),
    confirmEmpty: label(
      '确认无差异并放行依赖',
      '確認無差異並放行相依任務',
      'Confirm no changes and release dependencies',
      '変更なしを確認し依存を解除'
    ),
    apply: label(
      '确认应用到主目录（不暂存）',
      '確認套用至主目錄（不暫存）',
      'Apply to shared directory (unstaged)',
      '共有側に反映（ステージなし）'
    ),
    empty: label('没有差异', '沒有差異', 'No changes', '変更なし'),
    done: label('已应用', '已套用', 'Applied', '反映済み'),
    pending: label('待应用', '待套用', 'Awaiting application', '未反映'),
    reopen: label('重新验收', '重新驗收', 'Reopen review', '再確認'),
    report: label(
      '仅报告（验收后直接放行依赖）',
      '僅報告（驗收後直接放行相依任務）',
      'Report only (release dependencies on acceptance)',
      '報告のみ（承認で依存を解除）'
    ),
    missing: label('工作区不可用', '工作區無法使用', 'Unavailable', '利用不可')
  };
}
export type Bind = (pane: string, workspace?: string) => void;
export function Workspaces({
  id,
  panes,
  items,
  setItems,
  bind
}: {
  id: string;
  panes: PaneState[];
  items: WorktreeInfo[];
  setItems: (x: WorktreeInfo[]) => void;
  bind: Bind;
}) {
  const t = useWorkspaceLabels();
  const [open, toggle] = useState(false);
  const [busy, wait] = useState(false);
  const [error, warn] = useState('');
  const [review, show] = useState<WorkspaceResult['review']>();
  const [done, applied] = useState('');
  async function act(action: WorkspaceAction) {
    wait(true);
    warn('');
    applied('');
    show(undefined);
    try {
      const res = await window.halfHarness.workspaceAction(id, action);
      setItems(res.items);
      show(res.review);
      if (res.applied) applied(t.done);
    } catch (e) {
      warn(String(e));
    } finally {
      wait(false);
    }
  }
  const field = 'min-w-0 rounded-md border border-[var(--hh-border)] bg-[var(--hh-well)] px-2 py-1';
  const btn = 'hh-btn-secondary px-2 py-1';
  return (
    <div className="contents">
      <button
        className={btn}
        aria-expanded={open}
        onClick={() => {
          toggle(!open);
          if (!open) void act({ type: 'list' });
        }}
      >
        <GitBranch size={13} />
        {t.title}
        {panes.some((p) => p.workspaceId) && (
          <span className="max-w-48 truncate text-[var(--hh-accent)]">
            {panes
              .filter((p) => p.workspaceId)
              .map(
                (p) =>
                  '@' +
                  p.handle +
                  ' · ' +
                  (items.find((x) => x.id === p.workspaceId)?.branch ?? t.missing)
              )
              .join(' / ')}
          </span>
        )}
      </button>
      {open && (
        <fieldset disabled={busy} className="basis-full min-w-0 order-last space-y-2 py-1">
          <div className="flex flex-wrap gap-2">
            {panes.map((p) => (
              <label key={p.id} className="flex gap-2 items-center max-w-full">
                @{p.handle}
                <select
                  className={field}
                  value={p.workspaceId ?? ''}
                  disabled={p.running}
                  onChange={(e) => bind(p.id, e.target.value || undefined)}
                >
                  <option value="">{t.main}</option>
                  {p.workspaceId && !items.some((x) => x.id === p.workspaceId) && (
                    <option disabled value={p.workspaceId}>
                      {t.missing}
                    </option>
                  )}
                  {items.map((x) => (
                    <option value={x.id} key={x.id}>
                      {x.branch}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <p className="text-[var(--hh-fg-secondary)]">{t.help}</p>
          <form
            className="flex gap-2 items-center flex-wrap"
            onSubmit={(e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              void act({ type: 'create', name: String(data.get('branch')), copy: data.has('copy') });
            }}
          >
            <input
              className={field}
              required
              name="branch"
              placeholder="feature-name"
              aria-label="hh/…"
              maxLength={48}
              pattern="[a-zA-Z0-9][a-zA-Z0-9_\x2d]{0,47}"
            />
            <label>
              <input type="checkbox" name="copy" /> {t.copy}
            </label>
            <button className={btn}>{t.create}</button>
          </form>
          {items.map((x) => (
            <div className="border-t border-[var(--hh-border)] pt-2" key={x.id}>
              <div className="flex items-center gap-2 flex-wrap">
                <b>{x.branch}</b>
                <code className="break-all select-text">{x.directory}</code>
                <button className={btn} onClick={() => void act({ type: 'preview', workspaceId: x.id })}>
                  {t.preview}
                </button>
                {x.undoTag && (
                  <button
                    className={btn}
                    onClick={() => {
                      if (window.confirm(t.confirmUndo))
                        void act({ type: 'undo', workspaceId: x.id, tag: x.undoTag! });
                    }}
                  >
                    {t.undo}
                  </button>
                )}
              </div>
              {review?.id === x.id && (
                <div>
                  <pre className="my-2 max-h-56 overflow-auto select-text rounded-lg bg-[var(--hh-well)] p-2">
                    {review.diff
                      ? review.diff.split('\n').map((line, i) => (
                          <div
                            key={i}
                            className={
                              line.startsWith('+')
                                ? 'text-emerald-500'
                                : line.startsWith('-')
                                ? 'text-red-500'
                                : ''
                            }
                          >
                            {line || ' '}
                          </div>
                        ))
                      : t.empty}
                  </pre>
                  {review.conflict && (
                    <p role="alert" className="text-red-500 break-all">
                      {review.conflict}
                    </p>
                  )}
                  {review.token && (
                    <button
                      className="hh-btn-primary px-3 py-1"
                      onClick={() =>
                        void act({ type: 'apply', workspaceId: x.id, token: review.token! })
                      }
                    >
                      {review.diff ? t.apply : t.confirmEmpty}
                    </button>
                  )}
                </div>
              )}
            </div>
          ))}
          {busy && <span>…</span>}
          {error && (
            <p className="text-red-500 break-all" role="alert">
              {error}
            </p>
          )}
          {done && <p className="select-text">{done}</p>}
        </fieldset>
      )}
    </div>
  );
}
