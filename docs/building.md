# Cross-Platform Packaging Guide · 跨平台构建与打包指南

Half Harness treats **Windows** as its primary tested platform (with the custom HiDPI WPF installer), provides **Linux (`AppImage` / `.deb`)** builds via `electron-builder`, and offers a **one-click local self-packaging workflow for macOS**.

## Prerequisites · 环境要求

- Node.js **22.12.0+** (Node 24 recommended)
- Git
- Internet access for `npm ci` and the first launch or packaging step. Electron 44 fetches the runtime on first use. To prefetch it, run `node -p "require('electron')"` after `npm ci`.

---

## Windows (Primary)

```powershell
npm.cmd ci
npm.cmd run package:installer
```

Outputs:
- Portable folder: `release/Half-Harness-<version>/Half Harness.exe`
- Single-file HiDPI installer: `release/Half-Harness-<version>-Setup.exe`

---

## Linux (`AppImage` & `.deb`)

On Ubuntu / Debian / Arch / Fedora (x64):

```bash
npm ci
npm run package:linux
```

Outputs under `release/cross-platform/`:
- `Half-Harness-<version>-linux-x86_64.AppImage` (make executable with `chmod +x` and run directly)
- `Half-Harness-<version>-linux-amd64.deb` (install with `sudo apt install ./Half-Harness-<version>-linux-amd64.deb`)

Official CI-built Linux packages and `SHA256SUMS-linux.txt` are also attached to every tag on [GitHub Releases](https://github.com/muyibuyiya/half-harness/releases/latest).

> **Keyring note**: Half Harness uses Electron `safeStorage` (libsecret / KWallet) to encrypt API keys at rest. On minimal Linux desktops without a Secret Service daemon, encryption may be unavailable and keys fall back to local config storage; check **Settings → Security** to verify keyring status.

---

## macOS (One-Click Self-Packaging · Apple Silicon & Intel)

Because official macOS notarized binaries require a paid Apple Developer certificate, macOS users can build a native, architecture-matched bundle locally in ~2 minutes. Locally built bundles carry **no `com.apple.quarantine` flag** and launch immediately without Gatekeeper warnings:

```bash
git clone https://github.com/muyibuyiya/half-harness.git
cd half-harness
npm ci
npm run package:mac
```

Optional flags:
- **Build and install directly to `/Applications`**:
  ```bash
  npm run package:mac -- --install
  ```
- **Skip `.dmg` creation (build `.app` bundle only, faster)**:
  ```bash
  npm run package:mac -- --app-only
  ```

Outputs under `release/cross-platform/`:
- `mac-arm64/Half Harness.app` (or `mac/Half Harness.app` on Intel)
- `Half-Harness-<version>-mac-<arch>.dmg`
