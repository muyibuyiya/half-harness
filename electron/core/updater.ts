import crypto from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, unlinkSync } from 'node:fs';
import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import type { UpdateCheckResult, UpdateProgressEvent } from './types';

export const GITHUB_RELEASE_API =
  'https://api.github.com/repos/muyibuyiya/half-harness/releases/latest';

/**
 * Compare two SemVer strings (e.g. "1.1.0" vs "v1.0.0" or "1.1.0-rc.1").
 * Returns > 0 if a > b, < 0 if a < b, 0 if equal.
 */
export function compareSemver(a: string, b: string): number {
  const norm = (v: string) => {
    const clean = v.trim().replace(/^v/i, '');
    const [core, pre] = clean.split('-', 2);
    const nums = core.split('.').map((n) => parseInt(n, 10) || 0);
    while (nums.length < 3) nums.push(0);
    return { nums, pre: pre ?? '' };
  };
  const pa = norm(a);
  const pb = norm(b);
  for (let i = 0; i < 3; i++) {
    if (pa.nums[i] !== pb.nums[i]) return pa.nums[i] - pb.nums[i];
  }
  if (pa.pre === pb.pre) return 0;
  if (!pa.pre && pb.pre) return 1; // release > prerelease
  if (pa.pre && !pb.pre) return -1;
  return pa.pre.localeCompare(pb.pre);
}

/**
 * Extract a 64-character hex SHA-256 checksum from GitHub release notes when published.
 */
export function extractSha256FromNotes(notes?: string): string | undefined {
  if (!notes) return undefined;
  const labeled = /sha-?256[^a-f0-9]{0,24}([a-f0-9]{64})/i.exec(notes);
  if (labeled) return labeled[1].toLowerCase();
  const bare = /\b([a-f0-9]{64})\b/i.exec(notes);
  return bare ? bare[1].toLowerCase() : undefined;
}

interface GitHubReleaseAsset {
  name: string;
  size: number;
  browser_download_url: string;
}

interface GitHubReleaseResponse {
  tag_name?: string;
  name?: string;
  body?: string;
  published_at?: string;
  html_url?: string;
  assets?: GitHubReleaseAsset[];
}

export class AppUpdater {
  private downloadAbort: AbortController | null = null;

  constructor(
    private currentVersion: string,
    private onProgress: (ev: UpdateProgressEvent) => void
  ) {}

  async checkForUpdates(): Promise<UpdateCheckResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 14_000);
    try {
      const res = await fetch(GITHUB_RELEASE_API, {
        signal: controller.signal,
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': `Half-Harness/${this.currentVersion}`
        }
      });
      if (!res.ok) {
        return {
          status: 'error',
          currentVersion: this.currentVersion,
          error: `检查更新失败 (HTTP ${res.status})`
        };
      }
      const data = (await res.json()) as GitHubReleaseResponse;
      const latestRaw = (data.tag_name || data.name || '').trim().replace(/^v/i, '');
      if (!latestRaw) {
        return {
          status: 'error',
          currentVersion: this.currentVersion,
          error: '未能解析远端版本号'
        };
      }

      const setupAsset = (data.assets ?? []).find(
        (a) => /setup\.exe$/i.test(a.name) && a.browser_download_url
      );
      const isNewer = compareSemver(latestRaw, this.currentVersion) > 0;

      return {
        status: isNewer ? 'available' : 'up-to-date',
        currentVersion: this.currentVersion,
        latestVersion: latestRaw,
        releaseNotes: data.body || '',
        publishedAt: data.published_at,
        releaseUrl: data.html_url || 'https://github.com/muyibuyiya/half-harness/releases/latest',
        downloadUrl: setupAsset?.browser_download_url,
        assetName: setupAsset?.name,
        assetSize: setupAsset?.size,
        expectedSha256: extractSha256FromNotes(data.body)
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        status: 'error',
        currentVersion: this.currentVersion,
        error: msg.includes('abort') ? '连接 GitHub Releases 超时，请检查网络或代理设置' : msg
      };
    } finally {
      clearTimeout(timer);
    }
  }

  cancelDownload(): void {
    this.downloadAbort?.abort();
    this.downloadAbort = null;
  }

  async downloadUpdate(opts: {
    downloadUrl: string;
    assetName: string;
    expectedSha256?: string;
  }): Promise<{ ok: boolean; filePath?: string; sha256?: string; error?: string }> {
    if (!/^https:\/\/(github\.com|objects\.githubusercontent\.com|release-assets\.githubusercontent\.com)\//i.test(opts.downloadUrl)) {
      return { ok: false, error: '安全拦截：仅允许从官方 GitHub Releases 域名下载安装包' };
    }

    this.cancelDownload();
    const controller = new AbortController();
    this.downloadAbort = controller;

    const safeName = path.basename(opts.assetName).replace(/[^A-Za-z0-9._-]/g, '_');
    const dir = path.join(os.tmpdir(), 'HalfHarnessUpdates');
    mkdirSync(dir, { recursive: true });
    const targetFile = path.join(dir, safeName);

    try {
      const res = await fetch(opts.downloadUrl, {
        signal: controller.signal,
        redirect: 'follow',
        headers: {
          'User-Agent': `Half-Harness/${this.currentVersion}`
        }
      });
      if (!res.ok || !res.body) {
        const error = `下载安装包失败 (HTTP ${res.status})`;
        this.onProgress({ stage: 'error', downloadedBytes: 0, totalBytes: 0, percent: 0, error });
        return { ok: false, error };
      }

      const totalBytes = Number(res.headers.get('content-length') || '0') || 0;
      const hash = crypto.createHash('sha256');
      const writer = createWriteStream(targetFile);
      const reader = res.body.getReader();

      let downloadedBytes = 0;
      const startedAt = Date.now();
      let lastEmitAt = 0;

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!value) continue;
          hash.update(value);
          await new Promise<void>((resolve, reject) => {
            if (!writer.write(value)) {
              writer.once('drain', resolve);
              writer.once('error', reject);
            } else {
              resolve();
            }
          });
          downloadedBytes += value.byteLength;
          const now = Date.now();
          if (now - lastEmitAt >= 180) {
            lastEmitAt = now;
            const elapsedSec = Math.max(0.1, (now - startedAt) / 1000);
            const percent =
              totalBytes > 0 ? Math.min(99, Math.round((downloadedBytes / totalBytes) * 100)) : 0;
            this.onProgress({
              stage: 'downloading',
              downloadedBytes,
              totalBytes,
              percent,
              speedBytesPerSec: Math.round(downloadedBytes / elapsedSec)
            });
          }
        }
        await new Promise<void>((resolve, reject) => {
          writer.on('finish', resolve);
          writer.on('error', reject);
          writer.end();
        });
      } catch (streamErr) {
        writer.destroy();
        try {
          if (existsSync(targetFile)) unlinkSync(targetFile);
        } catch {
          // ignore cleanup
        }
        throw streamErr;
      }

      this.onProgress({
        stage: 'verifying',
        downloadedBytes,
        totalBytes: totalBytes || downloadedBytes,
        percent: 99
      });

      const actualSha256 = hash.digest('hex').toLowerCase();
      if (opts.expectedSha256 && actualSha256 !== opts.expectedSha256.toLowerCase()) {
        try {
          if (existsSync(targetFile)) unlinkSync(targetFile);
        } catch {
          // ignore
        }
        const error = `SHA-256 校验不匹配，已删除损坏文件（预期 ${opts.expectedSha256.slice(0, 12)}…，实际 ${actualSha256.slice(0, 12)}…）`;
        this.onProgress({ stage: 'error', downloadedBytes, totalBytes, percent: 0, error });
        return { ok: false, error };
      }

      this.onProgress({
        stage: 'ready',
        downloadedBytes,
        totalBytes: totalBytes || downloadedBytes,
        percent: 100,
        filePath: targetFile,
        sha256: actualSha256
      });
      return { ok: true, filePath: targetFile, sha256: actualSha256 };
    } catch (err) {
      if (controller.signal.aborted) {
        this.onProgress({ stage: 'canceled', downloadedBytes: 0, totalBytes: 0, percent: 0 });
        return { ok: false, error: '已取消下载' };
      }
      const error = err instanceof Error ? err.message : String(err);
      this.onProgress({ stage: 'error', downloadedBytes: 0, totalBytes: 0, percent: 0, error });
      return { ok: false, error };
    } finally {
      if (this.downloadAbort === controller) this.downloadAbort = null;
    }
  }

  /**
   * Launches the downloaded Per-Monitor DPI v2 WPF installer in `--update` silent-replace mode
   * and returns whether the app should quit immediately so files can be overwritten cleanly.
   */
  launchInstallerForUpdate(opts: {
    installerPath: string;
    isPackaged: boolean;
    execPath: string;
  }): { ok: boolean; mode?: 'updater' | 'dev_reveal'; message?: string; error?: string } {
    if (!opts.installerPath || !existsSync(opts.installerPath)) {
      return { ok: false, error: '找不到已下载的安装包文件，请重新下载' };
    }

    if (!opts.isPackaged) {
      return {
        ok: true,
        mode: 'dev_reveal',
        message: '当前处于开发模式，已为你定位下载好的安装包，可手动双击测试更新。'
      };
    }

    const installDir = path.dirname(opts.execPath);
    const cleanEnv = { ...process.env };
    delete cleanEnv.ELECTRON_RUN_AS_NODE;

    const child = spawn(
      opts.installerPath,
      ['--update', installDir, '--wait-pid', String(process.pid)],
      {
        detached: true,
        stdio: 'ignore',
        env: cleanEnv
      }
    );
    child.unref();

    return {
      ok: true,
      mode: 'updater',
      message: '正在退出并自动应用新版本更新…'
    };
  }
}
