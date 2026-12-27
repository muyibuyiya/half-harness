const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const vscode = require('vscode');

const DISCOVERY_PATH = path.join(os.homedir(), '.halfharness', 'ide-bridge.json');

function readDiscovery() {
  try {
    if (!fs.existsSync(DISCOVERY_PATH)) return null;
    const data = JSON.parse(fs.readFileSync(DISCOVERY_PATH, 'utf8'));
    if (typeof data.port === 'number' && typeof data.token === 'string') return data;
  } catch {
    // ignore stale or half-written file
  }
  return null;
}

function bridgeRequest(method, route, body) {
  const info = readDiscovery();
  if (!info) return Promise.resolve(null);
  return new Promise((resolve) => {
    const payload = body ? JSON.stringify(body) : null;
    const req = http.request(
      {
        host: '127.0.0.1',
        port: info.port,
        path: route,
        method,
        headers: {
          Authorization: `Bearer ${info.token}`,
          ...(payload
            ? {
                'Content-Type': 'application/json; charset=utf-8',
                'Content-Length': Buffer.byteLength(payload)
              }
            : {})
        },
        timeout: 1800
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          try {
            resolve(JSON.parse(raw));
          } catch {
            resolve(null);
          }
        });
      }
    );
    req.on('error', () => resolve(null));
    req.on('timeout', () => {
      req.destroy();
      resolve(null);
    });
    if (payload) req.write(payload);
    req.end();
  });
}

function collectDiagnostics(uri) {
  const list = uri ? vscode.languages.getDiagnostics(uri) : [];
  return list
    .filter((d) => d.severity === vscode.DiagnosticSeverity.Error || d.severity === vscode.DiagnosticSeverity.Warning)
    .slice(0, 30)
    .map((d) => ({
      file: uri.fsPath,
      line: d.range.start.line + 1,
      severity: d.severity === vscode.DiagnosticSeverity.Error ? 'error' : 'warning',
      message: d.message
    }));
}

function activate(context) {
  const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 90);
  statusBar.command = 'halfHarness.sendSelection';
  statusBar.tooltip = 'Half Harness Companion — Click or press Ctrl+Shift+H to send selection';
  context.subscriptions.push(statusBar);

  let connected = false;
  let syncTimer = null;

  const updateStatusBar = (isOnline) => {
    connected = isOnline;
    statusBar.text = isOnline ? '$(sparkle) Half Harness' : '$(circle-slash) Half Harness';
    statusBar.show();
  };

  const pushContext = async () => {
    const editor = vscode.window.activeTextEditor;
    const workspacePath = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    const activeFile = editor?.document.uri.fsPath;
    const sel = editor?.selection;
    const selectionText = editor && sel && !sel.isEmpty ? editor.document.getText(sel) : '';
    const res = await bridgeRequest('POST', '/context', {
      ideName: vscode.env.appName || 'VS Code',
      workspacePath,
      activeFile,
      line: sel ? sel.start.line + 1 : undefined,
      endLine: sel ? sel.end.line + 1 : undefined,
      selection: selectionText,
      diagnostics: editor ? collectDiagnostics(editor.document.uri) : []
    });
    updateStatusBar(Boolean(res && res.ok));
  };

  const scheduleSync = () => {
    if (syncTimer) clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      void pushContext();
    }, 350);
  };

  const pollTimer = setInterval(async () => {
    const res = await bridgeRequest('GET', '/commands');
    updateStatusBar(Boolean(res && res.ok));
    if (!res || !Array.isArray(res.commands)) return;
    for (const cmd of res.commands) {
      if (cmd.type === 'open_file' && cmd.filePath) {
        try {
          const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(cmd.filePath));
          const editor = await vscode.window.showTextDocument(doc, { preview: false });
          if (typeof cmd.line === 'number' && cmd.line > 0) {
            const pos = new vscode.Position(cmd.line - 1, 0);
            editor.selection = new vscode.Selection(pos, pos);
            editor.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.InCenter);
          }
        } catch {
          // ignore open failure
        }
      } else if (cmd.type === 'open_diff' && cmd.leftPath && cmd.rightPath) {
        await vscode.commands.executeCommand(
          'vscode.diff',
          vscode.Uri.file(cmd.leftPath),
          vscode.Uri.file(cmd.rightPath),
          cmd.title || 'Half Harness Diff'
        );
      }
    }
  }, 1500);

  context.subscriptions.push({ dispose: () => clearInterval(pollTimer) });
  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor(scheduleSync),
    vscode.window.onDidChangeTextEditorSelection(scheduleSync),
    vscode.languages.onDidChangeDiagnostics(scheduleSync)
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('halfHarness.sendSelection', async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) {
        vscode.window.showInformationMessage('Half Harness: 请先打开一个文件。');
        return;
      }
      const file = editor.document.uri.fsPath;
      const sel = editor.selection;
      const startLine = sel.start.line + 1;
      const endLine = sel.end.line + 1;
      const selected = sel.isEmpty ? '' : editor.document.getText(sel);
      const lang = editor.document.languageId || '';
      const header = `[IDE 引用] ${file}:${startLine}${endLine !== startLine ? `-${endLine}` : ''}`;
      const text = selected ? `${header}\n\`\`\`${lang}\n${selected}\n\`\`\`` : header;
      const res = await bridgeRequest('POST', '/send-to-chat', { text, focusWindow: true });
      if (!res || !res.ok) {
        vscode.window.showWarningMessage('未连接到本地 Half Harness，请确认桌面端已启动。');
      } else {
        vscode.window.setStatusBarMessage('已发送选区至 Half Harness', 2500);
      }
    }),
    vscode.commands.registerCommand('halfHarness.sendDiagnostics', async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) return;
      const diags = collectDiagnostics(editor.document.uri);
      if (diags.length === 0) {
        vscode.window.showInformationMessage('Half Harness: 当前文件无报错或警告。');
        return;
      }
      const lines = [
        `[IDE 诊断报错] ${editor.document.uri.fsPath}`,
        ...diags.map((d) => `- L${d.line} [${d.severity}] ${d.message}`)
      ];
      const res = await bridgeRequest('POST', '/send-to-chat', {
        text: lines.join('\n'),
        focusWindow: true
      });
      if (!res || !res.ok) {
        vscode.window.showWarningMessage('未连接到本地 Half Harness，请确认桌面端已启动。');
      } else {
        vscode.window.setStatusBarMessage(`已发送 ${diags.length} 条诊断至 Half Harness`, 2500);
      }
    })
  );

  void pushContext();
  if (!connected) updateStatusBar(false);
}

function deactivate() {}

module.exports = { activate, deactivate };
