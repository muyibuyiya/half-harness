import test from 'node:test';
import { createServer } from 'node:http';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { generateKeyPairSync, createHash, sign } from 'node:crypto';
import { bridge, projectSource } from './bridge.mjs';
function temporary(t) {
  const dir = mkdtempSync(join(tmpdir(), 'hh-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
test('only selected project and allowed fields', (t) => {
  const dir = temporary(t);
  mkdirSync(join(dir, 'conversations'));
  const write = (file, data) => writeFileSync(join(dir, file + '.json'), JSON.stringify(data));
  write('sessions-index', {
    projects: [{ name: 'Selected', id: '1', path: 'secret' }],
    conversationOrder: ['a', 'b', 'c'],
  });
  for (const id of ['a', 'b', 'c'])
    write('conversations/' + id, {
      id,
      projectId: id === 'b' ? '2' : '1',
      archived: id === 'c',
      title: id,
      updatedAt: 10,
      sharedBoard: 'secret',
      panes: [{ history: 'secret' }],
    });
  assert.deepEqual(projectSource(dir, '1').snapshot(), {
    name: 'Selected',
    sessions: [{ title: 'a', updated: 10, panes: 1 }],
  });
  assert.throws(() => projectSource(dir, '3').snapshot());
});
test('expired code, invalid signature, replay, revocation and scope isolation', async (t) => {
  const stateDir = temporary(t);
  const listener = createServer();
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  t.after(() => listener.close());
  const origin = 'http://127.0.0.1:' + listener.address().port;
  let clock = 0;
  const config = { origin, stateDir, source: projectSource(), notify: () => {}, now: () => clock };
  const app = bridge(config);
  listener.on('request', (req, res) => app.server.emit('request', req, res));
  const post = (path, data, from = origin) =>
    fetch(origin + path, {
      method: 'POST',
      headers: { origin: from, 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const raw = publicKey.export({ type: 'spki', format: 'der' });
  const id = createHash('sha256').update(raw).digest('base64url');
  const key = raw.toString('base64');
  const pair = async () => {
    const invite = app.issue().split('=')[1];
    const code = (await (await post('/pair', { key, invite })).json()).code;
    assert.equal((await post('/pair', { key, invite })).status, 410);
    return code;
  };
  const invite = app.issue().split('=')[1];
  clock += 300001;
  assert.equal((await post('/pair', { key, invite })).status, 410);
  const signed = async () => {
    const { nonce } = await (await post('/challenge', { id })).json();
    const signature = sign('sha256', Buffer.from('hh-view-v1|' + origin + '|' + nonce), {
      key: privateKey,
      dsaEncoding: 'ieee-p1363',
    }).toString('base64');
    return { nonce, signature, id };
  };
  assert.equal((await post('/pair', { key }, 'https://example.org')).status, 403);
  const old = await pair();
  clock += 300001;
  assert.ok(!app.approve(old));
  assert.ok(app.approve(await pair()));
  assert.deepEqual(bridge({ ...config, source: { scope: 'other' } }).list(), []);
  const first = await signed();
  assert.equal((await post('/view', first)).status, 200);
  assert.equal((await post('/view', first)).status, 403);
  assert.equal((await post('/view', { ...(await signed()), signature: 'AAAA' })).status, 403);
  const stale = await signed();
  clock += 30001;
  assert.equal((await post('/view', stale)).status, 403);
  const revoked = await signed();
  assert.ok(app.revoke(id));
  assert.equal((await post('/view', revoked)).status, 403);
  assert.deepEqual(bridge(config).list(), []);
});

test('read-only live scope, event selection, bounded text and archive', async (t) => {
  const { liveSource } = await import('./live.mjs');
  const dir = temporary(t);
  const conversation = {
    id: 'c',
    projectId: 'p',
    title: 'test',
    panes: [
      {
        id: 'a',
        title: 'a',
        messages: [
          { id: '1', role: 'user', content: 'visible', images: ['secret'] },
          {
            id: '2',
            role: 'assistant',
            content: 'hello',
            reasoning: 'secret',
            toolCalls: ['secret'],
          },
          { id: '3', role: 'assistant', isCompactionSummary: true, content: 'secret' },
          { id: '4', role: 'user', fromPaneHandle: 'x', content: 'secret' },
        ],
      },
      { id: 'b', temporary: true, messages: [{ content: 'secret' }] },
    ],
  };
  const options = {
    dir,
    projectId: 'p',
    conversationId: 'c',
    getStore: () => ({ projects: [{ id: 'p', name: 'project' }], conversations: [conversation] }),
  };
  const source = liveSource(options);
  assert.notEqual(source.scope, projectSource(dir, 'p').scope);
  assert.notEqual(source.scope, liveSource({ ...options, conversationId: 'd' }).scope);
  assert.throws(() => bridge({ source, stateDir: dir, origin: 'https://example.org' }));
  const first = source.snapshot();
  assert.equal(first.panes[0].messages.length, 2);
  assert.ok(!JSON.stringify(first).includes('secret'));
  const info = { conversationId: 'c', paneId: 'a', messageId: '5' };
  source.event({ ...info, type: 'text_delta', conversationId: 'other', delta: 'secret' });
  assert.equal(source.snapshot(first.revision).unchanged, true);
  source.event({ ...info, type: 'run_start' });
  source.event({ ...info, type: 'reasoning_delta', delta: 'secret' });
  source.event({ ...info, type: 'text_delta', delta: 'x'.repeat(17000) });
  assert.equal(source.snapshot().panes[0].messages.at(-1).content.length, 16000);
  assert.ok(!JSON.stringify(source.snapshot()).includes('secret'));
  conversation.archived = true;
  assert.throws(() => source.snapshot());
});

test('saved sharing keeps independent conversations separate and checks membership on every read', async (t) => {
  const { catalog, savedSource, pilotRouter } = await import('./saved.mjs');
  const dir = temporary(t);
  mkdirSync(join(dir, 'conversations'));
  const save = (p, value) => writeFileSync(join(dir, p + '.json'), JSON.stringify(value));
  const index = { projects: [{ id: 'p', name: 'demo' }], conversationOrder: ['a', 'b', 'c'] };
  save('sessions-index', index);
  const conversation = {
    id: 'a',
    projectId: null,
    title: 'standalone',
    panes: [{ id: 'a', messages: [] }],
  };
  save('conversations/a', conversation);
  save('conversations/b', { ...conversation, id: 'b', projectId: 'p' });
  save('conversations/c', { ...conversation, id: 'c', archived: true });
  const list = catalog(dir);
  assert.equal(list.length, 2);
  const a = savedSource(
      dir,
      list.find((c) => !c.projectId),
    ),
    b = savedSource(
      dir,
      list.find((c) => c.projectId),
    );
  assert.notEqual(a.scope, b.scope);
  assert.equal(a.snapshot().name, '独立对话');
  const router = pilotRouter({ stateDir: dir, origin: 'http://127.0.0.1:17864' });
  const demo = router.active;
  router.share(a);
  assert.notEqual(router.active, demo);
  router.stop();
  assert.equal(router.active, demo);
  save('conversations/a', { ...conversation, projectId: 'p' });
  assert.throws(() => a.snapshot());
  save('sessions-index', { ...index, conversationOrder: [] });
  assert.throws(() => b.snapshot());
});

test('project grants isolate selections, new projects, tools and desktop navigation', async (t) => {
  const { workspaceSource } = await import('./saved.mjs');
  const dir = temporary(t);
  const store = {
    projects: [
      { id: 'p', name: 'allowed' },
      { id: 'q', name: 'other' },
    ],
    conversations: [],
    activeConversationId: 'b',
  };
  const add = (id, projectId, title) =>
    store.conversations.push({
      id,
      projectId,
      title,
      panes: [
        {
          id: 'pane',
          messages: [
            {
              id: 'm',
              role: 'assistant',
              content: 'ok',
              reasoning: 'secret',
              toolCalls: [{ name: 'read_file', status: 'done', args: 'secret', result: 'secret' }],
              changedFiles: [{ relPath: 'secret/test.ts', additions: 4, diff: 'secret' }],
            },
          ],
        },
      ],
    });
  add('a', 'p', 'one');
  add('b', 'q', 'two');
  add('c', null, 'independent');
  const base = { dir, getStore: () => store };
  const selected = workspaceSource({ ...base, ids: ['p'] });
  const both = workspaceSource({ ...base, ids: ['q', 'p'] });
  const all = workspaceSource({ ...base, all: true });
  assert.notEqual(both.scope, all.scope);
  assert.equal(both.scope, workspaceSource({ ...base, ids: ['p', 'q'] }).scope);
  const key = both.snapshot().workspace.threads[1].key;
  assert.equal(selected.snapshot(null, key).title, 'one');
  assert.equal(both.snapshot(null, key).title, 'two');
  assert.equal(store.activeConversationId, 'b');
  assert.ok(!JSON.stringify(all.snapshot()).includes('secret'));
  assert.equal(all.snapshot().panes[0].messages[0].activity.files[0].name, 'test.ts');
  store.projects.push({ id: 'r', name: 'new' });
  add('d', 'r', 'future');
  assert.equal(all.snapshot().workspace.threads.length, 3);
  assert.equal(both.snapshot().workspace.threads.length, 2);
  assert.equal(workspaceSource({ ...base, independent: true }).snapshot().title, 'independent');
  store.conversations[0].archived = true;
  assert.equal(selected.snapshot().panes.length, 0);
});

test('remote controls enforce scope, current run, decision and duplicate IDs', async (t) => {
  const { workspaceSource } = await import('./saved.mjs');
  const calls = [];
  const opts = {
    dir: temporary(t),
    ids: ['p'],
    getStore: () => ({
      projects: [{ id: 'p' }],
      conversations: [
        { id: 'c', projectId: 'p', panes: [{ id: 'x', model: 'test', messages: [] }] },
      ],
    }),
    dispatch: async (cmd) => {
      calls.push(cmd);
      return { ok: true };
    },
  };
  const read = workspaceSource(opts),
    chat = workspaceSource({ ...opts, access: 'chat' }),
    review = workspaceSource({ ...opts, access: 'review' });
  assert.equal(read.action, undefined);
  assert.notEqual(read.scope, chat.scope);
  assert.notEqual(review.scope, chat.scope);
  assert.throws(() => workspaceSource({ ...opts, getStore: null, access: 'chat' }));
  const w = chat.snapshot().workspace;
  const cmd = {
    id: 'unique-request-1',
    kind: 'send',
    model: 'test',
    pane: w.control.panes[0].key,
    thread: w.active,
    text: 'hello',
    run: null,
  };
  assert.equal(await chat.action({ ...cmd, pane: 'wrong' }, 'device'), undefined);
  assert.ok(await chat.action(cmd, 'device'));
  assert.equal(await chat.action(cmd, 'device'), undefined);
  const lookup = { kind: 'receipt', id: cmd.id };
  assert.equal((await chat.action(lookup, 'device')).ok, true);
  assert.equal(await chat.action(lookup, 'other'), undefined);
  assert.equal(await review.action(lookup, 'device'), undefined);
  assert.equal(calls.length, 1);
  const ev = { type: 'run_start', runId: 'run1', messageId: 'm', paneId: 'x', conversationId: 'c' };
  for (const src of [chat, review]) {
    src.event(ev);
    src.event({
      ...ev,
      type: 'approval_request',
      request: {
        requestId: 'req',
        toolName: 'run_command',
        risk: 'exec',
        args: { command: 'secret' },
      },
    });
  }
  const pane = review.snapshot().workspace.control.panes[0];
  assert.equal(pane.approval.canApprove, false);
  const decide = {
    ...cmd,
    id: 'unique-request-2',
    kind: 'approve',
    run: pane.run,
    request: pane.approval.key,
  };
  assert.equal(await review.action(decide, 'device'), undefined);
  assert.equal(await chat.action({ ...decide, kind: 'reject' }, 'device'), undefined);
  assert.ok(await review.action({ ...decide, kind: 'reject' }, 'device'));
  assert.ok(await chat.action({ ...decide, kind: 'stop' }, 'device'));
  chat.event({ ...ev, runId: 'run2' });
  assert.equal(
    await chat.action({ ...decide, id: 'unique-request-3', kind: 'stop' }, 'device'),
    undefined,
  );
  assert.equal(calls.length, 3);
});

test('remote model and instruction controls require a current pane, valid effort and live run', async t => {
  const { workspaceSource } = await import('./saved.mjs');
  const pane = {id:'x', endpointId:'private-a', model:'Same', reasoningEffort:'off', messages:[]};
  const store = {projects:[{id:'p'}], conversations:[{id:'c',projectId:'p',panes:[pane]}]};
  const calls = [];
  const source = workspaceSource({
    dir: temporary(t), ids:['p'], getStore:()=>store, access:'chat',
    models: () => ['private-a','private-b'].map(endpointId => ({
      endpointId, model:'Same', efforts:['off','high'], apiKey:'private-key', baseUrl:'private-url'
    })),
    dispatch: async cmd => {
      if (cmd.kind === 'queue') return {ok:true,info:[{pid:'x',locked:false}]};
      calls.push(cmd);
      return {ok:true};
    }
  });
  const {workspace:w} = await source.view(undefined, undefined, 'a');
  assert.ok(!JSON.stringify(w).includes('private'));
  const p = w.control.panes[0];
  const [first, second] = w.control.models;
  assert.notEqual(first.key, second.key);
  assert.notEqual(first.label, second.label);
  assert.equal(p.current, first.key);
  assert.equal(p.locked, false);
  const cmd = {id:'choose-new-model',kind:'configure',thread:w.active,pane:p.key,run:null,
    target:second.key,model:p.model,effort:'high',revision:p.revision};
  for (const patch of [{target:'private-b'}, {effort:'max'}, {revision:undefined}, {revision:'stale'}])
    assert.equal(await source.action({...cmd,...patch},'a'),undefined);
  pane.reasoningEffort = 'high';
  assert.equal(await source.action(cmd,'a'),undefined);
  pane.reasoningEffort = 'off';
  assert.ok(await source.action(cmd,'a'));
  assert.deepEqual(calls[0].target, {endpointId:'private-b',model:'Same',effort:'high'});
  assert.equal(await source.action(cmd,'a'),undefined);
  const append = {...cmd,kind:'append',id:'add-instruction',text:'follow up'};
  assert.equal(await source.action(append,'a'),undefined);
  const event = {type:'run_start',paneId:'x',conversationId:'c',runId:'live',messageId:'m'};
  source.event(event);
  const {run,locked} = source.snapshot().workspace.control.panes[0];
  assert.equal(locked,true);
  assert.equal(await source.action({...cmd,run,id:'another-change'},'a'),undefined);
  assert.equal(await source.action(append,'a'),undefined);
  assert.ok(await source.action({...append,run},'a'));
  assert.equal(calls[1].run,'live');
  assert.equal(calls[1].target,undefined);
  source.event({...event,type:'run_end'});
  assert.equal(await source.action({...append,run,id:'stale-instruction'},'a'),undefined);
  assert.equal(calls.length,2);
});

test('questions follow live runs, hide internal IDs and cannot grant approvals', async t => {
  const { workspaceSource } = await import('./saved.mjs');
  const pane = {id:'x',model:'One',messages:[]};
  const store = {projects:[{id:'p'}], conversations:[{id:'c',projectId:'p',panes:[pane]}]};
  const calls = [];
  const set = {id:'private-question', questions:[{prompt:'Color?',options:[],multiple:false}]};
  const options = {dir:temporary(t), ids:['p'], getStore:()=>store, access:'chat',
    dispatch: async cmd => {
      if (cmd.kind === 'queue') return {ok:true, runs:[{pid:'x',run:'private-run'}],
        info:[{pid:'x',questions:[set]}]};
      calls.push(cmd);
      return {ok:true};
    }};
  const source = workspaceSource(options);
  const {workspace:w} = await source.view(undefined,undefined,'mobile');
  assert.ok(!JSON.stringify(w).includes('private-'));
  const p = w.control.panes[0];
  const cmd = {kind:'answer',id:'send-decision',thread:w.active,pane:p.key,run:p.run,model:p.model,
    revision:p.revision,request:p.questions[0].key,answers:[{choices:[],text:'blue'}],note:''};
  for (const bad of [{kind:'approve'},{run:null},{request:set.id},{revision:'old'},{answers:[]}])
    assert.equal(await source.action({...cmd,...bad},'mobile'),undefined);
  assert.ok(await source.action(cmd,'mobile'));
  assert.equal(calls[0].kind,'answer');
  assert.equal(calls[0].request,set.id);
  assert.equal(await source.action(cmd,'mobile'),undefined);
  source.event({type:'questions',paneId:'x',conversationId:'c',stamp:{runId:'private-run'},questions:[]});
  assert.equal(await source.action({...cmd,id:'stale-answer'},'mobile'),undefined);
  assert.equal(calls.length,1);
  assert.equal(workspaceSource({...options,access:'read'}).snapshot().workspace.control,undefined);
});

test('resuming a running pane isolates each device queue and invalidates its view', async (t) => {
  const { workspaceSource } = await import('./saved.mjs');
  const store = {
    projects: [{ id: 'p' }],
    conversations: [
      { id: 'c', projectId: 'p', panes: [{ id: 'x', model: 'Astra', messages: [] }] },
    ],
  };
  let first,
    withdrawn = false;
  const source = workspaceSource({
    dir: temporary(t),
    ids: ['p'],
    getStore: () => store,
    access: 'chat',
    dispatch: async (cmd) => {
      assert.equal(cmd.kind, 'queue');
      first ??= cmd.owner;
      return {
        ok: true,
        runs: [{ pid: 'x', run: 'r' }],
        items: first === cmd.owner && !withdrawn ? [{ pid: 'x', id: 'q', text: 'next' }] : [],
      };
    },
  });
  const a = await source.view(undefined, undefined, 'a');
  assert.ok(a.workspace.control.panes[0].run);
  assert.equal(a.workspace.control.panes[0].queue[0].text, 'next');
  const b = await source.view(a.revision, undefined, 'b');
  assert.deepEqual(b.workspace.control.panes[0].queue, []);
  assert.ok((await source.view(a.revision, undefined, 'a')).unchanged);
  withdrawn = true;
  assert.deepEqual(
    (await source.view(a.revision, undefined, 'a')).workspace.control.panes[0].queue,
    [],
  );
});

test('embedded settings require confirmation, rotate invites, restore grants and revoke', async (t) => {
  const { createRemoteSettings } = await import('./settings.mjs');
  const { pilotRouter } = await import('./saved.mjs');
  const { createServer } = await import('node:http');
  const { EventEmitter } = await import('node:events');
  const profile = temporary(t);
  let copied,
    router,
    connections = 0;
  const server = createServer((req, res) => router.routeRequest(req, res));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const origin = 'http://127.0.0.1:' + server.address().port;
  const setup = {
    profile,
    getStore: () => ({ projects: [{ id: 'p', name: 'Lumen Lab' }], conversations: [] }),
    copy: (s) => (copied = s),
    connect: async (notify) => {
      connections++;
      router = pilotRouter({ stateDir: profile, origin, notify });
      return {
        child: new EventEmitter(),
        router,
        get app() {
          return router.active;
        },
        stop() {},
      };
    },
  };
  const { command } = createRemoteSettings(setup);
  const start = { kind: 'start', confirmedScope: 'all-projects-and-independent', access: 'read' };
  assert.equal((await command({ kind: 'start', access: 'read' })).enabled, false);
  assert.equal(connections, 0);
  await command({ kind: 'rename', value: 'Test PC' });
  assert.equal((await createRemoteSettings(setup).command({ kind: 'state' })).device, 'Test PC');

  assert.match((await command(start)).image, /^data:image\/png/);
  const { publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const key = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  const pair = async (url, pin) =>
    fetch(url.split('#')[0] + '/pair', {
      method: 'POST',
      headers: { origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, pin, invite: url.split('=')[1] }),
    });
  await command({ kind: 'copy' });
  const old = copied;
  await command({ kind: 'renew' });
  assert.equal((await pair(old)).status, 410);
  await command({ kind: 'copy' });
  const first = (await command({ kind: 'state' })).code;
  for (let i = 0; i < 5; i++)
    assert.equal((await pair(copied, '000000')).status, i === 4 ? 410 : 422);
  assert.equal((await pair(copied, first)).status, 410);
  assert.equal((await command({ kind: 'state' })).code, undefined);
  const { code } = await command({ kind: 'renew' });
  assert.match(code, /^\d{6}$/);
  await command({ kind: 'copy' });
  assert.match(copied, /#pin=[a-zA-Z0-9_-]{43}$/);
  assert.equal((await pair(copied)).status, 422);
  assert.equal((await pair(copied, code)).status, 200);
  assert.equal((await pair(copied, code)).status, 410);
  const granted = await command({ kind: 'state' });
  assert.equal(granted.devices.length, 1);
  assert.equal(granted.code, undefined);
  assert.equal(granted.image, undefined);
  assert.equal((await command({ kind: 'stop' })).enabled, false);
  const restored = await command(start);
  assert.equal(restored.devices.length, 1);
  assert.equal((await command({ kind: 'revoke', value: restored.devices[0] })).devices.length, 0);
  await command({ kind: 'stop' });
});
