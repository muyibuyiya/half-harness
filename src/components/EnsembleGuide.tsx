import { useState } from 'react';
import { CircleHelp, X } from 'lucide-react';
import { useI18n } from '../i18n';
import type { PaneState } from '../types';
const labels = {
  'zh-CN': [
    '协奏入门',
    '分别交流',
    '各分屏独立对话，默认共用项目文件。只读席位可审查代码。',
    '使用独立输入',
    '对比回答',
    '统一输入可选择接收者。相同问题分开发送，每个模型独立回答。',
    '选择接收者',
    '总控分工',
    '向总控说明目标，由它拆分任务。首条消息后可在任务栏验收。',
    '无总控',
    '请先在设置中启用总控。',
    '自动接力已暂停，请在共享白板与接力中恢复。',
    '规划模式无法创建任务。',
    '关闭'
  ],
  'zh-TW': [
    '協奏入門',
    '分別交流',
    '各窗格獨立對話，預設共用專案檔案。唯讀席位可審查程式碼。',
    '使用獨立輸入',
    '比較回答',
    '統一輸入可選擇接收者，各模型分別回答。',
    '選擇接收者',
    '總控分工',
    '向總控說明目標，首則訊息後可驗收任務。',
    '無總控',
    '請先啟用總控。',
    '自動接力已暫停。',
    '規劃模式無法建立任務。',
    '關閉'
  ],
  'en-US': [
    'Quick start',
    'Chat separately',
    'Each pane has its own chat. Files are shared by default. Read-only panes can review code.',
    'Separate inputs',
    'Compare answers',
    'Ask one question. Each selected model responds independently.',
    'Choose recipients',
    'Delegate work',
    'Give the lead a goal. Review tasks after the first message.',
    'No lead',
    'Enable orchestration in Settings.',
    'Resume automatic relays to delegate.',
    'Plan mode cannot create tasks.',
    'Close'
  ],
  'ja-JP': [
    '使い方',
    '個別に相談',
    '会話は独立し、ファイルは既定で共有します。読み取り専用でもレビューできます。',
    '個別入力',
    '回答を比較',
    '送信先を選び、同じ質問への回答を比較します。',
    '送信先を選ぶ',
    '作業を委任',
    'リーダーに目標を伝え、初回送信後にタスクを確認します。',
    'なし',
    '設定で有効にしてください。',
    '自動中継を再開してください。',
    '計画モードではタスクを作成できません。',
    '閉じる'
  ]
};
const key = 'hh-ensemble-guide-v1';
export function EnsembleGuide({
  panes,
  initial,
  unified,
  toggle,
  leadChange,
  enabled,
  bus
}: {
  panes: PaneState[];
  initial: boolean;
  unified: boolean;
  toggle: () => void;
  leadChange: (id: string) => void;
  enabled: boolean;
  bus: boolean;
}) {
  const t = labels[useI18n().locale];
  const [open, show] = useState(() => initial && !localStorage.getItem(key));
  const close = () => {
    show(false);
    localStorage.setItem(key, '1');
  };
  const lead = panes.find((x) => x.role === 'orchestrator');
  const btn = 'hh-btn-secondary px-2 py-1 text-xs';
  return (
    <div className="text-xs">
      <button className={btn} aria-expanded={open} onClick={() => (open ? close() : show(true))}>
        <CircleHelp size={14} />
        {t[0]}
      </button>
      {open && (
        <section className="absolute inset-x-0 top-full z-40 mt-1 rounded-xl border border-[var(--hh-border)] bg-[var(--hh-card)] p-3 pr-9 shadow-lg max-h-[42vh] overflow-y-auto">
          <button aria-label={t[13]} className="absolute top-3 right-3" onClick={close}>
            <X size={16} />
          </button>
          <div className="grid gap-4 md:grid-cols-3">
            {[1, 4].map((i) => (
              <div className="space-y-2" key={i}>
                <b>{t[i]}</b>
                <p className="leading-5">{t[i + 1]}</p>
                <button
                  className={btn}
                  onClick={() => {
                    if (unified !== (i === 4)) toggle();
                    close();
                  }}
                >
                  {t[i + 2]}
                </button>
              </div>
            ))}
            <div className="space-y-2">
              <b>{t[7]}</b>
              <p className="leading-5">
                {t[!enabled ? 10 : !bus ? 11 : lead?.executionMode === 'plan' ? 12 : 8]}
              </p>
              {enabled && (
                <select
                  className="rounded-md bg-[var(--hh-well)] p-1.5 max-w-full"
                  aria-label={t[7]}
                  value={lead?.id ?? ''}
                  onChange={(e) => {
                    const id = e.target.value || lead?.id;
                    if (id) leadChange(id);
                  }}
                >
                  <option value="">{t[9]}</option>
                  {panes.map((p) => (
                    <option key={p.id} value={p.id} disabled={p.temporary || p.protocol === 'local-cli'}>
                      @{p.handle}
                      {p.protocol === 'local-cli' ? ' · CLI' : ''}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
