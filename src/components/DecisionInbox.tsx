import { useEffect, useState } from 'react';
import { ChevronDown, Inbox } from 'lucide-react';
import type { AgentTask, PaneState } from '../types';
import type { QuestionSet } from '../../shared/questions';
import { useI18n } from '../i18n';

const labels = {
  'zh-CN': ['待处理','待回答','待审批','确认计划','待验收','需要接管','推荐','可多选','其他回答或补充','输入回答','补充说明（可选）','提交回答','未提交，请检查回答或刷新状态','回答只用于对话，不授予操作权限。'],
  'zh-TW': ['待處理','待回答','待審批','確認計畫','待驗收','需要接管','推薦','可多選','其他回答或補充','輸入回答','補充說明（選填）','提交回答','未提交，請檢查回答或重新整理狀態','回答只用於對話，不授予操作權限。'],
  'en-US': ['Inbox','Questions','Approval','Review plan','Review task','Needs attention','Recommended','Multiple choices','Other or additional details','Your answer','Note (optional)','Submit answers','Not submitted. Check answers or refresh.','Answers do not authorize tool use.'],
  'ja-JP': ['要対応','回答待ち','承認待ち','計画の確認','タスクの検収','対応が必要','推奨','複数選択可','その他・補足','回答を入力','補足（任意）','回答を送信','未送信です。回答や状態を確認してください。','回答によって操作権限は付与されません。']
};

type Draft = {answers:{choices:number[];text:string}[]; note:string};
// Live pane state retains the question object while the conversation is in the background.
const drafts = new WeakMap<QuestionSet,Draft>();

export function Questions({
  cid,
  set,
  panes,
  inline = false
}: {
  cid: string;
  set: QuestionSet;
  panes: PaneState[];
  inline?: boolean;
}) {
  const t = labels[useI18n().locale];
  const [answers, change] = useState(() => drafts.get(set)?.answers ?? set.questions.map(() => ({ choices: [] as number[], text: '' })));
  const [note, setNote] = useState(() => drafts.get(set)?.note || '');
  useEffect(() => { drafts.set(set, {answers, note}); }, [answers, note, set]);
  const [busy, lock] = useState(false);
  const [error, warn] = useState(false);
  const pane = panes[0];
  const field = 'rounded-xl border border-[var(--hh-border)] bg-[var(--hh-well)] px-3 py-2 w-full outline-none';
  async function submit() {
    if (!pane.activeRunId || busy) return;
    lock(true);
    try {
      const res = await window.halfHarness.answerQuestions(pane.id, {
        cid, run: pane.activeRunId, id: set.id, answers, note
      });
      warn(!res.ok);
    } catch { warn(true); }
    finally { lock(false); }
  }
  const formBody = (
    <form className="mx-auto max-w-[720px] space-y-3 text-[13px]" onSubmit={ev => { ev.preventDefault(); void submit(); }}>
      {set.questions.map((q, i) => {
        const value = answers[i];
        const patch = (p: Partial<typeof value>) => change(old => old.map((a,j) => j === i ? {...a,...p} : a));
        return <fieldset key={i} className="space-y-2" disabled={busy}>
          <legend className="text-[13px] font-semibold break-words">{i+1}. {q.prompt} {q.multiple && q.options.length > 0 && ' · ' + t[7]}</legend>
          <div className="flex flex-wrap gap-1.5">
            {q.options.map((o,k) => {
              const selected = value.choices.includes(k);
              return <button type="button" key={k} aria-pressed={selected}
                className="max-w-full rounded-xl border border-[var(--hh-border)] px-3 py-2 text-left break-words transition hover:bg-[var(--hh-muted)] aria-pressed:border-[var(--hh-accent)] aria-pressed:bg-[var(--hh-accent-soft)] aria-pressed:text-[var(--hh-accent)]"
                onClick={() => patch({choices: selected ? value.choices.filter(n => n !== k) : q.multiple ? [...value.choices,k] : [k]})}>
                {selected && '✓ '}{o}{k === q.recommended && <span className="ml-2 opacity-75">{t[6]}</span>}
              </button>;
            })}
          </div>
          <textarea className={field} aria-label={q.prompt} rows={1} maxLength={1000} value={value.text}
            placeholder={q.options.length ? t[8] : t[9]} onChange={ev => patch({text:ev.target.value})}/>
        </fieldset>;
      })}
      <textarea className={field} rows={1} aria-label={t[10]} placeholder={t[10]} maxLength={500} value={note} onChange={ev => setNote(ev.target.value)}/>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11.5px] text-[var(--hh-fg-muted)]">{t[13]}</span>
        <button type="submit" className="hh-btn-primary px-4 py-1.5 text-[12.5px] disabled:opacity-50"
          disabled={busy || answers.some(a => !a.choices.length && !a.text.trim())}>{t[11]}</button>
      </div>
      {error && <div role="alert" className="text-[12px] text-[var(--hh-red)]">{t[12]}</div>}
    </form>
  );
  if (inline) {
    return (
      <div data-decision className="space-y-3">
        <div className="flex items-center gap-2 text-[13px] font-semibold" style={{ color: 'var(--hh-accent)' }}>
          <Inbox size={15} />
          <span>{t[1]} · {panes.map(p => '@' + p.handle).join(' ')}</span>
        </div>
        {formBody}
      </div>
    );
  }
  return <details data-decision open className="group rounded-xl border border-[var(--hh-border)] bg-[var(--hh-well)] px-3">
    <summary className="cursor-pointer break-words py-2">
      <strong className="text-[var(--hh-accent)]">{t[1]} · {panes.map(p => '@' + p.handle).join(' ')}</strong>
      <span className="group-open:hidden">{' · '}{set.questions[0].prompt}</span>
    </summary>
    <div className="pb-3">{formBody}</div>
  </details>;
}

export default function DecisionInbox({ cid, panes, tasks, openTask, reveal }: {
  cid: string; panes: PaneState[]; tasks: AgentTask[]; openTask: (id: string) => void; reveal: (pid: string) => void;
}) {
  const t = labels[useI18n().locale];
  const sets = new Map(panes.flatMap(p => (p.questions || []).map(s => [s.id, s] as const)));
  const rows = panes.flatMap(p => {
    const actions: { title: string; open: () => void }[] = [];
    const row = (label: string) => actions.push({title: '@' + p.handle + ' · ' + label, open: () => reveal(p.id)});
    if (p.pendingApproval) row(t[2] + ' · ' + p.pendingApproval.summary);
    if (p.executionMode === 'plan' && !p.running && p.plan?.steps.length) row(t[3] + ' · ' + (p.plan.title || p.model));
    if (p.hasPausedInbox && !p.running) row(t[5]);
    return actions;
  });
  for (const task of tasks) rows.push({
    title: (task.status === 'reviewing' ? t[4] : t[5]) + ' · ' + task.title, open: () => openTask(task.id)
  });
  return <details className="px-3 py-1.5" open={sets.size > 0}>
    <summary className="flex cursor-pointer items-center gap-2 font-medium text-[var(--hh-accent)]">
      <Inbox size={15}/>{t[0]} · {sets.size + rows.length}
      {!sets.size && <span className="truncate">{rows[0]?.title}</span>}<ChevronDown size={13}/>
    </summary>
    <div className="mt-2 space-y-1">
      {[...sets.values()].map(set => <Questions key={set.id} cid={cid} set={set}
        panes={panes.filter(p => p.questions?.some(s => s.id === set.id))}/>)}
      {rows.map((r,i) => <button key={i} type="button" className="block w-full truncate rounded-lg px-3 py-2 text-left hover:bg-[var(--hh-well)]"
        onClick={r.open}>{r.title}</button>)}
    </div>
  </details>;
}
