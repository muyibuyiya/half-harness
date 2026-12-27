import { ListPlus, CornerDownRight, Pencil, ArrowRight, Trash2 } from 'lucide-react';
import { useI18n } from '../i18n';
import type { PaneState, QueuedPrompt, QueueAction } from '../types';

const labels = {
  'zh-CN': [
    '待发送',
    '撤回编辑',
    '立即发送',
    '移除',
    '当前轮次会被中断，已执行的操作不会撤销。确认立即发送这条消息？',
    '图片',
    '队列已暂停，可立即发送或撤回编辑'
  ],
  'zh-TW': [
    '待傳送',
    '撤回編輯',
    '立即傳送',
    '移除',
    '當前回合將被中斷，已執行的操作不會復原。確認立即傳送？',
    '圖片',
    '佇列已暫停，可立即傳送或撤回編輯'
  ],
  'en-US': [
    'Queued',
    'Edit',
    'Send now',
    'Remove',
    'Interrupt this turn and send now? Previous changes will remain.',
    'Image',
    'Paused. Send a message now or return it to the editor.'
  ],
  'ja-JP': [
    '送信待ち',
    '編集に戻す',
    '今すぐ送信',
    '削除',
    '現在の実行を中断して送信しますか？既存の変更は残ります。',
    '画像',
    '一時停止中です。送信または編集できます。'
  ]
};
export function PromptQueue({
  pane,
  onAction
}: {
  pane: PaneState;
  onAction: (id: string, item: QueuedPrompt, action: QueueAction) => void;
}) {
  const locale = useI18n().locale;
  const t = labels[locale];
  const [append, waiting, interrupt] = {
    'zh-CN': ['追加到本轮，不中断任务', '待追加', '中断并发送'],
    'zh-TW': ['追加至本回合，不中斷工作', '待追加', '中斷並傳送'],
    'en-US': ['Add to this turn without interrupting', 'Adding', 'Interrupt and send'],
    'ja-JP': ['中断せずにこのターンに追加', '追加待ち', '中断して送信']
  }[locale];
  const send = pane.running ? interrupt : t[2];
  if (!pane.queuedPrompts.length) return null;
  const button =
    'inline-flex items-center justify-center shrink-0 size-7 rounded-md hover:bg-[var(--hh-well)] disabled:opacity-50';
  return (
    <section
      aria-label={t[0]}
      className="mb-2 p-1.5 rounded-xl bg-[var(--hh-well)] border border-[var(--hh-border)] text-[11.5px]"
    >
      <div className="flex items-center gap-1.5 px-1 mb-1 text-[var(--hh-fg-muted)]">
        <ListPlus size={14} />
        {t[0]} · {pane.queuedPrompts.length}
        {!pane.running && <span> · {t[6]}</span>}
      </div>
      <div className="max-h-32 overflow-y-auto space-y-1">
        {pane.queuedPrompts.map((q, i) => {
          const title =
            q.draft?.text || q.draft?.attachedFiles.map((x) => x.name).join(', ') || q.text || t[5];
          return (
            <div
              className="flex flex-wrap items-center gap-1 px-1 py-0.5 rounded-lg bg-[var(--hh-card)]"
              key={q.id}
            >
              <button
                type="button"
                className="min-w-0 flex-1 truncate text-left px-1 py-1"
                title={title + ' · ' + t[1]}
                onClick={() => onAction(pane.id, q, 'recall')}
              >
                {q.appendRun ? waiting + ' · ' : (i + 1) + '. '}{title}
                {q.images?.length ? ' · ' + t[5] + ' × ' + q.images.length : ''}
              </button>
              <button
                type="button"
                className={button}
                aria-label={t[1]}
                title={t[1]}
                onClick={() => onAction(pane.id, q, 'recall')}
              >
                <Pencil size={15} aria-hidden="true" />
              </button>
              {pane.activeRunId && !pane.temporary && !q.appendRun && pane.protocol !== 'local-cli' && (
                <button type="button" className={button} title={append} aria-label={append}
                  disabled={!!pane.dispatching} onClick={() => onAction(pane.id, q, 'append')}>
                  <CornerDownRight size={15} aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                aria-label={send}
                title={send}
                disabled={!!pane.dispatching}
                className={button + ' text-[var(--hh-accent)]'}
                onClick={() => {
                  if (!pane.running || window.confirm(t[4])) onAction(pane.id, q, 'send');
                }}
              >
                <ArrowRight size={16} aria-hidden="true" />
              </button>
              <button
                type="button"
                className={button}
                aria-label={t[3]}
                title={t[3]}
                onClick={() => onAction(pane.id, q, 'remove')}
              >
                <Trash2 size={15} aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}
