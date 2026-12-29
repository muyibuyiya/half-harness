import { Interruptions } from './RuntimeControls';
import { Workspaces, useWorkspaceLabels, type Bind } from './Workspaces';
import type { WorktreeInfo } from '../types';
import { CheckReport, ReviewActions, VerificationFields, readPlan } from './TaskVerification';
import { lazy, Suspense, useEffect, useState } from 'react';
import { ChevronDown, ListChecks, Plus } from 'lucide-react';
import { useI18n } from '../i18n';
import type { AgentTask, PaneState, TaskAction } from '../types';

const DecisionInbox = lazy(() => import('./DecisionInbox'));
const messages = {
  'zh-CN': {
    tasks: '任务',
    newTask: '新建任务',
    description: '描述要完成的工作',
    assignee: '执行分屏',
    priority: '优先级',
    low: '低',
    normal: '普通',
    high: '高',
    parent: '父任务',
    none: '无',
    dependencies: '依赖任务',
    criteria: '验收条件',
    create: '创建并排队',
    cancel: '取消',
    accept: '验收通过',
    retry: '重新执行',
    help: '依赖全部验收后才会运行。重试不会撤回已有修改。',
    pending: '排队中',
    blocked: '等待依赖',
    running: '运行中',
    reviewing: '待验收',
    completed: '已完成',
    failed: '失败',
    cancelled: '已取消',
    paused: '已暂停',
    deliveries: '交付记录',
    reassign: '重新分配',
    ready: '已就绪的任务将自动执行。'
  },
  'zh-TW': {
    tasks: '任務',
    newTask: '新增任務',
    description: '描述要完成的工作',
    assignee: '執行窗格',
    priority: '優先順序',
    low: '低',
    normal: '一般',
    high: '高',
    parent: '父任務',
    none: '無',
    dependencies: '相依任務',
    criteria: '驗收條件',
    create: '建立並排隊',
    cancel: '取消',
    accept: '驗收通過',
    retry: '重新執行',
    help: '相依任務全部驗收後才會執行。重試不會復原現有變更。',
    pending: '排隊中',
    blocked: '等待相依任務',
    running: '執行中',
    reviewing: '待驗收',
    completed: '已完成',
    failed: '失敗',
    cancelled: '已取消',
    paused: '已暫停',
    deliveries: '交付紀錄',
    reassign: '重新分配',
    ready: '已就緒的任務會自動執行。'
  },
  'en-US': {
    tasks: 'Tasks',
    newTask: 'New task',
    description: 'Describe the work',
    assignee: 'Assigned pane',
    priority: 'Priority',
    low: 'Low',
    normal: 'Normal',
    high: 'High',
    parent: 'Parent',
    none: 'None',
    dependencies: 'Dependencies',
    criteria: 'Acceptance criteria',
    create: 'Queue task',
    cancel: 'Cancel',
    accept: 'Accept',
    retry: 'Run again',
    help: 'Dependencies require acceptance. Retrying keeps previous changes.',
    pending: 'Queued',
    blocked: 'Blocked',
    running: 'Running',
    reviewing: 'Review',
    completed: 'Completed',
    failed: 'Failed',
    cancelled: 'Cancelled',
    paused: 'Paused',
    deliveries: 'Deliveries',
    reassign: 'Reassign',
    ready: 'Ready tasks run automatically.'
  },
  'ja-JP': {
    tasks: 'タスク',
    newTask: '新規タスク',
    description: '作業の内容',
    assignee: '担当ペイン',
    priority: '優先度',
    low: '低',
    normal: '通常',
    high: '高',
    parent: '親タスク',
    none: 'なし',
    dependencies: '依存タスク',
    criteria: '受け入れ条件',
    create: 'キューに追加',
    cancel: 'キャンセル',
    accept: '承認',
    retry: '再実行',
    help: '依存先の承認後に実行します。再試行しても変更は残ります。',
    pending: '待機中',
    blocked: '依存先待ち',
    running: '実行中',
    reviewing: '要確認',
    completed: '完了',
    failed: '失敗',
    cancelled: 'キャンセル済み',
    paused: '一時停止',
    deliveries: '成果物',
    reassign: '再割り当て',
    ready: '準備ができたタスクは自動的に実行されます。'
  }
};
const levels = ['low', 'normal', 'high'] as const;
const field = 'rounded-lg border border-[var(--hh-border)] bg-[var(--hh-well)] px-2 py-1.5 min-w-0';
const btn = 'hh-btn-secondary px-3 py-1';
const primary = 'hh-btn-primary px-3 py-1';

export function TaskPanel({
  id,
  panes,
  bind,
  reveal,
  background,
  showBackground,
  draft,
  alwaysShow = true
}: {
  id: string;
  panes: PaneState[];
  bind: Bind;
  reveal: (id: string) => void;
  background: number;
  showBackground: () => void;
  draft: (pane: string, text: string) => void;
  alwaysShow?: boolean;
}) {
  const w = useWorkspaceLabels();
  const [items, setItems] = useState<WorktreeInfo[]>([]);
  const [hasInterruptions, setHasInterruptions] = useState(false);
  useEffect(() => {
    let current = true;
    void window.halfHarness
      .workspaceAction(id, { type: 'list' })
      .then((res) => {
        if (current) setItems(res.items);
      })
      .catch((e) => warn(String(e)));
    void window.halfHarness
      .interruptions?.(id)
      .then((list) => {
        if (current) setHasInterruptions(Array.isArray(list) && list.length > 0);
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [id]);
  const locale = useI18n().locale;
  const t = messages[locale];
  const [tasks, setTasks] = useState<AgentTask[]>([]);
  const [open, expand] = useState(false);
  const [adding, add] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, warn] = useState('');
  useEffect(() => {
    let current = true;
    const off = window.halfHarness.onAgentEvent((event) => {
      if (event.type === 'tasks_updated' && event.conversationId === id) {
        current = false;
        setTasks(event.tasks);
      }
    });
    window.halfHarness
      .listTasks(id)
      .then((rows) => {
        if (current) setTasks(rows);
      })
      .catch((e) => warn(String(e)));
    return () => {
      current = false;
      off();
    };
  }, [id]);

  async function act(action: TaskAction) {
    setBusy(true);
    warn('');
    try {
      await window.halfHarness.taskAction(id, action);
      if (action.type === 'create') add(false);
    } catch (e) {
      warn(String(e));
    } finally {
      setBusy(false);
    }
  }
  const options = panes.map((p) => (
    <option key={p.id} value={p.handle}>
      @{p.handle} · {p.model}
    </option>
  ));
  const failed = tasks.filter((x) => x.status === 'failed').length;
  const paused = tasks.filter((x) => x.status === 'paused').length;
  const review = tasks.filter((x) => x.status === 'reviewing').length;
  const attention = tasks.filter(x => ['reviewing','failed','paused'].includes(x.status));
  const inbox = attention.length > 0 || panes.some(p => p.pendingApproval || (panes.length > 1 && p.questions?.length) ||
    (!p.running && (p.hasPausedInbox || (p.executionMode === 'plan' && p.plan?.steps.length))));
  const openTask = (task: string) => {
    expand(true);
    requestAnimationFrame(() => {
      const details = document.getElementById('task-record-' + task);
      if (details instanceof HTMLDetailsElement) {
        details.open = true;
        details.scrollIntoView({ block: 'nearest' });
      }
    });
  };
  const compact = !background && !alwaysShow && tasks.length === 0 && items.length === 0 && !hasInterruptions && !open && !adding;
  if (!inbox && compact) {
    return null;
  }
  return (
    <section className="shrink-0 max-h-[45%] overflow-y-auto text-xs border-b border-[var(--hh-border)]">
      {inbox && <Suspense fallback={null}><DecisionInbox cid={id} panes={panes} tasks={attention} openTask={openTask} reveal={reveal}/></Suspense>}
      <Interruptions
        tasks={tasks}
        id={id}
        panes={panes}
        draft={draft}
        openTask={openTask}
      />
      <div className={compact ? "hidden" : "flex flex-wrap items-center px-3 py-1.5 gap-2"}>
        <button
          className="flex gap-2 items-center font-medium"
          aria-expanded={open}
          onClick={() => expand(!open)}
        >
          <ListChecks size={15} />
          {t.tasks}{' '}
          <span>
            {tasks.filter((x) => x.status === 'completed').length}/{tasks.length}
          </span>
          {review > 0 && (
            <span className="text-[var(--hh-accent)]">
              {review} {t.reviewing}
            </span>
          )}
          {failed > 0 && <span style={{color:'var(--hh-red)'}}>{failed} {t.failed}</span>}
          {paused > 0 && <span>{paused} {t.paused}</span>}
          <ChevronDown size={14} className={open ? 'rotate-180' : ''} />
        </button>
        {background > 0 && <button type="button" className="text-[var(--hh-accent)]" onClick={showBackground}>
          {{'zh-CN':'后台进程','zh-TW':'背景程序','ja-JP':'バックグラウンド','en-US':'Background processes'}[locale]} · {background}
        </button>}
        <Workspaces {...{ id, panes, bind, items, setItems }} />
        <button
          className={btn + ' ml-auto'}
          onClick={() => {
            expand(true);
            add(true);
          }}
        >
          <Plus size={13} />
          {t.newTask}
        </button>
      </div>

      {error && (
        <div className="text-red-500 px-4 py-2" role="alert">
          {error}
        </div>
      )}
      {open && (
        <div className="px-4 pb-3 space-y-2">
          <p className="text-[var(--hh-fg-secondary)]">
            {t.ready} {t.help}
          </p>
          {adding && (
            <form
              className="grid gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const data = new FormData(e.currentTarget);
                const value = (key: string) => String(data.get(key) ?? '');
                void act({
                  type: 'create',
                  spec: {
                    workspaceId: value('workspace') || undefined,
                    deliverable: data.has('report') ? 'report' : 'code',
                    verification: readPlan(data),
                    title: value('title'),
                    criteria: value('criteria'),
                    assignee: value('assignee'),
                    parentId: value('parent') || undefined,
                    priority: value('priority') as AgentTask['priority'],
                    dependencies: data.getAll('deps').map(String)
                  }
                });
              }}
            >
              <textarea
                className={field}
                name="title"
                aria-label={t.description}
                placeholder={t.description}
                maxLength={4000}
                required
                rows={2}
              />
              <input
                className={field}
                name="criteria"
                aria-label={t.criteria}
                placeholder={t.criteria}
                maxLength={2000}
              />
              <div className="flex flex-wrap items-center gap-2">
                <select
                  className={field + ' max-w-full'}
                  name="assignee"
                  aria-label={t.assignee}
                  required
                >
                  {options}
                </select>
                <select className={field} name="workspace" aria-label={w.title}>
                  <option value="">{w.inherit}</option>
                  <option value="main">{w.main}</option>
                  {items.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.branch}
                    </option>
                  ))}
                </select>
                <label className="inline-flex cursor-pointer select-none items-center gap-1.5 rounded-full px-2 py-1 text-[12px]" style={{ color: 'var(--hh-fg-secondary)' }}>
                  <input type="checkbox" name="report" className="h-3.5 w-3.5 accent-[var(--hh-accent)]" />
                  <span>{w.report}</span>
                </label>
                <select className={field} name="priority" aria-label={t.priority} defaultValue="normal">
                  {levels.map((v) => (
                    <option key={v} value={v}>
                      {t.priority} · {t[v]}
                    </option>
                  ))}
                </select>
                <select className={field + ' max-w-full'} name="parent" aria-label={t.parent}>
                  <option value="">
                    {t.parent} · {t.none}
                  </option>
                  {tasks.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.id} · {x.title.slice(0, 32)}
                    </option>
                  ))}
                </select>
              </div>
              <VerificationFields />
              {tasks.length > 0 && (
                <fieldset className="flex flex-wrap gap-2">
                  <legend>{t.dependencies}</legend>
                  {tasks.map((x) => (
                    <label key={x.id} title={x.title} className="flex gap-1">
                      <input name="deps" type="checkbox" value={x.id} />
                      {x.id}
                    </label>
                  ))}
                </fieldset>
              )}
              <div className="flex gap-2">
                <button disabled={busy} className={primary}>
                  {t.create}
                </button>
                <button className={btn} type="button" onClick={() => add(false)}>
                  {t.cancel}
                </button>
              </div>
            </form>
          )}
          {tasks
            .slice()
            .reverse()
            .map((task) => (
              <details
                id={'task-record-' + task.id}
                key={task.id}
                className="border-t border-[var(--hh-border)] pt-2"
              >
                <summary className="cursor-pointer break-words">
                  <b>
                    {task.id} · {t[task.status]}
                  </b>
                  　@{task.assignee} · {t[task.priority]}　{task.title.slice(0, 90)}
                </summary>
                <div className="pl-3 py-2 grid gap-2 break-words">
                  <p className="whitespace-pre-wrap">{task.title}</p>
                  <p>
                    {task.workspaceId
                      ? items.find((x) => x.id === task.workspaceId)?.branch ?? w.missing
                      : w.main}
                    {task.deliverable === 'report' && ' · ' + w.report}
                    {task.workspaceId &&
                      task.status === 'completed' &&
                      task.deliverable !== 'report' &&
                      (task.integratedAt ? (
                        ' · ' + w.done
                      ) : (
                        <>
                          {' '}
                          · {w.pending}{' '}
                          <button
                            className={btn}
                            disabled={busy}
                            onClick={() => void act({ type: 'reopen', id: task.id })}
                          >
                            {w.reopen}
                          </button>
                        </>
                      ))}
                  </p>
                  {task.parentId && (
                    <p>
                      {t.parent} · {task.parentId}
                    </p>
                  )}
                  {!!task.dependencies.length && (
                    <p>
                      {t.dependencies} · {task.dependencies.join(', ')}
                    </p>
                  )}
                  {task.criteria && (
                    <p>
                      {t.criteria} · {task.criteria}
                    </p>
                  )}
                  {task.attempts.map((a, i) => (
                    <div className={field} key={i}>
                      <b>
                        {t.deliveries} {i + 1} · @{a.assignee} · {a.model} ·{' '}
                        {new Date(a.startedAt).toLocaleString()}
                      </b>
                      <p className="whitespace-pre-wrap break-all">{a.output}</p>
                      <p className="text-red-500">{a.error}</p>
                      {a.report && <CheckReport report={a.report} />}
                      {a.files?.map((f) => (
                        <p key={f} className="font-mono">
                          {f}
                        </p>
                      ))}
                    </div>
                  ))}
                  {task.status !== 'completed' && (
                    <div className="flex flex-wrap gap-2">
                      {task.status === 'reviewing' && (
                        <ReviewActions
                          key={task.attempts.at(-1)?.report?.id ?? 'manual'}
                          task={task}
                          busy={busy}
                          act={act}
                          verify={(request) => {
                            warn('');
                            void window.halfHarness
                              .verifyTask(id, request)
                              .catch((e) => warn(String(e)));
                          }}
                        />
                      )}
                      {task.status !== 'running' &&
                        task.attempts.at(-1)?.report?.status !== 'running' && (
                          <form
                            className="flex flex-wrap gap-2"
                            onSubmit={(e) => {
                              e.preventDefault();
                              void act({
                                type: 'retry',
                                id: task.id,
                                assignee: String(new FormData(e.currentTarget).get('target'))
                              });
                            }}
                          >
                            <select
                              name="target"
                              aria-label={t.assignee}
                              className={field + ' max-w-full'}
                              defaultValue={task.assignee}
                            >
                              {options}
                            </select>
                            <button disabled={busy} className={btn}>
                              {task.status === 'blocked' || task.status === 'pending'
                                ? t.reassign
                                : t.retry}
                            </button>
                          </form>
                        )}
                      {task.status !== 'cancelled' &&
                        task.attempts.at(-1)?.report?.status !== 'running' && (
                          <button
                            disabled={busy}
                            className={btn}
                            onClick={() => act({ type: 'cancel', id: task.id })}
                          >
                            {t.cancel}
                          </button>
                        )}
                    </div>
                  )}
                </div>
              </details>
            ))}
        </div>
      )}
    </section>
  );
}
