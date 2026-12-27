// Windows only. Run after npm run build:electron. This never enumerates other windows.
import startFixture from './computer-fixture.cjs';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';

if (process.platform !== 'win32') throw Error('Windows only');
const dir = mkdtempSync(join(tmpdir(), 'hh-control-check-'));
const abort = new AbortController();
let fixture;
const deadline = setTimeout(() => {
  abort.abort();
  fixture?.kill();
}, 25000);
try {
  copyFileSync('dist-electron/hh-computer.exe', join(dir, 'hh-computer.exe'));
  buildSync({
    entryPoints: ['electron/core/windowsControls.ts'],
    bundle: true,
    platform: 'node',
    outfile: join(dir, 'controls.cjs')
  });
  const { inspectWindow } = createRequire(import.meta.url)(join(dir, 'controls.cjs'));
  fixture = startFixture(dir);
  const lines = createInterface({ input: fixture.stdout })[Symbol.asyncIterator]();
  const line = async () => {
    const row = await lines.next();
    assert.ok(!row.done, 'fixture stopped');
    return row.value;
  };
  const [handle, name] = (await line()).split(':');
  assert.match(name, /^Lumen [a-f0-9]{32}$/);
  const source = { id: 'window:' + handle + ':0', name };
  async function menu() {
    const session = await inspectWindow(source, abort.signal);
    assert.ok(session, 'expected accessible fixture');
    assert.equal(session.menu.app, 'ComputerFixture');
    assert.ok(!JSON.stringify(session.menu).includes('Private field'));
    return session;
  }
  assert.equal(await inspectWindow({ ...source, name: 'stale' }, abort.signal), null);
  async function step(action, expected, text = '') {
    const session = await menu();
    const i = session.menu.controls.findIndex(
      (c) => c.action === action && (action !== 'click' || c.label === 'Preview')
    );
    assert.ok(i >= 0, action + ' missing');
    assert.equal(await session.execute(i, text), 'issued');
    assert.equal(await line(), expected);
    assert.equal(await session.execute(i, text), 'blocked');
  }
  fixture.stdin.write('foreground\n');
  assert.equal(await line(), 'foreground-passed');
  const pointer = await inspectWindow(source,abort.signal,'pointer');
  assert.deepEqual(pointer.menu.controls.map(c=>[c.action,c.label]), [['hover','Preview'],['buttonClick','Preview']]);
  assert.equal(await pointer.execute(1, '', 2, () => true), 'blocked');
  const navigation = await inspectWindow(source,abort.signal,'foreground');
  assert.deepEqual(navigation.menu.controls.map(c=>c.action),
    ['activate','pageUp','pageDown','homeKey','endKey','wheelUp','wheelDown']);
  assert.equal(await navigation.execute(1,'',2,()=>true),'blocked');
  console.log('Foreground transition simulation, targeted key pairs, wheel and multi-action denial passed');
  const start = await menu();
  assert.equal(start.menu.controls.filter((c) => c.action === 'type').length, 1);
  assert.equal(
    await start.execute(
      start.menu.controls.findIndex((c) => c.action === 'type'),
      'no\nsubmit'
    ),
    'blocked'
  );
  await step('click', 'clicked');
  await step('type', 'input=你好 HH', '你好 HH');
  await step('down', 'down');
  await step('up', 'up');
  await step('right', 'right');
  await step('left', 'left');
  await step('check', 'check');
  await step('uncheck', 'uncheck');
  await step('select', 'select');
  const batch = await menu();
  let permits = 0;
  const down = batch.menu.controls.findIndex(c => c.action === 'down');
  assert.equal(await batch.execute(down, '', 3, () => ++permits <= 2), 'issued');
  assert.equal(permits, 2);
  for (let i = 0; i < 3; i++) assert.equal(await line(), 'down');
  const denied = await menu();
  const up = denied.menu.controls.findIndex(c => c.action === 'up');
  assert.equal(await denied.execute(up, '', 2, () => false), 'uncertain');
  assert.equal(await line(), 'up');
  const bad = await menu();
  assert.equal(await bad.execute(bad.menu.controls.findIndex(c => c.label === 'Preview'), '', 2, () => true), 'blocked');
  const stalePointer = await inspectWindow(source,abort.signal,'pointer');
  assert.ok(stalePointer);
  const stale = await menu();
  assert.equal(stale.menu.controls.filter((c) => c.action === 'type').length, 0);
  fixture.stdin.write('rename\n');
  assert.equal(await line(), 'renamed');
  assert.equal(await stalePointer.execute(1,''),'blocked');
  console.log('Pointer scope, simulated occlusion, takeover and stale button denial passed');
  assert.equal(
    await stale.execute(
      stale.menu.controls.findIndex((c) => c.label === 'Preview'),
      ''
    ),
    'blocked'
  );
  console.log(
    'Windows UIA fixture passed: click, Unicode, two-axis scrolling, checkbox, radio, protected/filled fields, stale and duplicate actions'
  );
} finally {
  clearTimeout(deadline);
  abort.abort();
  if (fixture && fixture.exitCode == null && !fixture.signalCode) {
    const exited = once(fixture, 'exit');
    fixture.kill();
    await exited;
  }
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
}
