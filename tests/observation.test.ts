import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DesktopCapturerSource } from 'electron';
import type { HarnessConfig, WorkspaceStoreData } from '../shared/types';
import { Observation } from '../electron/core/observation';

function setup() {
  const target = { cid: 'c', paneId: 'p', vision: { endpointId: 'v', model: 'eyes' } };
  const config = {
    endpoints: [
      {
        id: 'v',
        name: 'Vision',
        protocol: 'openai-chat',
        enabled: true,
        baseUrl: 'https://example.org/private',
        apiKey: 'SECRET',
        models: [{ id: 'eyes', enabled: true }]
      }
    ],
    assistantModels: { predictionEnabled: false, vision: target.vision }
  } as HarnessConfig;
  const store = {
    activeConversationId: 'c',
    conversations: [{ id: 'c', projectId: 'pr', panes: [{ id: 'p', model: 'writer', endpointId: 'a' }] }]
  } as WorkspaceStoreData;
  const source = (id: string, name: string) =>
    ({
      id,
      name,
      display_id: '1',
      thumbnail: { isEmpty: () => false, toJPEG: vi.fn(() => Buffer.from(name)) }
    }) as unknown as DesktopCapturerSource;
  const selected = source('window:10', 'chosen');
  const other = source('window:11', 'private');
  const sources = vi.fn(async (_kind: string, _size: number) => [other, selected]);
  const stopped = vi.fn();
  const assistant = { run: vi.fn(async () => 'description'), cancel: vi.fn() };
  const execute = vi.fn(async () => 'issued' as const);
  const controls = [
    { action: 'click' as const, label: 'private button', x: 10, y: 15 },
    { action: 'type' as const, label: 'name', x: 40, y: 55 }
  ];
  const inspect = vi.fn(async (_window: { id: string; name: string }, _signal: AbortSignal) => ({
    identity: '123-456',
    menu: { app: 'private app', title: 'private title', controls },
    execute
  }));
  const disarm = vi.fn();
  const armStop = vi.fn((_pause: () => void): (() => void) | undefined => disarm);
  const foreground = vi.fn(() => true);
  const session = new Observation({
    config: () => config,
    store: () => store,
    sources,
    assistant,
    stopped,
    inspect,
    armStop,
    foreground
  });
  const list = async () => (await session.list('a', 'window', target))!;
  const preview = async () => session.preview('a', (await list())[1].token);
  return {
    execute,
    inspect,
    armStop,
    disarm,
    foreground,
    session,
    target,
    config,
    store,
    selected,
    other,
    sources,
    assistant,
    stopped,
    list,
    preview
  };
}

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});
describe('desktop single-step consent', () => {
  it('never sends a pointer preview to the suggestion model or accepts text and batch commands', async () => {
    vi.useFakeTimers();
    const {target,session,preview,inspect,assistant,execute} = setup();
    Object.assign(target, {permission:'pointer'});
    const fixture = await inspect({id:'window:10',name:'chosen'},new AbortController().signal);
    Object.assign(fixture.menu.controls[0], {action:'hover'});
    inspect.mockResolvedValueOnce(fixture);
    await preview();
    await session.controls('a');
    expect(await session.suggest('a','hover')).toBeNull();
    expect(assistant.run).not.toHaveBeenCalled();
    expect(await session.execute('a',0,'forbidden')).toBe('blocked');
    expect(await session.execute('a',0,'',1,2)).toBe('blocked');
    const attempt = session.execute('a',0,'');
    await vi.advanceTimersByTimeAsync(2999);
    session.stop();
    expect(await attempt).toBe('blocked');
    expect(execute).not.toHaveBeenCalled();
  });
  it('enforces read-only and scroll scope in the main process', async () => {
    const { target, session, preview, inspect, execute } = setup();
    Object.assign(target,{permission:'observe'});
    await preview();
    expect(await session.controls('a')).toBeNull();
    expect(inspect).not.toHaveBeenCalled();
    Object.assign(target,{permission:'scroll'});
    await preview();
    expect(await session.controls('a')).toBeNull();
    expect(await session.execute('a', 0, '')).toBe('blocked');
    expect(execute).not.toHaveBeenCalled();
    session.stop();
  });
  it('rejects batch replay in step mode and requires fresh observation after takeover', async () => {
    vi.useFakeTimers();
    const { session, preview, execute, armStop } = setup();
    await preview();
    await session.controls('a');
    expect(await session.execute('a',0,'',1,2)).toBe('blocked');
    const result = session.execute('a',0,'');
    const pause = armStop.mock.calls[0][0];
    pause();
    expect(await result).toBe('paused');
    expect(await session.execute('a',0,'')).toBe('blocked');
    expect(await session.next('a',1)).toBeTruthy();
    expect(await session.execute('a',0,'',1)).toBe('blocked');
    expect(execute).not.toHaveBeenCalled();
    session.stop();
  });
  it('requires a fresh approval for every round, rejects old indices and caps the task', async () => {
    vi.useFakeTimers();
    const { session, preview, execute, assistant } = setup();
    await preview();
    await session.controls('a');
    for (let round = 1; round <= 8; round++) {
      expect(await session.next('a', round)).toBeNull();
      expect(await session.execute('a', 0, '', round - 1)).toBe('blocked');
      const run = session.execute('a', 0, '', round);
      await vi.advanceTimersByTimeAsync(3000);
      expect(await run).toBe('issued');
      const refresh = session.next('a', round);
      expect(await session.next('a', round)).toBeNull();
      expect(!!(await refresh)).toBe(round < 8);
      expect(execute).toHaveBeenCalledTimes(round);
    }
    expect(assistant.run).not.toHaveBeenCalled();
    session.stop();
  });

  it('stops continuation when the process identity changes behind a matching window title', async () => {
    vi.useFakeTimers();
    const { session, preview, inspect, execute } = setup();
    await preview();
    await session.controls('a');
    const run = session.execute('a', 0, '');
    await vi.advanceTimersByTimeAsync(3000);
    expect(await run).toBe('issued');
    inspect.mockResolvedValueOnce({ ...(await inspect.mock.results[0].value), identity:'123-999' });
    expect(await session.next('a',1)).toBeNull();
    expect(await session.execute('a',0,'',2)).toBe('blocked');
    expect(inspect.mock.calls[1][1].aborted).toBe(true);
    session.stop();
  });
  it('never runs an action for a display, stale session or missing preview', async () => {
    vi.useFakeTimers();
    const { session, target, selected, inspect, execute } = setup();
    selected.id = 'screen:4';
    const entries = await session.list('a', 'screen', target);
    expect(await session.controls('a')).toBeNull();
    const preview = session.preview('a', entries![0].token);
    await vi.advanceTimersByTimeAsync(3000);
    expect(await preview).toBeTruthy();
    expect(await session.controls('a')).toBeNull();
    expect(await session.execute('a', 0, '')).toBe('blocked');
    expect(inspect).not.toHaveBeenCalled();
    expect(execute).not.toHaveBeenCalled();
    session.stop();
  });

  it('keeps labels local, suggests once and never executes the model response', async () => {
    const { session, preview, assistant, execute } = setup();
    await preview();
    expect(await session.controls('b')).toBeNull();
    expect(await session.controls('a')).toBeTruthy();
    expect(await session.controls('a')).toBeNull();
    expect(await session.describe('a', 'en-US')).toBe('');
    assistant.run.mockResolvedValueOnce('{"index":1}');
    expect(await session.suggest('a', 'select the field')).toBe(1);
    expect(await session.suggest('a', 'another')).toBeNull();
    expect(assistant.run).toHaveBeenCalledOnce();
    expect(JSON.stringify(assistant.run.mock.calls)).not.toMatch(/private|label|chosen/);
    expect(execute).not.toHaveBeenCalled();
    session.stop();
  });

  it.each(['{"index":48}', '{"index":1,"text":"click"}', '[0]', '{"index":"0"}', 'plain text'])(
    'ignores invalid suggestions %s',
    async (reply) => {
      const { session, preview, assistant, execute } = setup();
      await preview();
      await session.controls('a');
      assistant.run.mockResolvedValueOnce(reply);
      expect(await session.suggest('a', 'choose')).toBeNull();
      expect(execute).not.toHaveBeenCalled();
      session.stop();
    }
  );

  it('requires a valid index and literal single-line text, then consumes the action once', async () => {
    vi.useFakeTimers();
    const { session, preview, assistant, execute, disarm } = setup();
    await preview();
    await session.controls('a');
    for (const [index, text] of [
      [-1, ''],
      [0, 'hidden'],
      [1, ''],
      [1, 'a\nb'],
      [1, 'a\u202eb'],
      [1, 'x'.repeat(241)]
    ] as const)
      expect(await session.execute('a', index, text)).toBe('blocked');
    const first = session.execute('a', 1, '中文');
    expect(await session.execute('a', 1, '中文')).toBe('blocked');
    await vi.advanceTimersByTimeAsync(2999);
    expect(execute).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(await first).toBe('issued');
    expect(execute).toHaveBeenCalledWith(1, '中文');
    expect(execute).toHaveBeenCalledOnce();
    expect(disarm).toHaveBeenCalledOnce();
    expect(assistant.run).not.toHaveBeenCalled();
    session.stop();
  });

  it.each(['focus', 'cancel', 'provider', 'conversation', 'shortcut', 'expiry'])(
    'fails closed on %s while confirming',
    async (change) => {
      vi.useFakeTimers();
      const { session, preview, config, store, execute, armStop, disarm, inspect, foreground } = setup();
      await preview();
      await session.controls('a');
      if (change === 'shortcut') armStop.mockReturnValueOnce(undefined);
      if (change === 'expiry') await vi.advanceTimersByTimeAsync(119000);
      const result = session.execute('a', 0, '');
      if (change === 'focus') foreground.mockReturnValue(false);
      if (change === 'provider') config.endpoints[0].baseUrl = 'https://changed.invalid';
      if (change === 'conversation') store.activeConversationId = 'other';
      if (change === 'cancel') session.stop();
      await vi.advanceTimersByTimeAsync(3001);
      expect(await result).toBe(change === 'shortcut' ? 'shortcut' : 'blocked');
      expect(inspect.mock.calls[0][1].aborted).toBe(true);
      expect(execute).not.toHaveBeenCalled();
      expect(disarm).toHaveBeenCalledTimes(change === 'shortcut' ? 0 : 1);
      session.stop();
    }
  );
});

describe('single desktop observation', () => {
  it('lists metadata, uses opaque handles and requires explicit approval for exactly one frame', async () => {
    const { session, assistant, sources, other, selected, list } = setup();
    const entries = await list();
    expect(sources.mock.calls).toEqual([['window', 0]]);
    expect(JSON.stringify(entries)).not.toMatch(/window:|thumbnail|data:|display_id/);
    expect(await session.preview('a', selected.id)).toBeNull();
    expect(await session.preview('wrong', entries[1].token)).toBeNull();
    expect(await session.describe('a', 'en-US')).toBe('');
    const frame = await session.preview('a', entries[1].token);
    expect(frame?.receiver).toBe('Vision · eyes · example.org');
    expect(frame?.image).toBe('data:image/jpeg;base64,' + Buffer.from('chosen').toString('base64'));
    expect(other.thumbnail.toJPEG).not.toHaveBeenCalled();
    expect(await session.preview('a', entries[0].token)).toBeNull();
    expect(assistant.run).not.toHaveBeenCalled();
    expect(await Promise.all([session.describe('a', 'en-US'), session.describe('a', 'en-US')])).toEqual([
      'description',
      ''
    ]);
    expect(assistant.run).toHaveBeenCalledOnce();
    expect(assistant.run).toHaveBeenCalledWith(
      expect.objectContaining({
        cid: 'c',
        paneId: 'p',
        kind: 'vision',
        target: { endpointId: 'v', model: 'eyes' },
        images: [{ id: 'frame', name: 'frame.jpg', mimeType: 'image/jpeg', dataUrl: frame?.image }]
      })
    );
    session.stop();
  });
  it('does not choose another source after closing, title changes or display changes', async () => {
    for (const patch of [{ id: 'window:400' }, { name: 'other' }, { display_id: 'another' }]) {
      const { list, selected, session, assistant } = setup();
      const token = (await list())[1].token;
      Object.assign(selected, patch);
      expect(await session.preview('a', token)).toBeNull();
      expect(selected.thumbnail.toJPEG).not.toHaveBeenCalled();
      expect(await session.describe('a', 'zh-CN')).toBe('');
      expect(assistant.run).not.toHaveBeenCalled();
      session.stop();
    }
  });
  it('refuses missing vision routes, temporary panes, inactive chats and invalid kinds before enumeration', async () => {
    const { session, target, config, store, sources } = setup();
    expect(await session.list('a', 'audio' as 'window', target)).toBeNull();
    store.activeConversationId = 'other';
    expect(await session.list('a', 'window', target)).toBeNull();
    store.activeConversationId = 'c';
    store.conversations[0].panes[0].temporary = true;
    expect(await session.list('a', 'window', target)).toBeNull();
    delete config.assistantModels;
    expect(await session.list('a', 'window', { ...target, cid: null })).toBeNull();
    expect(sources).not.toHaveBeenCalled();
  });
  it('rejects changed providers, panes or projects between preview and approval', async () => {
    for (const change of ['provider', 'pane', 'project', 'key', 'disabled']) {
      const { config, store, session, assistant, preview } = setup();
      expect(await preview()).toBeTruthy();
      if (change === 'provider') config.endpoints[0].baseUrl = 'https://changed.invalid';
      if (change === 'key') config.endpoints[0].apiKey = 'changed';
      if (change === 'pane') store.conversations[0].panes[0].model = 'other';
      if (change === 'project') store.conversations[0].projectId = 'another';
      if (change === 'disabled') config.endpoints[0].enabled = false;
      expect(await session.describe('a', 'zh-CN')).toBe('');
      expect(assistant.run).not.toHaveBeenCalled();
      session.stop();
    }
  });
  it('discards pending enumeration, superseded captures and expired previews', async () => {
    vi.useFakeTimers();
    const { session, selected, list, preview, stopped, assistant } = setup();
    const first = list();
    session.stop();
    expect(await first).toBeNull();
    const pending = session.preview('a', (await list())[1].token);
    const current = preview();
    expect(await pending).toBeNull();
    expect(await current).toBeTruthy();
    expect(selected.thumbnail.toJPEG).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(120_001);
    expect(stopped).toHaveBeenLastCalledWith('a');
    expect(await session.describe('a', 'zh-CN')).toBe('');
    expect(assistant.run).not.toHaveBeenCalled();
  });
  it('prevents cancelled display countdowns from taking a snapshot', async () => {
    vi.useFakeTimers();
    const { session, target, sources, selected } = setup();
    selected.id = 'screen:11';
    const choose = async () => (await session.list('a', 'screen', target))![0].token;
    const pending = session.preview('a', await choose());
    session.stop();
    await vi.advanceTimersByTimeAsync(3001);
    expect(await pending).toBeNull();
    expect(sources.mock.calls).toEqual([['screen', 0]]);
    const next = session.preview('a', await choose());
    await vi.advanceTimersByTimeAsync(3001);
    expect(await next).toBeTruthy();
    expect(sources.mock.calls.at(-1)).toEqual(['screen', 1536]);
    session.stop();
  });
  it('cancels inference and ignores results after revocation', async () => {
    const { session, assistant, preview } = setup();
    await preview();
    const pending = session.describe('a', 'zh-CN');
    session.stop('older');
    expect(assistant.cancel).not.toHaveBeenCalled();
    session.stop();
    expect(assistant.cancel).toHaveBeenCalledOnce();
    expect(await pending).toBe('');
  });
});
