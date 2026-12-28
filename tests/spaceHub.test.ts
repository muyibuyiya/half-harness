import { afterEach, describe, expect, it } from 'vitest';
import { extractMentions, SpaceHub, type SpaceTriggerPayload } from '../electron/core/spaceHub';

describe('SpaceHub & Local Space MCP Server', () => {
  const hubs: SpaceHub[] = [];

  afterEach(async () => {
    for (const h of hubs) {
      await h.stopMcpServer();
    }
    hubs.length = 0;
  });

  it('extracts @handle and @all mentions accurately', () => {
    const known = ['Claude', 'Codex', 'gemini'];
    expect(extractMentions('@claude 请看下前端，顺便问下 @Gemini', known)).toEqual(['Claude', 'gemini']);
    expect(extractMentions('@所有成员 暂停一下', known)).toEqual(['all']);
    expect(extractMentions('没有提及任何人 @unknown', known)).toEqual([]);
  });

  it('routes @mentions to internal API/CLI panes and enforces relay hop circuit breaker', () => {
    const triggers: SpaceTriggerPayload[] = [];
    const hub = new SpaceHub({
      onTriggerInternalPane: (payload) => triggers.push(payload)
    });
    hubs.push(hub);

    hub.syncPanes('conv-1', '登录功能', '', [
      { id: 'p1', handle: 'claude', title: 'Claude', protocol: 'anthropic', model: 'claude-4', role: 'standard' },
      { id: 'p2', handle: 'codex', title: 'Codex', protocol: 'local-cli', model: 'gpt-5', role: 'standard' }
    ]);
    hub.setMaxRelayHops('conv-1', 2);

    const snap0 = hub.getSnapshot('conv-1');
    expect(snap0.members.find((m) => m.handle === 'claude')?.kind).toBe('api');
    expect(snap0.members.find((m) => m.handle === 'codex')?.kind).toBe('cli');

    // User mentions @claude -> triggers p1, relayCount stays 0
    hub.postMessage('conv-1', {
      senderHandle: 'user',
      senderKind: 'user',
      text: '@claude 先设计接口'
    });
    expect(triggers).toHaveLength(1);
    expect(triggers[0].paneId).toBe('p1');
    expect(hub.getSnapshot('conv-1').relayCount).toBe(0);

    // Hop 1: claude -> @codex
    hub.handleInternalPaneFinished('p1', '@codex 接口好了，请实现');
    expect(triggers).toHaveLength(2);
    expect(triggers[1].paneId).toBe('p2');
    expect(hub.getSnapshot('conv-1').relayCount).toBe(1);

    // Hop 2: codex -> @claude
    hub.handleInternalPaneFinished('p2', '@claude 已实现，请评审');
    expect(triggers).toHaveLength(3);
    expect(hub.getSnapshot('conv-1').relayCount).toBe(2);

    // Hop 3 exceeds maxRelayHops=2 -> circuit breaker pauses auto-relay
    hub.handleInternalPaneFinished('p1', '@codex 再改一处');
    expect(triggers).toHaveLength(3);
    const pausedSnap = hub.getSnapshot('conv-1');
    expect(pausedSnap.paused).toBe(true);
    expect(pausedSnap.messages.some((m) => m.senderKind === 'system' && m.text.includes('连续接力上限'))).toBe(true);
  });

  it('publishes deliverables and updates review status', () => {
    const hub = new SpaceHub();
    hubs.push(hub);

    hub.syncPanes('conv-2', '支付模块', '', [
      { id: 'p1', handle: 'reviewer', title: 'Reviewer', protocol: 'openai-responses', model: 'gpt-5', role: 'standard' }
    ]);

    const { deliverable } = hub.publishDeliverable('conv-2', {
      authorHandle: 'user',
      title: '登录表单实现',
      summary: '新增表单校验与错误提示',
      reviewerHandle: 'reviewer',
      files: [{ path: 'src/Login.tsx', status: 'M', added: 42, removed: 5 }]
    });

    expect(deliverable.status).toBe('reviewing');
    expect(deliverable.files).toHaveLength(1);

    const updated = hub.updateDeliverableStatus('conv-2', deliverable.id, 'approved');
    expect(updated.deliverables[0].status).toBe('approved');
    expect(updated.messages.find((m) => m.deliverable?.id === deliverable.id)?.deliverable?.status).toBe('approved');

    const cleared = hub.clearMessages('conv-2');
    expect(cleared.messages).toHaveLength(0);
    expect(cleared.deliverables).toHaveLength(0);
    expect(cleared.members).toHaveLength(1);
  });

  it('serves authenticated MCP JSON-RPC 2.0 for external agents including live wait_for_mention', async () => {
    let board = '初始约束：禁止引入新依赖';
    const hub = new SpaceHub({
      getSharedBoard: () => board,
      setSharedBoard: (_id, next) => {
        board = next;
      }
    });
    hubs.push(hub);

    const info = await hub.startMcpServer('conv-mcp');
    expect(info.running).toBe(true);

    // Unauthorized request rejected
    const unauth = await fetch(info.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' })
    });
    expect(unauth.status).toBe(401);

    const rpc = async (method: string, params?: Record<string, unknown>) => {
      const res = await fetch(info.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${info.token}`
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })
      });
      expect(res.status).toBe(200);
      return (await res.json()) as { result: Record<string, unknown> };
    };

    const init = await rpc('initialize');
    expect((init.result.serverInfo as { name: string }).name).toBe('half-harness-space');

    const tools = await rpc('tools/list');
    expect((tools.result.tools as Array<{ name: string }>).map((t) => t.name)).toContain('space_wait_for_mention');

    await rpc('tools/call', {
      name: 'space_join',
      arguments: { handle: 'gemini', display_name: 'Gemini', client_name: 'Antigravity', role: '前端' }
    });

    // Start long-polling in background, then mention @gemini from user
    const waitPromise = rpc('tools/call', {
      name: 'space_wait_for_mention',
      arguments: { handle: 'gemini', timeout_sec: 10 }
    });

    await new Promise((r) => setTimeout(r, 40));
    hub.postMessage('conv-mcp', {
      senderHandle: 'user',
      senderKind: 'user',
      text: '@gemini 请检查按钮对齐'
    });

    const waitRes = await waitPromise;
    const textPayload = (waitRes.result.content as Array<{ text: string }>)[0].text;
    const parsed = JSON.parse(textPayload) as { received: number; messages: Array<{ text: string }> };
    expect(parsed.received).toBe(1);
    expect(parsed.messages[0].text).toContain('请检查按钮对齐');
  });
});
