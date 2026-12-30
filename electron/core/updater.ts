import crypto from 'node:crypto';
import { chmodSync, createReadStream, createWriteStream, existsSync, mkdirSync, renameSync, statSync, unlinkSync } from 'node:fs';
import { open as openFile } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { extractAssetSha256, selectReleaseAsset } from './platform';
import type { UpdateCheckResult, UpdateProgressEvent } from './types';

const CONCURRENT_DOWNLOAD_THREADS = 8;
const MIN_PARALLEL_BYTES = 1 * 1024 * 1024; // 1 MiB threshold for multi-thread Range download
const MAX_CHUNK_RETRIES = 2;

/**
 * Uses Electron's Chromium `net.fetch` when running inside Electron main process so that
 * OS system proxy (HTTP/SOCKS5/PAC) and HTTP/2 are automatically honored.
 * Falls back transparently to global `fetch` in Node.js / Vitest environments.
 */
function updaterFetch(input: string, init?: RequestInit): Promise<Response> {
  if (process.versions?.electron) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const electronMod = require('electron') as {
        app?: { isReady?: () => boolean };
        net?: { fetch?: (url: string, init?: RequestInit) => Promise<Response> };
      };
      if (electronMod?.app?.isReady?.() && typeof electronMod?.net?.fetch === 'function') {
        return electronMod.net.fetch(input, init);
      }
    } catch {
      // Fall back to global fetch outside Electron runtime
    }
  }
  return fetch(input, init);
}

function parseContentRangeTotal(header: string | null): number {
  if (!header) return 0;
  const match = /bytes\s+\d+-\d+\/(\d+)/i.exec(header);
  if (!match) return 0;
  const total = Number(match[1]);
  return Number.isSafeInteger(total) && total > 0 ? total : 0;
}

function computeFileSha256(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const rs = createReadStream(filePath);
    rs.on('data', (chunk) => hash.update(chunk));
    rs.on('error', reject);
    rs.on('end', () => resolve(hash.digest('hex').toLowerCase()));
  });
}

export const GITHUB_RELEASE_API =
  'https://api.github.com/repos/muyibuyiya/half-harness/releases/latest';

export const FALLBACK_RELEASE_API = 'https://halfharness.cn/api/latest';
export const FALLBACK_BETA_RELEASE_API = 'https://halfharness.cn/api/beta';
export const R2_MIRROR_ORIGIN = 'https://dl.halfharness.cn';

const ALLOWED_DOWNLOAD_URL_RE =
  /^https:\/\/(github\.com|objects\.githubusercontent\.com|release-assets\.githubusercontent\.com|dl\.halfharness\.cn)\//i;

const GITHUB_ASSET_RE =
  /^https:\/\/github\.com\/muyibuyiya\/half-harness\/releases\/download\/([^/]+)\/([^/?#]+)$/i;

export function resolveR2MirrorUrl(downloadUrl: string): string | null {
  const m = GITHUB_ASSET_RE.exec(downloadUrl);
  if (!m) return null;
  return `${R2_MIRROR_ORIGIN}/releases/${m[1]}/${m[2]}`;
}

/**
 * Compare two SemVer strings (e.g. "1.1.0" vs "v1.0.0" or "1.1.0-rc.1").
 * Returns > 0 if a > b, < 0 if a < b, 0 if equal.
 */
export function compareSemver(a: string, b: string): number {
  const norm = (v: string) => {
    const clean = v.trim().replace(/^v/i, '');
    const [core, ...suffix] = clean.split('+')[0].split('-');
    const pre = suffix.join('-');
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
  const left = pa.pre.split('.');
  const right = pb.pre.split('.');
  for (let i = 0; i < Math.min(left.length, right.length); i++) {
    const x = left[i], y = right[i];
    if (x === y) continue;
    const nx = /^\d+$/.test(x), ny = /^\d+$/.test(y);
    if (nx !== ny) return nx ? -1 : 1;
    // Valid numeric identifiers have no leading zeros. Avoid rounding large IDs.
    if (nx && x.length !== y.length) return x.length - y.length;
    return x < y ? -1 : 1;
  }
  return left.length - right.length;
}

/**
 * Extract a 64-character hex SHA-256 checksum from GitHub release notes when published.
 */
export function extractSha256FromNotes(notes?: string, assetName?: string): string | undefined {
  return extractAssetSha256(notes, assetName);
}

interface GitHubReleaseAsset {
  name: string;
  size: number;
  browser_download_url: string;
  digest?: string;
}

interface GitHubReleaseResponse {
  draft?: boolean;
  prerelease?: boolean;
  tag_name?: string;
  name?: string;
  body?: string;
  published_at?: string;
  html_url?: string;
  assets?: GitHubReleaseAsset[];
}

const betaAsset = /(?:-beta\.(?:0|[1-9]\d*)|-(?:unified|remote)-beta)-Setup\.exe$/i;

function betaInstaller(release: GitHubReleaseResponse) {
  const tag = release?.tag_name;
  if (!release?.prerelease || release.draft || !tag ||
      !/^v?\d+\.\d+\.\d+-beta\.(0|[1-9]\d*)$/.test(tag) || !Array.isArray(release.assets))
    return;
  const ver = tag.replace(/^v/, '');
  // Prefer standard Half-Harness-<ver>-Setup.exe, then fall back to legacy unified/remote-beta filenames.
  for (const suffix of ['', '-unified-beta', '-remote-beta']) {
    const name = 'Half-Harness-' + ver + suffix + '-Setup.exe';
    const url = 'https://github.com/muyibuyiya/half-harness/releases/download/' + tag + '/' + name;
    const asset = release.assets.find(a => a?.name === name && a.browser_download_url === url);
    if (asset) return asset;
  }
}

function betaRelease(rows: GitHubReleaseResponse[]) {
  if (!Array.isArray(rows)) return null;
  return rows.filter(r => r?.prerelease === true && betaInstaller(r))
    .sort((a,b) => compareSemver(b.tag_name!,a.tag_name!))[0] ?? null;
}

function releaseKey(r: UpdateCheckResult | null): string {
  return JSON.stringify([r?.status, r?.latestVersion, r?.assetName, r?.assetSize, r?.downloadUrl, r?.expectedSha256]);
}

export class AppUpdater {
  private channel: 'stable' | 'beta' = 'stable';
  private generation = 0;
  private installedBeta = false;

  setChannel(next: 'stable' | 'beta', installedBeta = this.installedBeta) {
    this.installedBeta = installedBeta;
    const channel = this.platform === 'win32' && this.arch === 'x64' && next === 'beta' ? 'beta' : 'stable';
    if (channel === this.channel) return;
    this.generation++;
    this.channel = channel;
    this.cancelDownload();
    this.lastEtag = this.lastRawRelease = this.lastCheckResult = this.checking = null;
    this.resetProgress();
  }

  private checking: Promise<UpdateCheckResult> | null = null;
  private downloadAbort: AbortController | null = null;
  private lastCheckResult: UpdateCheckResult | null = null;
  private lastProgress: UpdateProgressEvent | null = null;
  private activeDownloadAsset: string | null = null;
  private lastEtag: string | null = null;
  private lastRawRelease: GitHubReleaseResponse | null = null;

  constructor(
    private currentVersion: string,
    private onProgress: (ev: UpdateProgressEvent) => void,
    private platform: NodeJS.Platform = process.platform,
    private arch: string = process.arch
  ) {}

  private emitProgress(ev: UpdateProgressEvent): void {
    this.lastProgress = ev.stage === 'idle' ? null : ev;
    this.onProgress(ev);
  }

  private getTargetFilePath(assetName: string): string {
    const safeName = path.basename(assetName).replace(/[^A-Za-z0-9._-]/g, '_');
    const dir = path.join(os.tmpdir(), 'HalfHarnessUpdates');
    mkdirSync(dir, { recursive: true });
    return path.join(dir, safeName);
  }

  /**
   * Check whether a previously downloaded installer for this asset is already valid on disk.
   */
  private async verifyCachedInstaller(opts: {
    assetName?: string;
    expectedSha256?: string;
    expectedSize?: number;
  }): Promise<{ filePath: string; size: number; sha256?: string } | null> {
    if (!opts.assetName || !opts.expectedSha256) return null;
    const targetFile = this.getTargetFilePath(opts.assetName);
    if (!existsSync(targetFile)) return null;
    try {
      const st = statSync(targetFile);
      if (!st.isFile() || st.size <= 0) return null;
      if (opts.expectedSize && opts.expectedSize > 0 && st.size !== opts.expectedSize) {
        return null;
      }
      const actual = await computeFileSha256(targetFile);
      if (actual !== opts.expectedSha256.toLowerCase()) return null;
      return { filePath: targetFile, size: st.size, sha256: actual };
    } catch {
      return null;
    }
  }

  getState(): { result: UpdateCheckResult | null; progress: UpdateProgressEvent | null } {
    // If we previously reported ready, ensure the file still exists AND still matches the latest checked release
    if (this.lastProgress?.stage === 'ready') {
      const missingOnDisk = Boolean(
        this.lastProgress.filePath && !existsSync(this.lastProgress.filePath)
      );
      const release = this.lastCheckResult;
      const stale = release && (release.status !== 'available' ||
        !release.expectedSha256 || release.expectedSha256 !== this.lastProgress.sha256 ||
        release.latestVersion !== this.lastProgress.version || release.assetName !== this.lastProgress.assetName ||
        (release.assetSize && release.assetSize !== this.lastProgress.downloadedBytes));
      if (missingOnDisk || stale) {
        this.lastProgress = null;
      }
    }
    return {
      result: this.lastCheckResult,
      progress: this.lastProgress
    };
  }

  checkForUpdates(): Promise<UpdateCheckResult> {
    const generation = this.generation;
    this.checking ??= this.fetchRelease().finally(() => {
      if (generation === this.generation) this.checking = null;
    });
    return this.checking;
  }

  private resetProgress(): void {
    this.emitProgress({ stage: 'idle', downloadedBytes: 0, totalBytes: 0, percent: 0 });
  }

  private async fetchFallbackRelease(beta = false): Promise<GitHubReleaseResponse | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const res = await updaterFetch(beta ? FALLBACK_BETA_RELEASE_API : FALLBACK_RELEASE_API, {
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          'User-Agent': `Half-Harness/${this.currentVersion}`
        }
      });
      if (!res?.ok) return null;
      const raw = (await res.json()) as GitHubReleaseResponse & {
        ok?: boolean;
        available?: boolean;
        tag?: string;
        releaseUrl?: string;
        publishedAt?: string;
        assetName?: string;
        assetSize?: number;
        downloadUrl?: string;
      };
      const tagName = raw?.tag_name || (beta ? raw?.tag : undefined);
      if (!raw || raw.ok === false || (beta && raw.available === false) || !tagName) return null;
      const rawAssets = Array.isArray(raw.assets)
        ? raw.assets
        : raw.assetName && raw.downloadUrl
          ? [{ name: raw.assetName, size: raw.assetSize ?? 0, browser_download_url: raw.downloadUrl }]
          : [];
      const safeAssets = rawAssets.filter(
        (a) => a && typeof a.name === 'string' && typeof a.browser_download_url === 'string' && ALLOWED_DOWNLOAD_URL_RE.test(a.browser_download_url)
      );
      return {
        tag_name: tagName,
        name: raw.name || tagName,
        prerelease: beta ? raw.prerelease !== false : Boolean(raw.prerelease),
        draft: Boolean(raw.draft),
        body: typeof raw.body === 'string' ? raw.body : '',
        published_at: raw.published_at || raw.publishedAt,
        html_url: raw.html_url || raw.releaseUrl,
        assets: safeAssets
      };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  private async fetchRelease(): Promise<UpdateCheckResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    const beta = this.channel === 'beta';
    const generation = this.generation;
    const stale = {status:'error' as const,currentVersion:this.currentVersion,error:'更新通道已切换，请重新检查'};
    let data: GitHubReleaseResponse | null = null;
    let primaryError: string | null = null;
    let primaryRateLimited = false;
    let primaryFailed = false;

    try {
      const headers: Record<string, string> = {
        Accept: 'application/vnd.github+json',
        'User-Agent': `Half-Harness/${this.currentVersion}`
      };
      if (this.lastEtag && this.lastRawRelease) {
        headers['If-None-Match'] = this.lastEtag;
      }
      const res = await updaterFetch(beta ? GITHUB_RELEASE_API.replace('/latest', '?per_page=50') : GITHUB_RELEASE_API, {
        signal: controller.signal,
        headers
      });
      if (generation !== this.generation) return stale;
      if (res.status === 304 && this.lastRawRelease) {
        data = this.lastRawRelease;
      } else if (res.ok) {
        const raw = await res.json();
        if (generation !== this.generation) return stale;
        data = beta ? betaRelease(raw as GitHubReleaseResponse[]) : raw as GitHubReleaseResponse;
        if (beta && !data) primaryError = '尚无可用的 Windows Beta 安装包';
        const etag = res.headers?.get?.('etag');
        if (etag) {
          this.lastEtag = etag;
          this.lastRawRelease = data;
        } else {
          this.lastEtag = null;
          this.lastRawRelease = null;
        }
      } else {
        primaryFailed = true;
        const remaining = res.headers?.get?.('x-ratelimit-remaining');
        primaryRateLimited =
          res.status === 429 ||
          (res.status === 403 && (remaining === '0' || /rate\s*limit/i.test(res.statusText || '')));
        primaryError = `检查更新失败 (HTTP ${res.status})`;
      }
    } catch (err) {
      primaryFailed = true;
      const msg = err instanceof Error ? err.message : String(err);
      primaryError = msg.includes('abort') ? '连接 GitHub Releases 超时，请检查网络或代理设置' : msg;
    } finally {
      clearTimeout(timer);
    }

    if (generation !== this.generation) return stale;
    if (!data && (!beta || primaryFailed)) data = await this.fetchFallbackRelease(beta);
    if (generation !== this.generation) return stale;

    if (!data) {
      return {
        status: 'error',
        currentVersion: this.currentVersion,
        error: primaryRateLimited
          ? 'GitHub API 当前出口 IP 已达匿名限流上限 (HTTP 403)，且备用镜像暂不可达，请稍后重试或切换代理节点'
          : (primaryError ?? '检查更新失败')
      };
    }

    try {
      const latestRaw = (data.tag_name || data.name || '').trim().replace(/^v/i, '');
      if (!latestRaw) {
        return {
          status: 'error',
          currentVersion: this.currentVersion,
          error: '未能解析远端版本号'
        };
      }

      if (!beta && (data.prerelease || data.draft || latestRaw.includes('-')))
        throw Error('正式通道不接受预发布版本');
      const setupAsset = beta ? betaInstaller(data) : selectReleaseAsset(
        (data.assets ?? []).filter(a => !betaAsset.test(a.name)), this.platform, this.arch
      );
      const cmp = compareSemver(latestRaw, this.currentVersion);
      const isNewer = cmp > 0 || (cmp === 0 && beta !== this.installedBeta && !!setupAsset);
      const notesHash = extractSha256FromNotes(data.body, setupAsset?.name);
      const assetHash = /^sha256:([0-9a-f]{64})$/i.exec(setupAsset?.digest ?? '')?.[1].toLowerCase();
      const expectedSha256 = assetHash && notesHash && assetHash !== notesHash
        ? undefined : assetHash ?? notesHash;

      const result: UpdateCheckResult = {
        channel: this.channel,
        status: isNewer ? 'available' : 'up-to-date',
        currentVersion: this.currentVersion,
        latestVersion: latestRaw,
        releaseNotes: data.body || '',
        publishedAt: data.published_at,
        releaseUrl: data.html_url || (beta
          ? 'https://github.com/muyibuyiya/half-harness/releases/tag/' + data.tag_name
          : 'https://github.com/muyibuyiya/half-harness/releases/latest'),
        downloadUrl: setupAsset?.browser_download_url,
        assetName: setupAsset?.name,
        assetSize: setupAsset?.size,
        expectedSha256
      };
      const changed = releaseKey(result) !== releaseKey(this.lastCheckResult);
      this.lastCheckResult = result;
      if (changed) {
        this.cancelDownload();
        if (this.lastProgress) this.resetProgress();
      }

      if (!this.downloadAbort && isNewer && setupAsset && expectedSha256) {
        const cached = await this.verifyCachedInstaller({
          assetName: setupAsset.name, expectedSha256, expectedSize: setupAsset.size
        });
        if (generation !== this.generation) return stale;
        if (!this.downloadAbort) {
          if (cached) {
            this.emitProgress({
              stage: 'ready', downloadedBytes: cached.size, totalBytes: cached.size, percent: 100,
              version: latestRaw, assetName: setupAsset.name, filePath: cached.filePath, sha256: cached.sha256
            });
          } else if (this.lastProgress?.stage === 'ready') {
            this.resetProgress();
          }
        }
      }

      return result;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        status: 'error',
        currentVersion: this.currentVersion,
        error: msg
      };
    }
  }

  cancelDownload(): void {
    if (!this.downloadAbort) return;
    this.downloadAbort.abort();
    this.downloadAbort = null;
    this.activeDownloadAsset = null;
    this.emitProgress({ stage: 'canceled', downloadedBytes: 0, totalBytes: 0, percent: 0 });
  }

  async downloadUpdate(opts: {
    downloadUrl: string;
    assetName: string;
    expectedSha256?: string;
  }): Promise<{ ok: boolean; filePath?: string; sha256?: string; error?: string }> {
    if ((this.generation > 0 && !this.lastCheckResult) ||
        (this.platform === 'win32' && betaAsset.test(opts.assetName) !== (this.channel === 'beta')))
      return {ok:false, error:'更新通道已变化，请重新检查。'};
    if (!ALLOWED_DOWNLOAD_URL_RE.test(opts.downloadUrl)) {
      return { ok: false, error: '安全拦截：仅允许从官方 GitHub Releases 域名下载安装包' };
    }

    const release = this.lastCheckResult;
    if (!opts.expectedSha256 || !/^[a-f0-9]{64}$/i.test(opts.expectedSha256) ||
        (release && (release.status !== 'available' || release.assetName !== opts.assetName ||
        release.downloadUrl !== opts.downloadUrl || release.expectedSha256 !== opts.expectedSha256.toLowerCase()))) {
      return { ok: false, error: '发布信息已变化或缺少校验值，请重新检查更新。' };
    }
    if (this.downloadAbort && this.activeDownloadAsset === opts.assetName) return { ok: true };
    const resolvedVersion = release?.latestVersion;
    this.cancelDownload();
    const controller = new AbortController();
    this.downloadAbort = controller;
    this.activeDownloadAsset = opts.assetName;
    let partial: string | undefined;
    try {
      const cached = await this.verifyCachedInstaller({
        assetName: opts.assetName, expectedSha256: opts.expectedSha256, expectedSize: release?.assetSize
      });
      controller.signal.throwIfAborted();
      if (cached) {
        this.emitProgress({
          stage: 'ready', downloadedBytes: cached.size, totalBytes: cached.size, percent: 100,
          version: resolvedVersion, assetName: opts.assetName, filePath: cached.filePath, sha256: cached.sha256
        });
        return { ok: true, filePath: cached.filePath, sha256: cached.sha256 };
      }
      const targetFile = this.getTargetFilePath(opts.assetName);
      partial = targetFile + '.' + crypto.randomUUID() + '.part';
      const expectedTotal =
        this.lastCheckResult?.assetName === opts.assetName
          ? (this.lastCheckResult.assetSize ?? 0)
          : 0;
      this.emitProgress({
        stage: 'downloading',
        downloadedBytes: 0,
        totalBytes: expectedTotal,
        percent: 0,
        version: resolvedVersion,
        assetName: opts.assetName
      });

      const uaHeaders = {
        'User-Agent': `Half-Harness/${this.currentVersion}`
      };

      const startedAt = Date.now();
      let lastEmitAt = 0;
      const speedSamples: Array<{ t: number; b: number }> = [{ t: startedAt, b: 0 }];
      const emitDownloadTick = (downloadedBytes: number, totalBytes: number) => {
        const now = Date.now();
        if (now - lastEmitAt < 180) return;
        lastEmitAt = now;
        speedSamples.push({ t: now, b: downloadedBytes });
        while (speedSamples.length > 2 && now - speedSamples[0].t > 2000) {
          speedSamples.shift();
        }
        const oldest = speedSamples[0];
        const elapsedSec = Math.max(0.15, (now - oldest.t) / 1000);
        const speedBytesPerSec = Math.round(Math.max(0, downloadedBytes - oldest.b) / elapsedSec);
        this.emitProgress({
          stage: 'downloading',
          downloadedBytes,
          totalBytes,
          percent: totalBytes ? Math.min(99, Math.round((downloadedBytes * 100) / totalBytes)) : 0,
          speedBytesPerSec,
          version: resolvedVersion,
          assetName: opts.assetName
        });
      };

      let downloadedBytes = 0;
      let totalBytes = expectedTotal;
      let actualSha256: string | null = null;
      let singleStreamResponse: Response | null = null;

      // Prefer Cloudflare R2 mirror (dl.halfharness.cn) for fast downloads with automatic
      // fallback to GitHub Releases; SHA-256 is always verified against the GitHub Release digest.
      const mirrorUrl = resolveR2MirrorUrl(opts.downloadUrl);
      const candidateUrls = mirrorUrl ? [mirrorUrl, opts.downloadUrl] : [opts.downloadUrl];
      let activeDownloadUrl = opts.downloadUrl;

      // Try 8-thread concurrent Range download for payloads >= 1 MiB
      const shouldTryParallel = expectedTotal === 0 || expectedTotal >= MIN_PARALLEL_BYTES;
      let parallelUsed = false;

      if (shouldTryParallel) {
        for (let ci = 0; ci < candidateUrls.length; ci++) {
          const candidate = candidateUrls[ci];
          const hasFallback = ci < candidateUrls.length - 1;
          try {
            const probeRes = await updaterFetch(candidate, {
              signal: controller.signal,
              redirect: 'follow',
              headers: { ...uaHeaders, Range: 'bytes=0-0' }
            });
            controller.signal.throwIfAborted();

            if (probeRes.status === 206) {
              const rangeTotal = parseContentRangeTotal(
                probeRes.headers?.get?.('content-range') ?? null
              );
              try {
                await probeRes.body?.cancel();
              } catch {
                // ignore cancel error on 1-byte probe
              }
              if (hasFallback && expectedTotal > 0 && rangeTotal > 0 && rangeTotal !== expectedTotal) {
                // Mirror edge cache is serving a stale payload with a different byte size -> skip immediately!
                continue;
              }
              if (rangeTotal >= MIN_PARALLEL_BYTES) {
                totalBytes = rangeTotal;
                const resolvedUrl =
                  probeRes.url && /^https:\/\//i.test(probeRes.url) ? probeRes.url : candidate;
                downloadedBytes = 0;
                speedSamples.length = 0;
                speedSamples.push({ t: Date.now(), b: 0 });
                downloadedBytes = await this.downloadConcurrentRanges({
                  url: resolvedUrl,
                  totalBytes,
                  partialPath: partial,
                  headers: uaHeaders,
                  signal: controller.signal,
                  onBytes: (delta) => {
                    downloadedBytes += delta;
                    emitDownloadTick(downloadedBytes, totalBytes);
                  }
                });
                if (hasFallback && opts.expectedSha256) {
                  const candidateHash = await computeFileSha256(partial);
                  if (candidateHash !== opts.expectedSha256.toLowerCase()) {
                    // Mirror SHA-256 mismatch (e.g. same-size stale cache) -> discard and fall back to GitHub
                    try { unlinkSync(partial); } catch { /* ignore */ }
                    downloadedBytes = 0;
                    continue;
                  }
                  actualSha256 = candidateHash;
                }
                parallelUsed = true;
                activeDownloadUrl = candidate;
                break;
              }
            } else if (probeRes.ok && probeRes.body) {
              // Server ignored Range and returned 200 OK with full body: reuse stream directly!
              singleStreamResponse = probeRes;
              activeDownloadUrl = candidate;
              break;
            } else if (!hasFallback) {
              const error = `下载安装包失败 (HTTP ${probeRes.status})`;
              this.emitProgress({
                stage: 'error',
                downloadedBytes: 0,
                totalBytes: 0,
                percent: 0,
                version: resolvedVersion,
                assetName: opts.assetName,
                error
              });
              return { ok: false, error };
            }
          } catch (err) {
            if (controller.signal.aborted || !hasFallback) throw err;
            // Mirror unavailable or transient failure -> transparently fall back to GitHub
            downloadedBytes = 0;
          }
        }
      }

      if (!parallelUsed) {
        const res =
          singleStreamResponse ??
          (await updaterFetch(activeDownloadUrl, {
            signal: controller.signal,
            redirect: 'follow',
            headers: uaHeaders
          }));
        controller.signal.throwIfAborted();
        if (!res.ok || !res.body) {
          const error = `下载安装包失败 (HTTP ${res.status})`;
          this.emitProgress({
            stage: 'error',
            downloadedBytes: 0,
            totalBytes: 0,
            percent: 0,
            version: resolvedVersion,
            assetName: opts.assetName,
            error
          });
          return { ok: false, error };
        }

        totalBytes = Number(res.headers.get('content-length') || '0') || expectedTotal;
        const hash = crypto.createHash('sha256');
        const reader = res.body.getReader();
        async function* chunks() {
          try {
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              controller.signal.throwIfAborted();
              hash.update(value);
              downloadedBytes += value.byteLength;
              emitDownloadTick(downloadedBytes, totalBytes);
              yield value;
            }
          } finally {
            reader.releaseLock();
          }
        }
        await pipeline(chunks(), createWriteStream(partial), { signal: controller.signal });
        controller.signal.throwIfAborted();
        actualSha256 = hash.digest('hex').toLowerCase();
      }

      this.emitProgress({
        stage: 'verifying',
        downloadedBytes,
        totalBytes: totalBytes || downloadedBytes,
        percent: 99,
        version: resolvedVersion,
        assetName: opts.assetName
      });

      if (!actualSha256) {
        actualSha256 = await computeFileSha256(partial);
      }
      if (actualSha256 !== opts.expectedSha256.toLowerCase() ||
          !downloadedBytes || (release?.assetSize && downloadedBytes !== release.assetSize)) {
        throw new Error('安装包大小或 SHA-256 校验不匹配，请重新检查更新。');
      }
      renameSync(partial, targetFile);
      partial = undefined;
      this.emitProgress({
        stage: 'ready',
        downloadedBytes,
        totalBytes: totalBytes || downloadedBytes,
        percent: 100,
        version: resolvedVersion,
        assetName: opts.assetName,
        filePath: targetFile,
        sha256: actualSha256
      });
      return { ok: true, filePath: targetFile, sha256: actualSha256 };
    } catch (err) {
      if (controller.signal.aborted) return { ok: false, error: '已取消下载' };
      const error = err instanceof Error ? err.message : String(err);
      this.emitProgress({
        stage: 'error',
        downloadedBytes: 0,
        totalBytes: 0,
        percent: 0,
        version: resolvedVersion,
        assetName: opts.assetName,
        error
      });
      return { ok: false, error };
    } finally {
      if (partial) {
        try { unlinkSync(partial); } catch { /* absent or locked */ }
      }
      if (this.downloadAbort === controller) {
        this.downloadAbort = null;
        this.activeDownloadAsset = null;
      }
    }
  }

  /**
   * Downloads a large installer payload using 4 concurrent HTTP Range workers writing
   * directly to their exact byte offsets in a single temporary `.part` file.
   * Each worker automatically resumes its remaining sub-range on transient errors.
   */
  private async downloadConcurrentRanges(opts: {
    url: string;
    totalBytes: number;
    partialPath: string;
    headers: Record<string, string>;
    signal: AbortSignal;
    onBytes: (delta: number) => void;
  }): Promise<number> {
    const threads = Math.min(
      CONCURRENT_DOWNLOAD_THREADS,
      Math.max(1, Math.floor(opts.totalBytes / (256 * 1024)))
    );
    const chunkSize = Math.ceil(opts.totalBytes / threads);
    const ranges: Array<{ start: number; end: number }> = [];
    for (let i = 0; i < threads; i++) {
      const start = i * chunkSize;
      if (start >= opts.totalBytes) break;
      const end = Math.min(opts.totalBytes - 1, (i + 1) * chunkSize - 1);
      ranges.push({ start, end });
    }

    const fh = await openFile(opts.partialPath, 'w');
    const workerAbort = new AbortController();
    const onParentAbort = () => workerAbort.abort();
    if (opts.signal.aborted) {
      workerAbort.abort();
    } else {
      opts.signal.addEventListener('abort', onParentAbort, { once: true });
    }

    let totalWritten = 0;

    const runWorker = async (range: { start: number; end: number }) => {
      let writePos = range.start;
      const expectedEnd = range.end;
      let attempt = 0;

      while (writePos <= expectedEnd) {
        workerAbort.signal.throwIfAborted();
        try {
          const res = await updaterFetch(opts.url, {
            signal: workerAbort.signal,
            redirect: 'follow',
            headers: {
              ...opts.headers,
              Range: `bytes=${writePos}-${expectedEnd}`
            }
          });
          workerAbort.signal.throwIfAborted();
          if (res.status !== 206 || !res.body) {
            throw new Error(`分片下载失败 (HTTP ${res.status})`);
          }

          const reader = res.body.getReader();
          try {
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              workerAbort.signal.throwIfAborted();
              const remaining = expectedEnd - writePos + 1;
              if (remaining <= 0) break;
              const slice =
                value.byteLength > remaining ? value.subarray(0, remaining) : value;
              await fh.write(slice, 0, slice.byteLength, writePos);
              writePos += slice.byteLength;
              totalWritten += slice.byteLength;
              opts.onBytes(slice.byteLength);
            }
          } finally {
            reader.releaseLock();
          }

          if (writePos <= expectedEnd) {
            throw new Error('分片流提前结束');
          }
        } catch (err) {
          if (workerAbort.signal.aborted || opts.signal.aborted) throw err;
          attempt++;
          if (attempt > MAX_CHUNK_RETRIES) {
            workerAbort.abort();
            throw err;
          }
          await new Promise((r) => setTimeout(r, 350 * attempt));
        }
      }
    };

    try {
      await Promise.all(ranges.map((r) => runWorker(r)));
      return totalWritten;
    } finally {
      opts.signal.removeEventListener('abort', onParentAbort);
      await fh.close().catch(() => undefined);
    }
  }

  /**
   * Launches the downloaded Per-Monitor DPI v2 WPF installer in `--update` silent-replace mode
   * and returns whether the app should quit immediately so files can be overwritten cleanly.
   */
  async launchInstallerForUpdate(opts: {
    installerPath: string;
    isPackaged: boolean;
    execPath: string;
  }): Promise<{ ok: boolean; mode?: 'updater' | 'dev_reveal'; message?: string; error?: string }> {
    if (this.checking) await this.checking;
    const release = this.lastCheckResult;
    const ready = this.lastProgress;
    if (!release || release.status !== 'available' || !release.expectedSha256 ||
        ready?.stage !== 'ready' || ready.filePath !== opts.installerPath ||
        ready.sha256 !== release.expectedSha256 || ready.assetName !== release.assetName) {
      return { ok: false, error: '安装包已失效，请重新检查更新。' };
    }
    const verified = await this.verifyCachedInstaller({
      assetName: release.assetName, expectedSha256: release.expectedSha256, expectedSize: release.assetSize
    });
    if (this.checking || release !== this.lastCheckResult || ready !== this.lastProgress) {
      return { ok: false, error: '更新状态已变化，请重新确认。' };
    }
    if (!verified || verified.filePath !== opts.installerPath) {
      this.resetProgress();
      return { ok: false, error: '安装包已变化或损坏，请重新下载。' };
    }

    if (this.platform !== 'win32') {
      if (/\.AppImage$/i.test(opts.installerPath)) {
        try {
          chmodSync(opts.installerPath, 0o755);
        } catch {
          // ignore chmod failures on read-only FS
        }
      }
      return {
        ok: true,
        mode: 'dev_reveal',
        message:
          this.platform === 'linux'
            ? '已在文件管理器中定位下载好的新版本（AppImage 已自动赋予可执行权限），关闭当前应用后替换运行即可。'
            : '已在 Finder 中定位下载好的新版本，请手动替换应用。'
      };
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
