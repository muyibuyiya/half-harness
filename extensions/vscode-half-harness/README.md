# Half Harness Companion (VS Code / Cursor / Windsurf / Antigravity)

Lightweight companion bridge connecting VS Code-family IDEs with the Half Harness desktop workbench.

## Features
- **Send Selection / File to Half Harness (`Ctrl+Shift+H` / `Cmd+Shift+H`)**: Pushes active file path, line range, and selected code straight into Half Harness's chat composer and focuses the window.
- **Send File Diagnostics**: Sends TypeScript/ESLint/compiler errors & warnings from the active file to Half Harness.
- **Live Context Sync**: Streams active file, selection, and diagnostics to Half Harness over a loopback-only authenticated bridge (`~/.halfharness/ide-bridge.json`).
- **Open File / Diff from Half Harness**: Allows Half Harness to jump directly to files, line numbers, and native Diff views inside your connected IDE.

## Install / Package
```bash
cd extensions/vscode-half-harness
npx @vscode/vsce package
code --install-extension half-harness-companion-1.3.0.vsix
```
