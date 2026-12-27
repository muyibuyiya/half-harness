// Isolated real-desktop Windows verification for M (Foreground navigation + Pointer hover/click + negative cases).
// Uses dedicated visible WPF owner & target windows only; never touches real user applications.
import { execFileSync, spawn } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import assert from 'node:assert/strict';

if (process.platform !== 'win32') throw new Error('Windows only');

const dir = mkdtempSync(join(tmpdir(), 'hh-real-desktop-'));
const fx = join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319');
const harnessExe = join(dir, 'RealDesktopHarness.exe');
copyFileSync('dist-electron/hh-computer.exe', join(dir, 'hh-computer.exe'));

execFileSync(
  join(fx, 'csc.exe'),
  [
    '/nologo', '/utf8output', '/codepage:65001', '/platform:x64',
    '/out:' + harnessExe,
    '/r:System.Xaml.dll',
    ...['PresentationFramework', 'PresentationCore', 'WindowsBase'].map(n => '/r:' + join(fx, 'WPF', n + '.dll')),
    join('scripts', 'remote-beta', 'RealDesktopHarness.cs')
  ],
  { windowsHide: true, stdio: 'inherit' }
);

function spawnHarness(role) {
  const proc = spawn(harnessExe, [role], { stdio: ['pipe', 'pipe', 'inherit'] });
  const rl = createInterface({ input: proc.stdout });
  const queue = [];
  const waiters = [];
  rl.on('line', (line) => {
    if (waiters.length) waiters.shift()(line);
    else queue.push(line);
  });
  const nextLine = (prefix) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timeout waiting for ${prefix || 'line'} on ${role}`)), 8000);
    const check = (line) => {
      if (!prefix || line.startsWith(prefix)) {
        clearTimeout(timer);
        resolve(line);
      } else {
        wait();
      }
    };
    const wait = () => {
      if (queue.length) check(queue.shift());
      else waiters.push(check);
    };
    wait();
  });
  return { proc, nextLine, send: (cmd) => proc.stdin.write(cmd + '\n') };
}

function runComputerStep(request, stepCmd, allowOwner) {
  return new Promise((resolve) => {
    const child = spawn(join(dir, 'hh-computer.exe'), [], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    let out = '';
    let menu = null;
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', async (chunk) => {
      out += chunk;
      if (!menu && out.includes('\n')) {
        try { menu = JSON.parse(out.split('\n')[0]); } catch {}
        if (allowOwner && child.pid) {
          allowOwner.send('allow:' + child.pid);
          await allowOwner.nextLine('allowed:');
        }
        if (stepCmd) {
          const payload = typeof stepCmd === 'function' ? stepCmd(menu) : stepCmd;
          if (payload === null) child.kill();
          else child.stdin.write(JSON.stringify(payload) + '\n');
        }
      }
    });
    child.on('close', (code) => resolve({ code, menu }));
    child.stdin.write(JSON.stringify(request) + '\n');
  });
}

function inspectOnly(request, allowOwner) {
  return new Promise((resolve) => {
    const child = spawn(join(dir, 'hh-computer.exe'), [], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    let out = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      out += chunk;
      if (out.includes('\n')) {
        const menu = JSON.parse(out.split('\n')[0]);
        resolve({
          menu,
          execute: async (cmd) => {
            if (allowOwner && child.pid) {
              allowOwner.send('allow:' + child.pid);
              await allowOwner.nextLine('allowed:');
            }
            return new Promise((done) => {
              child.once('close', (code) => done(code));
              child.stdin.write(JSON.stringify(cmd) + '\n');
            });
          },
          kill: () => child.kill()
        });
      }
    });
    child.stdin.write(JSON.stringify(request) + '\n');
  });
}

const owner = spawnHarness('owner');
const target = spawnHarness('target');
let savedCursor = null;

try {
  const ownerReady = (await owner.nextLine('ready:')).split(':');
  const targetReady = (await target.nextLine('ready:')).split(':');
  const ownerHwnd = Number(ownerReady[1]);
  const ownerPid = Number(ownerReady[2]);
  const targetHwnd = Number(targetReady[1]);
  const targetTitle = targetReady.slice(3).join(':');

  owner.send('cursor');
  const curLine = (await owner.nextLine('cursor:')).split(':');
  savedCursor = [Number(curLine[1]), Number(curLine[2])];

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function focusOwner() {
    target.send(`handoff:${ownerHwnd}`);
    await target.nextLine('handed:');
    owner.send('focus');
    const res = await owner.nextLine('focused:');
    assert.equal(res, 'focused:1', 'Owner window must hold foreground focus');
    await sleep(150);
  }
  async function getStats() {
    target.send('stats');
    const line = await target.nextLine('stats:');
    const map = {};
    for (const part of line.split(':').slice(1)) {
      const [k, v] = part.split('=');
      map[k] = Number(v);
    }
    return map;
  }

  // 1. Foreground navigation: activate + wheelDown + pageDown
  await focusOwner();
  let r = await runComputerStep(
    { hwnd: targetHwnd, title: targetTitle, owner: ownerPid, foreground: true, pointer: false },
    { index: 0, text: '', count: 1 }, // activate
    owner
  );
  console.log('step1:', r.code, r.menu ? r.menu.app : 'NO_MENU', 'stats:', await getStats());
  assert.equal(r.code, 0, 'foreground activate should succeed');
  let st = await getStats();
  assert.equal(st.fg, 1, 'target should be foreground after activate');

  await focusOwner();
  r = await runComputerStep(
    { hwnd: targetHwnd, title: targetTitle, owner: ownerPid, foreground: true, pointer: false },
    { index: 6, text: '', count: 1 }, // wheelDown
    owner
  );
  assert.equal(r.code, 0, 'foreground wheelDown should succeed');
  st = await getStats();
  assert.ok(st.rawWheels >= 1, 'target HWND should receive real WM_MOUSEWHEEL (rawWheels=' + st.rawWheels + ', wpfWheels=' + st.wheels + ')');
  console.log('[PASS] Foreground navigation: activate + wheelDown (rawWheels=' + st.rawWheels + ', wpfWheels=' + st.wheels + ')');

  // 2. Pointer hover: cursor moves to button center, click count remains 0
  await focusOwner();
  r = await runComputerStep(
    { hwnd: targetHwnd, title: targetTitle, owner: ownerPid, foreground: false, pointer: true },
    (menu) => {
      const idx = menu.controls.findIndex((c) => c.action === 'hover' && c.label === 'Preview');
      assert.ok(idx >= 0, 'hover Preview missing');
      return { index: idx, text: '', count: 1 };
    },
    owner
  );
  assert.equal(r.code, 0, 'pointer hover should succeed (got code ' + r.code + ')');
  st = await getStats();
  assert.equal(st.clicks, 0, 'hover must not click');
  const dx = Math.abs(st.curX - st.btnX);
  const dy = Math.abs(st.curY - st.btnY);
  console.log(`[INFO] Pointer hover: btn=(${st.btnX},${st.btnY}) cur=(${st.curX},${st.curY}) delta=(${dx},${dy}) clicks=${st.clicks}`);
  assert.ok(dx <= 3 && dy <= 3, `cursor should be at button center (delta ${dx},${dy})`);
  console.log('[PASS] Pointer hover landed at physical button center with 0 clicks');

  // 3. Pointer buttonClick: click count increments by exactly 1
  await focusOwner();
  r = await runComputerStep(
    { hwnd: targetHwnd, title: targetTitle, owner: ownerPid, foreground: false, pointer: true },
    (menu) => {
      const idx = menu.controls.findIndex((c) => c.action === 'buttonClick' && c.label === 'Preview');
      assert.ok(idx >= 0, 'buttonClick Preview missing');
      return { index: idx, text: '', count: 1 };
    },
    owner
  );
  assert.equal(r.code, 0, 'pointer buttonClick should succeed');
  st = await getStats();
  assert.equal(st.clicks, 1, 'buttonClick must increment click count to exactly 1');
  console.log('[PASS] Pointer buttonClick incremented click count to 1');

  // 4. Negative test: Occlusion blocks hover and buttonClick, click count stays 1
  await focusOwner();
  const occSession = await inspectOnly({ hwnd: targetHwnd, title: targetTitle, owner: ownerPid, foreground: false, pointer: true }, owner);
  target.send('occlude');
  await target.nextLine('occluded');
  await sleep(150);
  const occCode = await occSession.execute({ index: 1, text: '', count: 1 });
  assert.equal(occCode, 2, 'occluded buttonClick must be blocked (code 2)');
  st = await getStats();
  assert.equal(st.clicks, 1, 'occluded buttonClick must not increment clicks');
  target.send('unocclude');
  await target.nextLine('unoccluded');
  console.log('[PASS] Occlusion blocked buttonClick (code=2, clicks still 1)');

  // 5. Negative test: Window move invalidates inspected action
  await focusOwner();
  const moveSession = await inspectOnly({ hwnd: targetHwnd, title: targetTitle, owner: ownerPid, foreground: false, pointer: true }, owner);
  target.send('move');
  await target.nextLine('moved');
  await sleep(100);
  const moveCode = await moveSession.execute({ index: 1, text: '', count: 1 });
  assert.equal(moveCode, 2, 'moved window must block stale action (code 2)');
  st = await getStats();
  assert.equal(st.clicks, 1, 'moved window must not click');
  console.log('[PASS] Window move blocked stale buttonClick (code=2)');

  // 6. Negative test: Button rename invalidates inspected action
  await focusOwner();
  const renameSession = await inspectOnly({ hwnd: targetHwnd, title: targetTitle, owner: ownerPid, foreground: false, pointer: true }, owner);
  target.send('rename');
  await target.nextLine('renamed');
  await sleep(100);
  const renameCode = await renameSession.execute({ index: 1, text: '', count: 1 });
  assert.equal(renameCode, 2, 'renamed button must block stale action (code 2)');
  st = await getStats();
  assert.equal(st.clicks, 1, 'renamed button must not click');
  console.log('[PASS] Button rename blocked stale buttonClick (code=2)');

  // 7. Negative test: Owner blur (target already foreground instead of owner) blocks execution
  await focusOwner();
  await runComputerStep({ hwnd: targetHwnd, title: targetTitle, owner: ownerPid, foreground: true, pointer: false }, { index: 0, text: '', count: 1 }, owner);
  const blurSession = await runComputerStep(
    { hwnd: targetHwnd, title: targetTitle, owner: ownerPid, foreground: false, pointer: true },
    { index: 0, text: '', count: 1 },
    owner
  );
  assert.equal(blurSession.code, 2, 'execution when owner is not foreground must be blocked (code 2)');
  console.log('[PASS] Owner blur blocked pointer action (code=2)');

  // 8. Negative test: Target process exits before execution
  await focusOwner();
  const exitSession = await inspectOnly({ hwnd: targetHwnd, title: targetTitle, owner: ownerPid, foreground: false, pointer: true }, owner);
  target.send('close');
  await once(target.proc, 'exit');
  const exitCode = await exitSession.execute({ index: 0, text: '', count: 1 });
  assert.equal(exitCode, 2, 'closed target must block execution (code 2)');
  console.log('[PASS] Target exit blocked execution (code=2)');

  console.log('ALL REAL-DESKTOP M VERIFICATION CHECKS PASSED!');
} finally {
  if (savedCursor) {
    try { owner.send(`setcursor:${savedCursor[0]}:${savedCursor[1]}`); await owner.nextLine('cursor-set'); } catch {}
  }
  try { owner.proc.kill(); } catch {}
  try { target.proc.kill(); } catch {}
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
}
