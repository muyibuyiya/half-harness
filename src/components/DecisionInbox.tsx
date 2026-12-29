import { useEffect, useState } from 'react';
import { Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Inbox, List } from 'lucide-react';
import type { AgentTask, PaneState } from '../types';
import type { QuestionSet } from '../../shared/questions';
import { useI18n } from '../i18n';

const labels = {
  'zh-CN': {
    inbox: '待处理',
    questions: '待回答',
    approval: '待审批',
    reviewPlan: '确认计划',
    reviewTask: '待验收',
    needsAttention: '需要接管',
    recommended: '推荐',
    multiple: '可多选',
    otherPlaceholder: '其他回答或补充',
    answerPlaceholder: '输入回答',
    notePlaceholder: '补充说明（可选）',
    submit: '提交回答',
    submitError: '未提交，请检查回答或刷新状态',
    disclaimer: '回答只用于对话，不授予操作权限。',
    collapse: '收起',
    expand: '展开回答',
    showAll: '全部展开',
    stepView: '分步显示',
    prev: '上一题',
    next: '下一题',
    answeredProgress: (done: number, total: number) => `已答 ${done}/${total}`
  },
  'zh-TW': {
    inbox: '待處理',
    questions: '待回答',
    approval: '待審批',
    reviewPlan: '確認計畫',
    reviewTask: '待驗收',
    needsAttention: '需要接管',
    recommended: '推薦',
    multiple: '可多選',
    otherPlaceholder: '其他回答或補充',
    answerPlaceholder: '輸入回答',
    notePlaceholder: '補充說明（選填）',
    submit: '提交回答',
    submitError: '未提交，請檢查回答或重新整理狀態',
    disclaimer: '回答只用於對話，不授予操作權限。',
    collapse: '收起',
    expand: '展開回答',
    showAll: '全部展開',
    stepView: '分步顯示',
    prev: '上一題',
    next: '下一題',
    answeredProgress: (done: number, total: number) => `已答 ${done}/${total}`
  },
  'en-US': {
    inbox: 'Inbox',
    questions: 'Questions',
    approval: 'Approval',
    reviewPlan: 'Review plan',
    reviewTask: 'Review task',
    needsAttention: 'Needs attention',
    recommended: 'Recommended',
    multiple: 'Multiple choices',
    otherPlaceholder: 'Other or additional details',
    answerPlaceholder: 'Your answer',
    notePlaceholder: 'Note (optional)',
    submit: 'Submit answers',
    submitError: 'Not submitted. Check answers or refresh.',
    disclaimer: 'Answers do not authorize tool use.',
    collapse: 'Collapse',
    expand: 'Answer',
    showAll: 'Show all',
    stepView: 'Step view',
    prev: 'Previous',
    next: 'Next',
    answeredProgress: (done: number, total: number) => `${done}/${total} answered`
  },
  'ja-JP': {
    inbox: '要対応',
    questions: '回答待ち',
    approval: '承認待ち',
    reviewPlan: '計画の確認',
    reviewTask: 'タスクの検収',
    needsAttention: '対応が必要',
    recommended: '推奨',
    multiple: '複数選択可',
    otherPlaceholder: 'その他・補足',
    answerPlaceholder: '回答を入力',
    notePlaceholder: '補足（任意）',
    submit: '回答を送信',
    submitError: '未送信です。回答や状態を確認してください。',
    disclaimer: '回答によって操作権限は付与されません。',
    collapse: '折りたたむ',
    expand: '回答を開く',
    showAll: 'すべて表示',
    stepView: '1問ずつ',
    prev: '前へ',
    next: '次へ',
    answeredProgress: (done: number, total: number) => `${done}/${total} 回答済`
  }
} as const;

type Draft = { answers: { choices: number[]; text: string }[]; note: string };
// Live pane state retains the question object while the conversation is in the background.
const drafts = new WeakMap<QuestionSet, Draft>();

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
  const [answers, change] = useState(
    () => drafts.get(set)?.answers ?? set.questions.map(() => ({ choices: [] as number[], text: '' }))
  );
  const [note, setNote] = useState(() => drafts.get(set)?.note || '');
  useEffect(() => {
    drafts.set(set, { answers, note });
  }, [answers, note, set]);

  const [busy, lock] = useState(false);
  const [error, warn] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);

  const total = set.questions.length;
  const safeStep = Math.min(stepIndex, Math.max(0, total - 1));
  const isAnswered = (idx: number) => {
    const a = answers[idx];
    return Boolean(a && (a.choices.length > 0 || a.text.trim().length > 0));
  };
  const answeredCount = set.questions.reduce((acc, _q, idx) => acc + (isAnswered(idx) ? 1 : 0), 0);
  const allAnswered = answeredCount === total;
  const pane = panes[0];
  const field =
    'rounded-xl border border-[var(--hh-border)] bg-[var(--hh-well)] px-3 py-2 w-full outline-none text-[12.5px]';

  async function submit() {
    if (!pane.activeRunId || busy) return;
    lock(true);
    try {
      const res = await window.halfHarness.answerQuestions(pane.id, {
        cid,
        run: pane.activeRunId,
        id: set.id,
        answers,
        note
      });
      warn(!res.ok);
    } catch {
      warn(true);
    } finally {
      lock(false);
    }
  }

  const renderQuestionFieldset = (i: number) => {
    const q = set.questions[i];
    const value = answers[i];
    const patch = (p: Partial<typeof value>) =>
      change((old) => old.map((a, j) => (j === i ? { ...a, ...p } : a)));
    return (
      <fieldset key={i} className="space-y-2" disabled={busy}>
        <legend className="text-[13px] font-semibold break-words" style={{ color: 'var(--hh-fg)' }}>
          {i + 1}. {q.prompt}
          {q.multiple && q.options.length > 0 && (
            <span className="ml-1.5 text-[11.5px] font-normal" style={{ color: 'var(--hh-fg-muted)' }}>
              · {t.multiple}
            </span>
          )}
        </legend>
        {q.options.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {q.options.map((o, k) => {
              const selected = value.choices.includes(k);
              return (
                <button
                  type="button"
                  key={k}
                  aria-pressed={selected}
                  className="max-w-full rounded-xl border border-[var(--hh-border)] px-3 py-1.5 text-left text-[12.5px] break-words transition hover:bg-[var(--hh-muted)] aria-pressed:border-[var(--hh-accent)] aria-pressed:bg-[var(--hh-accent-soft)] aria-pressed:text-[var(--hh-accent)]"
                  onClick={() =>
                    patch({
                      choices: selected
                        ? value.choices.filter((n) => n !== k)
                        : q.multiple
                          ? [...value.choices, k]
                          : [k]
                    })
                  }
                >
                  {selected && '✓ '}
                  {o}
                  {k === q.recommended && <span className="ml-1.5 text-[11px] opacity-75">{t.recommended}</span>}
                </button>
              );
            })}
          </div>
        )}
        <textarea
          className={field}
          aria-label={q.prompt}
          rows={1}
          maxLength={1000}
          value={value.text}
          placeholder={q.options.length ? t.otherPlaceholder : t.answerPlaceholder}
          onChange={(ev) => patch({ text: ev.target.value })}
        />
      </fieldset>
    );
  };

  if (inline) {
    if (collapsed) {
      return (
        <div
          data-decision
          className="hh-popover-surface flex items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5 text-[12.5px]"
        >
          <button
            type="button"
            onClick={() => setCollapsed(false)}
            className="flex min-w-0 flex-1 items-center gap-2 text-left"
          >
            <Inbox size={15} className="shrink-0" style={{ color: 'var(--hh-accent)' }} />
            <span className="shrink-0 font-semibold" style={{ color: 'var(--hh-accent)' }}>
              {t.questions}
            </span>
            <span
              className="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium"
              style={{ backgroundColor: 'var(--hh-accent-soft)', color: 'var(--hh-accent)' }}
            >
              {t.answeredProgress(answeredCount, total)}
            </span>
            <span className="min-w-0 truncate text-[12px]" style={{ color: 'var(--hh-fg-muted)' }}>
              {set.questions[safeStep]?.prompt}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setCollapsed(false)}
            className="hh-btn-primary inline-flex shrink-0 items-center gap-1 px-3 py-1 text-[12px]"
          >
            <ChevronUp size={13} />
            <span>{t.expand}</span>
          </button>
        </div>
      );
    }

    const useStepper = total > 1 && !showAll;

    return (
      <div data-decision className="hh-popover-surface rounded-[22px] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2 text-[13px] font-semibold">
            <Inbox size={15} className="shrink-0" style={{ color: 'var(--hh-accent)' }} />
            <span style={{ color: 'var(--hh-accent)' }}>
              {t.questions} · {panes.map((p) => '@' + p.handle).join(' ')}
            </span>
            {total > 1 && (
              <span
                className="rounded-full px-2 py-0.5 text-[11px] font-medium"
                style={{ backgroundColor: 'var(--hh-well)', color: 'var(--hh-fg-muted)' }}
              >
                {useStepper ? `${safeStep + 1} / ${total}` : t.answeredProgress(answeredCount, total)}
              </span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {total > 1 && (
              <button
                type="button"
                onClick={() => setShowAll((v) => !v)}
                className="hh-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-[11.5px]"
              >
                <List size={12} />
                <span>{showAll ? t.stepView : t.showAll}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setCollapsed(true)}
              className="hh-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-[11.5px]"
              title={t.collapse}
            >
              <ChevronDown size={13} />
              <span>{t.collapse}</span>
            </button>
          </div>
        </div>

        {useStepper && (
          <div className="mb-3 flex flex-wrap items-center gap-1.5">
            {set.questions.map((_q, idx) => {
              const active = idx === safeStep;
              const done = isAnswered(idx);
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setStepIndex(idx)}
                  className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11.5px] font-medium transition"
                  style={{
                    backgroundColor: active
                      ? 'var(--hh-accent-soft)'
                      : done
                        ? 'var(--hh-well)'
                        : 'transparent',
                    border: `1px solid ${active ? 'var(--hh-accent)' : 'var(--hh-border)'}`,
                    color: active ? 'var(--hh-accent)' : 'var(--hh-fg-secondary)'
                  }}
                >
                  {done && <Check size={11} style={{ color: 'var(--hh-green)' }} />}
                  <span>{idx + 1}</span>
                </button>
              );
            })}
          </div>
        )}

        <form
          className="space-y-3 text-[13px]"
          onSubmit={(ev) => {
            ev.preventDefault();
            void submit();
          }}
        >
          <div className={useStepper ? 'space-y-3' : 'max-h-[38vh] space-y-3 overflow-y-auto pr-1'}>
            {useStepper
              ? renderQuestionFieldset(safeStep)
              : set.questions.map((_q, idx) => renderQuestionFieldset(idx))}
            {(!useStepper || safeStep === total - 1) && (
              <textarea
                className={field}
                rows={1}
                aria-label={t.notePlaceholder}
                placeholder={t.notePlaceholder}
                maxLength={500}
                value={note}
                onChange={(ev) => setNote(ev.target.value)}
              />
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-[11.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
              {t.disclaimer}
            </span>
            <div className="flex items-center gap-1.5">
              {useStepper && safeStep > 0 && (
                <button
                  type="button"
                  onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
                  className="hh-btn-secondary inline-flex items-center gap-1 px-3 py-1.5 text-[12px]"
                >
                  <ChevronLeft size={13} />
                  <span>{t.prev}</span>
                </button>
              )}
              {useStepper && safeStep < total - 1 && (
                <button
                  type="button"
                  onClick={() => setStepIndex((i) => Math.min(total - 1, i + 1))}
                  className={
                    allAnswered
                      ? 'hh-btn-secondary inline-flex items-center gap-1 px-3 py-1.5 text-[12px]'
                      : 'hh-btn-primary inline-flex items-center gap-1 px-3.5 py-1.5 text-[12px]'
                  }
                >
                  <span>{t.next}</span>
                  <ChevronRight size={13} />
                </button>
              )}
              {(!useStepper || safeStep === total - 1 || allAnswered) && (
                <button
                  type="submit"
                  className="hh-btn-primary px-4 py-1.5 text-[12.5px] disabled:opacity-50"
                  disabled={busy || !allAnswered}
                >
                  {t.submit}
                </button>
              )}
            </div>
          </div>
          {error && (
            <div role="alert" className="text-[12px]" style={{ color: 'var(--hh-red)' }}>
              {t.submitError}
            </div>
          )}
        </form>
      </div>
    );
  }

  return (
    <details data-decision className="group rounded-xl border border-[var(--hh-border)] bg-[var(--hh-well)] px-3">
      <summary className="cursor-pointer break-words py-2">
        <strong className="text-[var(--hh-accent)]">
          {t.questions} · {panes.map((p) => '@' + p.handle).join(' ')}
        </strong>
        <span>
          {' · '}
          {set.questions[0].prompt}
        </span>
      </summary>
    </details>
  );
}

export default function DecisionInbox({
  panes,
  tasks,
  openTask,
  reveal
}: {
  cid: string;
  panes: PaneState[];
  tasks: AgentTask[];
  openTask: (id: string) => void;
  reveal: (pid: string) => void;
}) {
  const t = labels[useI18n().locale];
  const rows = panes.flatMap((p) => {
    const actions: { title: string; open: () => void }[] = [];
    const row = (label: string) => actions.push({ title: '@' + p.handle + ' · ' + label, open: () => reveal(p.id) });
    // In multi-pane ensemble mode, show a compact 1-line jump link for pending questions (never duplicate the full form at the top)
    if (panes.length > 1 && p.questions?.length) {
      const firstPrompt = p.questions[0]?.questions[0]?.prompt || '';
      row(`${t.questions}${firstPrompt ? ` · ${firstPrompt}` : ''}`);
    }
    if (p.pendingApproval) row(t.approval + ' · ' + p.pendingApproval.summary);
    if (p.executionMode === 'plan' && !p.running && p.plan?.steps.length) {
      row(t.reviewPlan + ' · ' + (p.plan.title || p.model));
    }
    if (p.hasPausedInbox && !p.running) row(t.needsAttention);
    return actions;
  });
  for (const task of tasks) {
    rows.push({
      title: (task.status === 'reviewing' ? t.reviewTask : t.needsAttention) + ' · ' + task.title,
      open: () => openTask(task.id)
    });
  }
  if (rows.length === 0) return null;
  return (
    <details className="px-3 py-1.5">
      <summary className="flex cursor-pointer items-center gap-2 font-medium text-[var(--hh-accent)]">
        <Inbox size={15} />
        {t.inbox} · {rows.length}
        <span className="truncate">{rows[0]?.title}</span>
        <ChevronDown size={13} />
      </summary>
      <div className="mt-2 space-y-1">
        {rows.map((r, i) => (
          <button
            key={i}
            type="button"
            className="block w-full truncate rounded-lg px-3 py-2 text-left hover:bg-[var(--hh-well)]"
            onClick={r.open}
          >
            {r.title}
          </button>
        ))}
      </div>
    </details>
  );
}
