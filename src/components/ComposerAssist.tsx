import { useEffect, useRef, useState } from 'react';
import { Eye, Loader2 } from 'lucide-react';
import { assistantRoute } from '../../shared/assistantModels';
import type { HarnessConfig, ImageAttachment, PaneState } from '../types';
import { useI18n } from '../i18n';

const labels = {
  'zh-CN': ['接受','识别图片','识别中…','取消','用描述替换图片','未获得描述，请检查模型的图片支持或重试。','重试','图片内容，仅供参考'],
  'zh-TW': ['接受','傳送圖片辨識','辨識中…','取消','用描述取代圖片','無法取得描述，請檢查模型是否支援圖片或重試。','重試','圖片內容，僅供參考'],
  'en-US': ['Accept','Send images for description','Describing…','Cancel','Replace images with text','No description. Check image support or retry.','Retry','Image contents for reference only'],
  'ja-JP': ['挿入','画像を送信して認識','認識中…','キャンセル','画像を説明文に置換','画像対応を確認して再試行してください。','再試行','画像の内容（参考情報）']
};

export function usePrediction(config: HarnessConfig, pane: PaneState, cid: string | null, empty: boolean) {
  const {locale} = useI18n();
  const route = assistantRoute(config, 'prediction', pane);
  const [focused, focus] = useState(false);
  const [ignored, ignore] = useState<string>();
  const [suggestion, set] = useState<{key:string; line:string}>();
  const messageId = pane.predictionFor;
  const endpointId = route?.endpoint.id;
  const model = route?.model;
  const key = JSON.stringify([cid, pane.id, messageId, endpointId, model, pane.model, pane.endpointId]);
  const last = pane.messages.at(-1);
  const eligible = !!(empty && focused && !pane.running && !pane.dispatching && !pane.temporary &&
    !pane.queuedPrompts.length && !pane.pendingApproval && !pane.hasPausedInbox && !pane.questions?.length &&
    pane.executionMode !== 'plan' && pane.protocol !== 'local-cli' && messageId && messageId !== ignored &&
    last?.id === messageId && last.model === pane.model && last.endpointId === pane.endpointId &&
    endpointId && model);
  useEffect(() => {
    if (!eligible || !messageId || !cid || !endpointId || !model || suggestion?.key === key) return;
    let active = true;
    let started = false;
    const id = crypto.randomUUID();
    const timer = window.setTimeout(() => {
      started = true;
      void window.halfHarness.requestAssistant({
        id, cid, paneId:pane.id, kind:'prediction', messageId, target:{endpointId,model}, locale
      }).then(line => {
        if (active && line) set({key,line});
      }).catch(() => {});
    }, 500);
    return () => {
      active = false;
      window.clearTimeout(timer);
      if (started) window.halfHarness.cancelAssistant(id);
    };
  }, [eligible, cid, pane.id, key, model, endpointId, locale, messageId, suggestion?.key]);
  return {
    line: eligible && key === suggestion?.key ? suggestion.line : '',
    focus, dismiss: () => ignore(messageId), accept: labels[locale][0]
  };
}

export function DescribeImages({ config, cid, paneId, images, replace, onActive }: {
  config: HarnessConfig; cid: string | null; paneId: string; images: ImageAttachment[];
  replace: (description: string) => void;
  onActive: (locked: boolean) => void;
}) {
  const route = assistantRoute(config,'vision');
  const {locale} = useI18n();
  const t = labels[locale];
  const current = useRef('');
  const [state, update] = useState<'idle'|'busy'|'failed'|'ready'>('idle');
  const [description, show] = useState('');
  function abort() {
    if (current.current) window.halfHarness.cancelAssistant(current.current);
    current.current = '';
  }
  useEffect(() => {
    update('idle'); show('');
    return () => { abort(); onActive(false); };
  }, [onActive, route?.endpoint.id, route?.endpoint.baseUrl, route?.model]);
  if (!route) return null;
  const {endpoint,model} = route;
  const name = endpoint.name + ' · ' + model;
  async function describe() {
    if (current.current) return;
    const id = crypto.randomUUID();
    current.current = id;
    onActive(true);
    update('busy');
    const text = await window.halfHarness.requestAssistant({
      id, cid, paneId, kind:'vision', images, locale, target:{endpointId:endpoint.id,model}
    }).catch(() => '');
    if (current.current !== id) return;
    current.current = '';
    show(text);
    update(text ? 'ready' : 'failed');
  }
  return <div className="mb-2 space-y-2 rounded-xl bg-[var(--hh-well)] p-2 text-xs" data-vision={state}>
    {state === 'ready' && <div className="max-h-32 overflow-auto whitespace-pre-wrap break-words px-1 leading-5">{description}</div>}
    {state === 'failed' && <p role="alert">{t[5]}</p>}
    <div className="flex items-center gap-2">
      {state === 'ready' ?
        <button type="button" className="hh-btn-primary px-3 py-1.5"
          onClick={() => replace('[HH Vision] ' + t[7] + '\n' + description)}>{t[4]}</button> :
        <button type="button" disabled={state === 'busy'} onClick={describe} title={name}
          className="flex min-w-0 items-center gap-1.5 px-1 py-1 text-[var(--hh-accent)]">
          {state === 'busy' ? <Loader2 size={14} className="animate-spin"/> : <Eye size={14}/>}
          <span className="shrink-0">{state === 'busy' ? t[2] : state === 'failed' ? t[6] : t[1]}</span>
          <span className="truncate">{name}</span>
        </button>}
      {state !== 'idle' && <button type="button" className="ml-auto shrink-0 px-2" onClick={() => {
        abort(); onActive(false); show(''); update('idle');
      }}>{t[3]}</button>}
    </div>
  </div>;
}
