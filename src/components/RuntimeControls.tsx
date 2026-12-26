import { useEffect, useState } from 'react';
import { runtimeLimits, defaultLimits } from '../../shared/runtimeLimits';
import { useI18n } from '../i18n';
import type { AgentTask, HarnessConfig, InterruptedRun, PaneState, RuntimeLimits } from '../types';

const settings = {
  'zh-CN': [
    '并发上限',
    '同时执行的分屏',
    '单个模型端点',
    '每个会话的委派任务',
    '自动化',
    'Shell 命令',
    '有任务时关闭窗口先询问',
    '恢复默认值'
  ],
  'zh-TW': [
    '並行上限',
    '同時執行的窗格',
    '單一模型端點',
    '各對話的委派任務',
    '自動化',
    'Shell 命令',
    '有任務時關閉視窗先詢問',
    '還原預設'
  ],
  'en-US': [
    'Concurrency limits',
    'Active panes',
    'Per endpoint',
    'Delegations per chat',
    'Automations',
    'Shell commands',
    'Ask before closing with active work',
    'Reset defaults'
  ],
  'ja-JP': [
    '同時実行上限',
    '実行中のペイン',
    '接続先ごと',
    '会話ごとの委任',
    '自動化',
    'シェルコマンド',
    '実行中は閉じる前に確認',
    '既定値に戻す'
  ]
};
export function RuntimeSettings({
  config,
  update,
  Toggle
}: {
  Toggle: React.FC<{ checked: boolean; onChange: (v: boolean) => void }>;
  config: HarnessConfig;
  update: (patch: Partial<HarnessConfig>) => Promise<void>;
}) {
  const t = settings[useI18n().locale];
  const limits = runtimeLimits(config.runtimeLimits);
  return (
    <div className="border-t border-[var(--hh-divider)] px-4 py-3 text-xs space-y-3">
      <div className="flex items-center justify-between gap-4 text-[13px] font-medium">
        {t[6]}
        <Toggle
          checked={config.askBeforeBackground !== false}
          onChange={(v) => void update({ askBeforeBackground: v })}
        />
      </div>
      <div className="flex items-center justify-between">
        <b>{t[0]}</b>
        <button
          type="button"
          className="hh-btn-secondary px-2 py-1"
          onClick={() => void update({ runtimeLimits: defaultLimits })}
        >
          {t[7]}
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {(Object.keys(limits) as (keyof RuntimeLimits)[]).map((key, i) => (
          <label className="flex justify-between items-center gap-1" key={key}>
            {t[i + 1]}
            <select
              className="rounded-lg bg-[var(--hh-well)] px-2 py-1"
              value={limits[key]}
              onChange={(e) =>
                void update({ runtimeLimits: { ...limits, [key]: Number(e.target.value) } })
              }
            >
              {Array.from({ length: 64 }, (_, n) => (
                <option key={n} value={n + 1}>
                  {n + 1}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
    </div>
  );
}

const copy = {
  'zh-CN': [
    '执行中断',
    '完成的工具调用',
    '结果待核对',
    '继续草稿',
    '原请求草稿',
    '查看任务',
    '清除记录',
    '请先检查工作区和运行中的命令。上次执行被中断，核对已有修改及未完成事项后再继续，不要重复执行结果未知的操作。',
    '清除记录不会还原文件。'
  ],
  'zh-TW': [
    '執行中斷',
    '完成的工具呼叫',
    '結果待確認',
    '繼續草稿',
    '原請求草稿',
    '檢視任務',
    '清除紀錄',
    '請先檢查工作區和執行中的命令，確認修改後再繼續，不要重複執行結果未知的操作。',
    '清除紀錄不會還原檔案。'
  ],
  'en-US': [
    'Interrupted run',
    'Finished tools',
    'Check outcome',
    'Draft continuation',
    'Draft original request',
    'View task',
    'Dismiss',
    'Inspect files and active commands first. Resume from the actual state. Avoid repeating operations whose result is unknown.',
    'Dismissing keeps file changes.'
  ],
  'ja-JP': [
    '実行中断',
    '完了したツール',
    '結果を確認',
    '続行案',
    '元の依頼を下書き',
    'タスクを表示',
    '記録を消去',
    '作業領域とコマンドの状態を確認してから続行し、結果不明の処理を繰り返さないでください。',
    '記録を消しても変更は残ります。'
  ]
};
export function Interruptions({
  id,
  panes,
  draft,
  openTask,
  tasks
}: {
  tasks: AgentTask[];
  id: string;
  panes: PaneState[];
  draft: (pane: string, text: string) => void;
  openTask: (id: string) => void;
}) {
  const [rows, set] = useState<InterruptedRun[]>([]);
  const [error, warn] = useState('');
  const { locale } = useI18n();
  const t = copy[locale];
  const resume = {
    'zh-CN': '检查后继续任务',
    'zh-TW': '檢查後繼續任務',
    'en-US': 'Resume after inspection',
    'ja-JP': '確認して再開'
  }[locale];
  useEffect(() => {
    let alive = true;
    const refresh = () =>
      void window.halfHarness
        .interruptions(id)
        .then((items) => {
          if (alive) set(items);
        })
        .catch((e) => {
          if (alive) warn(String(e));
        });
    refresh();
    const off = window.halfHarness.onAgentEvent((e) => {
      if (e.type === 'run_end' && e.conversationId === id) refresh();
    });
    return () => {
      alive = false;
      off();
    };
  }, [id]);
  return (
    <>
      {error && (
        <p role="alert" className="text-red-500">
          {error}
        </p>
      )}
      {rows.map((r) => {
        const pane = panes.find(
          (p) => p.id === r.paneId && !p.running && p.workspaceId === r.workspaceId
        );
        const original = pane?.messages.find((m) => m.id === r.inputId && m.role === 'user')?.content;
        const task = tasks.find(
          (x) =>
            x.id === r.taskId &&
            x.paneId === r.paneId &&
            ['failed', 'paused'].includes(x.status) &&
            (x.attempts.at(-1)?.startedAt ?? Infinity) <= r.updatedAt
        );
        const btn = 'hh-btn-secondary px-2 py-1';
        return (
          <div key={r.runId} className="m-2 rounded-xl border border-amber-500/40 p-3 space-y-2">
            <p className="font-medium">
              {t[0]} · @{r.handle} {r.taskId} · {new Date(r.updatedAt).toLocaleString()} · {t[1]}{' '}
              {r.completed}
            </p>
            {r.pending.length > 0 && (
              <p>
                {t[2]} · {r.pending.join(', ')}
              </p>
            )}
            {r.files.length > 0 && <code className="break-all select-text">{r.files.join(' · ')}</code>}
            <div className="flex items-center flex-wrap gap-2">
              {task && (
                <button
                  className={btn}
                  onClick={async () => {
                    if (!window.confirm(resume + ' · ' + task.id + '?\n' + t[7])) return;
                    try {
                      await window.halfHarness.taskAction(id, {
                        type: 'retry',
                        id: task.id,
                        resumeId: r.runId
                      });
                      set((prev) => prev.filter((x) => x.runId !== r.runId));
                    } catch (e) {
                      warn(String(e));
                    }
                  }}
                >
                  {resume}
                </button>
              )}
              {r.taskId ? (
                <button className={btn} onClick={() => openTask(r.taskId!)}>
                  {t[5]}
                </button>
              ) : (
                pane && (
                  <>
                    <button
                      className={btn}
                      onClick={() =>
                        draft(
                          pane.id,
                          [t[7], r.pending.join(', '), r.files.join(', ')].filter(Boolean).join('\n')
                        )
                      }
                    >
                      {t[3]}
                    </button>
                    {original && (
                      <button className={btn} onClick={() => draft(pane.id, original)}>
                        {t[4]}
                      </button>
                    )}
                  </>
                )
              )}
              <button
                className={btn}
                title={t[8]}
                onClick={() =>
                  void window.halfHarness
                    .interruptions(id, r.runId)
                    .then(set)
                    .catch((e) => warn(String(e)))
                }
              >
                {t[6]}
              </button>
            </div>
          </div>
        );
      })}
    </>
  );
}
