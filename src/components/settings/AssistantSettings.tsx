import { useEffect, useState } from 'react';
import type { HarnessConfig } from '../../types';
import type { AssistantModels, ModelRef } from '../../../shared/assistantModels';
import { useI18n } from '../../i18n';
import { ToggleSwitch } from './shared';
import { HalfSkyIcon } from '../HalfSkyIcon';

const labels = {
  'zh-CN': ['辅助模型','输入预测','预测模型','跟随当前分屏','视觉辅助','不使用','模型不可用，请重新选择',
    '回复完成后，用最近一轮对话的文字片段预测下一句话。Tab 填入草稿，Esc 忽略。每次预测都会额外调用模型，可能产生费用。',
    '选择支持图片的模型。点击「识别图片」会将图片发送给它，可能产生费用。预览后可用描述替换图片。普通发送仍使用当前模型。'],
  'zh-TW': ['輔助模型','輸入預測','預測模型','跟隨目前分屏','視覺輔助','不使用','模型無法使用，請重新選擇',
    '回覆完成後，用最近一輪對話的文字片段預測下一句。Tab 填入草稿，Esc 忽略。每次預測都會額外呼叫模型，可能產生費用。',
    '選擇支援圖片的模型。點擊辨識會將圖片傳給它，可能產生費用，可預覽描述並以文字替換圖片。一般傳送仍使用目前模型。'],
  'en-US': ['Assistant models','Input prediction','Prediction model','Use the current pane model','Vision assistant','Off','Model unavailable. Choose another.',
    'After a reply, predict the next message from excerpts of the latest exchange. Tab inserts a draft. Esc dismisses it. Each prediction is an extra request and may incur charges.',
    'Choose an image-capable model. Describing images sends them to this model and may incur charges. You can replace the images with text. Normal sends use the pane model.'],
  'ja-JP': ['補助モデル','入力予測','予測モデル','現在のペインに従う','画像認識','オフ','利用できません。選び直してください',
    '返信後、直近のやり取りの一部から次の入力を予測します。Tab で下書きに挿入、Esc で非表示。予測ごとに追加のリクエストが発生し、課金される場合があります。',
    '画像対応モデルを選択します。画像認識を押すと添付画像が送信され、課金される場合があります。結果を確認してテキストに置き換えられます。通常の送信には現在のモデルを使います。']
};
const key = (ref: ModelRef) => JSON.stringify([ref.endpointId,ref.model]);

const tabHeaders = {
  'zh-CN': {
    title: '智能辅助',
    descStable: '集中管理输入预测与视觉识图等智能辅助能力。',
    desc: '集中管理输入预测、视觉识图模型以及 HalfSky（桌面观察与操控）的辅助能力。',
    halfskyTitle: 'HalfSky · 桌面操控',
    halfskyDesc: '在 Windows 左侧栏右下角打开 HalfSky，支持观察、指引与执行三种模式，按 Ctrl + Alt + Shift + X 或移动鼠标可随时接管。'
  },
  'zh-TW': {
    title: '智慧輔助',
    descStable: '集中管理輸入預測與視覺辨識等智慧輔助能力。',
    desc: '集中管理輸入預測、視覺辨識模型以及 HalfSky（桌面觀察與操控）的輔助能力。',
    halfskyTitle: 'HalfSky · 桌面操控',
    halfskyDesc: '在 Windows 左側欄右下角開啟 HalfSky，支援觀察、指引與執行三種模式，按 Ctrl + Alt + Shift + X 或移動滑鼠可隨時接管。'
  },
  'en-US': {
    title: 'AI Assist',
    descStable: 'Manage input prediction and vision assistant models.',
    desc: 'Manage input prediction, vision models, and HalfSky desktop observation & control.',
    halfskyTitle: 'HalfSky · Computer Use',
    halfskyDesc: 'Open HalfSky from the bottom-left sidebar on Windows. Supports Observe, Guide, and Execute modes with instant takeover via mouse or Ctrl + Alt + Shift + X.'
  },
  'ja-JP': {
    title: 'AI アシスト',
    descStable: '入力予測と画像認識モデルの補助機能を一元管理します。',
    desc: '入力予測、画像認識モデル、HalfSky（デスクトップ観察・操作）を一元管理します。',
    halfskyTitle: 'HalfSky · デスクトップ操作',
    halfskyDesc: 'Windows の左サイドバー右下から HalfSky を開けます。観察・ガイド・実行の 3 モードに対応し、マウス移動や Ctrl + Alt + Shift + X で即座に中断できます。'
  }
} as const;

export function AssistSettingsTab({config, update}: {
  config: HarnessConfig; update: (patch: Partial<HarnessConfig>) => Promise<void>;
}) {
  const h = tabHeaders[useI18n().locale];
  const [halfskyAvailable, setHalfskyAvailable] = useState(false);
  useEffect(() => {
    void window.halfHarness.computer?.available().then(setHalfskyAvailable).catch(() => setHalfskyAvailable(false));
  }, []);
  return (
    <div className="space-y-5">
      <div className="pr-10">
        <h2 className="text-[18px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
          {h.title}
        </h2>
        <p className="mt-1 text-[12.5px]" style={{ color: 'var(--hh-fg-muted)' }}>
          {halfskyAvailable ? h.desc : h.descStable}
        </p>
      </div>
      <AssistantSettings config={config} update={update} />
      {halfskyAvailable && (
        <section className="space-y-2">
          <h3 className="flex items-center gap-1.5 text-[14px] font-semibold" style={{ color: 'var(--hh-fg)' }}>
            <HalfSkyIcon size={16} className="text-[var(--hh-accent)]" />
            {h.halfskyTitle}
          </h3>
          <div className="rounded-2xl border border-[var(--hh-border)] bg-[var(--hh-card)] px-4 py-3 text-[12.5px] leading-6 text-[var(--hh-fg-muted)]">
            {h.halfskyDesc}
          </div>
        </section>
      )}
    </div>
  );
}

export function AssistantSettings({config, update}: {
  config: HarnessConfig; update: (patch: Partial<HarnessConfig>) => Promise<void>;
}) {
  const t = labels[useI18n().locale];
  const settings = config.assistantModels ?? {predictionEnabled:false};
  const change = (patch: Partial<AssistantModels>) => void update({assistantModels:{...settings,...patch}});
  const options = config.endpoints.filter(e => e.enabled && e.protocol !== 'local-cli').flatMap(e =>
    e.models.filter(m => m.enabled).map(m => ({
      label:e.name + ' · ' + m.id, ref:{endpointId:e.id,model:m.id}
    })));
  function select(kind: 'prediction'|'vision'|'title', label: string, fallback: string) {
    const selected = settings[kind];
    const value = selected ? key(selected) : '';
    return <label className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
      {label}
      <select className="max-w-[70%] truncate rounded-xl border border-[var(--hh-border)] bg-[var(--hh-well)] px-3 py-2"
        data-assistant={kind} value={value} onChange={e => change({[kind]:options.find(o=>key(o.ref)===e.target.value)?.ref})}>
        <option value="">{fallback}</option>
        {value && !options.some(o=>key(o.ref)===value) && <option value={value} disabled>{t[6]}</option>}
        {options.map(o => <option key={key(o.ref)} value={key(o.ref)}>{o.label}</option>)}
      </select>
    </label>;
  }
  return <section className="space-y-2">
    <h3 className="text-[14px] font-semibold">{t[0]}</h3>
    <div className="divide-y divide-[var(--hh-border)] rounded-2xl border border-[var(--hh-border)] bg-[var(--hh-card)]">
      <div className="space-y-2 px-4 py-3">
        <div className="flex items-center justify-between gap-2 text-[13px]" data-assistant="toggle">
          {t[1]}
          <ToggleSwitch label={t[1]} checked={settings.predictionEnabled === true} onChange={predictionEnabled => change({predictionEnabled})}/>
        </div>
        <p className="text-[12px] leading-5 text-[var(--hh-fg-muted)]">{t[7]}</p>
        {settings.predictionEnabled && select('prediction',t[2],t[3])}
      </div>
      <div className="space-y-2 px-4 py-3">
        <div className="flex items-center justify-between gap-2 text-[13px]" data-assistant="title-toggle">
          自动总结对话标题
          <ToggleSwitch
            label="自动总结对话标题"
            checked={settings.titleEnabled !== false}
            onChange={(titleEnabled) => change({ titleEnabled })}
          />
        </div>
        <p className="text-[12px] leading-5 text-[var(--hh-fg-muted)]">
          首轮对话完成后在后台静默总结简短精准的会话标题（不覆盖已手动重命名的标题，也不影响列表排序）。
        </p>
        {settings.titleEnabled !== false && select('title', '标题总结模型', t[3])}
      </div>
      <div className="space-y-2 px-4 py-3">
        {select('vision',t[4],t[5])}
        <p className="text-[12px] leading-5 text-[var(--hh-fg-muted)]">{t[8]}</p>
      </div>
    </div>
  </section>;
}
