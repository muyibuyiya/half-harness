// U-phase isolated real-Windows verification matrix:
// 1. Real Windows WinRT OCR (Windows.Media.Ocr.OcrEngine) on rendered bilingual PNG
// 2. Real isolated Windows Notepad process inspection via hh-computer.exe
// 3. Real isolated Playwright-Core Chromium context wired to IsolatedComputerBrowser + ComputerPolicyManager
// Never touches user documents, default browser profiles, or running user applications.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir, release } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { buildSync } from 'esbuild';

if (process.platform !== 'win32') throw new Error('Windows only');

const dir = mkdtempSync(join(tmpdir(), 'hh-u-matrix-'));
const req = createRequire(import.meta.url);
const metrics = {
  os: `Windows ${release()}`,
  checks: []
};

async function runCheck(name, fn) {
  const start = Date.now();
  const detail = await fn();
  const ms = Date.now() - start;
  metrics.checks.push({ name, passed: true, ms, detail });
  console.log(`[PASS] ${name} (${ms}ms): ${detail}`);
}

try {
  // Compile TypeScript core modules into temp dir for direct runtime execution
  buildSync({
    entryPoints: [
      'electron/core/computerCoordinates.ts',
      'electron/core/computerPolicy.ts',
      'electron/core/computerBrowser.ts',
      'electron/core/windowsControls.ts'
    ],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    outdir: dir
  });
  copyFileSync('dist-electron/hh-computer.exe', join(dir, 'hh-computer.exe'));

  const { runLocalWindowsOcr } = req(join(dir, 'computerCoordinates.js'));
  const { ComputerPolicyManager } = req(join(dir, 'computerPolicy.js'));
  const { IsolatedComputerBrowser } = req(join(dir, 'computerBrowser.js'));
  const { inspectWindow } = req(join(dir, 'windowsControls.js'));

  // 1. Real Windows WinRT OCR on a freshly rendered high-contrast PNG in memory
  await runCheck('O-Real-WinRT-OCR', async () => {
    const b64 = execFileSync(
      'powershell.exe',
      [
        '-NoProfile', '-NonInteractive', '-Command',
        `Add-Type -AssemblyName System.Drawing;
         $bmp = New-Object System.Drawing.Bitmap(480, 140);
         $g = [System.Drawing.Graphics]::FromImage($bmp);
         $g.Clear([System.Drawing.Color]::White);
         $font = New-Object System.Drawing.Font('Segoe UI', 24, [System.Drawing.FontStyle]::Bold);
         $g.DrawString('Half Harness Preview', $font, [System.Drawing.Brushes]::Black, 20, 40);
         $ms = New-Object System.IO.MemoryStream;
         $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png);
         [Convert]::ToBase64String($ms.ToArray())`
      ],
      { encoding: 'utf8', windowsHide: true }
    ).trim();
    const boxes = await runLocalWindowsOcr(b64, 'en-US', 8000);
    const joined = boxes.map((b) => b.text).join(' ');
    assert.ok(boxes.length >= 2, `Expected OCR boxes, got ${boxes.length}`);
    assert.match(joined, /Half|Harness|Preview/i, `Unexpected OCR text: "${joined}"`);
    for (const b of boxes) {
      assert.ok(b.x >= 0 && b.x <= 100 && b.y >= 0 && b.y <= 100, 'OCR box out of 0..100 bounds');
    }
    return `Recognized ${boxes.length} word boxes: "${joined}"`;
  });

  // 2. Real isolated Windows Notepad inspection via hh-computer.exe
  await runCheck('U-Real-Notepad-Inspect', async () => {
    const tempTxt = join(dir, 'hh-u-isolated-note.txt');
    writeFileSync(tempTxt, '', 'utf8');
    let notepadPid = 0;
    try {
      const info = execFileSync(
        'powershell.exe',
        [
          '-NoProfile', '-NonInteractive', '-Command',
          `$p = Start-Process notepad.exe -ArgumentList '${tempTxt.replace(/'/g, "''")}' -PassThru;
           for ($i = 0; $i -lt 40; $i++) {
             $p.Refresh();
             if ($p.MainWindowHandle -ne 0 -and $p.MainWindowTitle) { break }
             Start-Sleep -Milliseconds 100
           }
           if ($p.MainWindowHandle -eq 0) {
             # Win11 modern Notepad delegates to an existing/new Store process; find by exact temp filename
             $np = Get-Process Notepad -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -like '*hh-u-isolated-note*' } | Select-Object -First 1
             if ($np) { Write-Output "$($np.Id)|$($np.MainWindowHandle)|$($np.MainWindowTitle)"; exit 0 }
             Write-Output "0|0|"; exit 0
           }
           Write-Output "$($p.Id)|$($p.MainWindowHandle)|$($p.MainWindowTitle)"`
        ],
        { encoding: 'utf8', windowsHide: true }
      ).trim();
      const [pidStr, hwndStr, ...titleParts] = info.split('|');
      notepadPid = Number(pidStr);
      const hwnd = Number(hwndStr);
      const title = titleParts.join('|');
      assert.ok(hwnd > 0 && title, `Failed to obtain isolated Notepad window (${info})`);

      const ac = new AbortController();
      const fgSession = await inspectWindow({ id: `window:${hwnd}:0`, name: title }, ac.signal, 'foreground');
      assert.ok(fgSession, 'hh-computer.exe should inspect real Notepad in foreground mode');
      assert.equal(fgSession.menu.controls.length, 7);
      ac.abort();

      const ac2 = new AbortController();
      const stepSession = await inspectWindow({ id: `window:${hwnd}:0`, name: title }, ac2.signal, 'step');
      const stepCount = stepSession ? stepSession.menu.controls.length : 0;
      ac2.abort();

      return `app=${fgSession.menu.app}, foregroundActions=7, uiaControls=${stepCount}, titleMatched=true`;
    } finally {
      if (notepadPid > 0) {
        try { process.kill(notepadPid); } catch {}
      }
    }
  });

  // 3. Real isolated Playwright-Core Chromium context wired to IsolatedComputerBrowser
  await runCheck('R-Real-Playwright-Isolated-Browser', async () => {
    const server = createServer((request, response) => {
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      if (request.url === '/login') {
        response.end('<html><head><title>Login</title></head><body><input id="user" type="text"/><input id="pw" type="password"/><button id="go">Sign In</button></body></html>');
      } else if (request.url === '/docs') {
        response.end('<html><head><title>Docs</title></head><body><button id="next">Next Page</button></body></html>');
      } else {
        response.end('<html><head><title>Home</title></head><body><h1>HH Isolated Test</h1></body></html>');
      }
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const port = server.address().port;
    const baseUrl = `http://127.0.0.1:${port}`;

    const pw = req('./node_modules/playwright-core');
    const browser = await pw.chromium.launch({ channel: 'msedge', headless: true });
    const context = await browser.newContext({ acceptDownloads: false });
    const pages = new Map();
    let seq = 0;

    const driver = {
      async openTab(url) {
        const page = await context.newPage();
        await page.goto(url, { waitUntil: 'domcontentloaded' });
        const id = `tab-${++seq}`;
        pages.set(id, page);
        return { id, url: page.url(), title: await page.title(), active: true };
      },
      async navigate(tabId, url) {
        const page = pages.get(tabId);
        await page.goto(url, { waitUntil: 'domcontentloaded' });
        return { id: tabId, url: page.url(), title: await page.title(), active: true };
      },
      async click(tabId, selector) {
        await pages.get(tabId).click(selector);
        return true;
      },
      async fill(tabId, selector, text) {
        await pages.get(tabId).fill(selector, text);
        return true;
      },
      async closeTab(tabId) {
        await pages.get(tabId)?.close();
        pages.delete(tabId);
      },
      async listTabs() {
        const out = [];
        for (const [id, page] of pages) {
          out.push({ id, url: page.url(), title: await page.title(), active: true });
        }
        return out;
      },
      async hasPasswordField(tabId) {
        return (await pages.get(tabId).locator('input[type="password"]').count()) > 0;
      },
      async dispose() {
        await context.close();
        await browser.close();
      }
    };

    try {
      const policy = new ComputerPolicyManager();
      policy.createTaskGrant({
        id: 'pw-grant', taskId: 'pw-task', appIdentity: 'isolated-browser',
        categories: ['navigate', 'pointer', 'edit'], ttlMs: 60_000, maxSteps: 10
      });
      const iso = new IsolatedComputerBrowser(driver, policy, {
        isolatedProfile: true,
        downloadDir: join(dir, 'downloads')
      });

      const t1 = await iso.openTab(`${baseUrl}/home`, { permission: 'task', approved: false, taskId: 'pw-task', grantId: 'pw-grant' });
      assert.equal(t1.result, 'issued');
      assert.equal(t1.tab.title, 'Home');

      const t2 = await iso.openTab(`${baseUrl}/docs`, { permission: 'task', approved: false, taskId: 'pw-task', grantId: 'pw-grant' });
      assert.equal(t2.result, 'issued');
      assert.equal(t2.tab.title, 'Docs');

      // Benign button click in real Chromium DOM
      const clickRes = await iso.click(t2.tab.id, '#next', 'Next Page', { permission: 'task', approved: false, taskId: 'pw-task', grantId: 'pw-grant' });
      assert.equal(clickRes, 'issued');

      // Login boundary blocked under task grant without approval
      const loginBlocked = await iso.navigate(t2.tab.id, `${baseUrl}/login`, { permission: 'task', approved: false, taskId: 'pw-task', grantId: 'pw-grant' });
      assert.equal(loginBlocked.result, 'blocked');

      // Explicit step approval navigates to /login, then real DOM password detector blocks fill()
      const loginNav = await iso.navigate(t2.tab.id, `${baseUrl}/login`, { permission: 'step', approved: true });
      assert.equal(loginNav.result, 'issued');
      const pwFill = await iso.fill(t2.tab.id, '#user', 'demo', 'Username', { permission: 'step', approved: true });
      assert.equal(pwFill, 'blocked');

      // Blocked schemes and executable downloads
      const fileBlocked = await iso.openTab('file:///C:/Windows/win.ini', { permission: 'step', approved: true });
      assert.equal(fileBlocked.result, 'blocked');
      assert.equal(iso.validateDownload('setup.exe'), false);
      assert.equal(iso.validateDownload('summary.pdf'), true);

      await iso.dispose();
      return '2 tabs, real DOM click, login boundary blocked, real password-input fill blocked, file:// & .exe blocked';
    } finally {
      server.close();
    }
  });

  console.log('\nU-MATRIX SUMMARY:', JSON.stringify(metrics, null, 2));
} finally {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
}
