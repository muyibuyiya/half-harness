import type { RemotePaneInfo } from '../../shared/remoteBeta';
import type { PaneState, HarnessConfig } from '../types';
import { toDescriptor } from './paneState';
import { paneHistory, configurationLocked } from './promptQueue';

// Keep polling cheap. Never send the assembled prompt, individual messages or tool schemas.
function createRemoteInspector() {
  const cache = new Map<string, {
    time: number; signature: string; context: Promise<RemotePaneInfo['context']>;
  }>();
  return async (p: PaneState, conversationId: string, projectId: string | null, cfg: HarnessConfig): Promise<RemotePaneInfo> => {
    const descriptor = toDescriptor(p);
    const key = JSON.stringify([conversationId, projectId, p.id]);
    const signature = JSON.stringify([descriptor, p.messages.length, p.messages.at(-1)?.id,
      cfg.endpoints.find(e => e.id === p.endpointId)?.models.find(m => m.id === p.model)?.contextWindow]);
    let entry = cache.get(key);
    const time = Date.now();
    if (!entry || signature !== entry.signature || time - entry.time > (p.running ? 2500 : 15000)) {
      const context = window.halfHarness.inspectContext(descriptor, paneHistory(p), { projectId, conversationId })
        .then(s => s && s.contextWindow > 0 ? {
          total: s.totalTokens, limit: s.contextWindow,
          sections: s.sections.map(({id, tokens}) => ({id, tokens}))
        } : undefined).catch(() => undefined);
      entry = { time, signature, context };
      cache.set(key, entry);
      if (cache.size > 32) cache.delete(cache.keys().next().value!);
    }
    return { pid: p.id, locked: configurationLocked(p), context: await entry.context };
  };
}

export const inspectRemote = createRemoteInspector();
