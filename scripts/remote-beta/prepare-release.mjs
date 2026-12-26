import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  createReadStream,
  readFileSync,
  readdirSync,
  statSync,
  openSync,
  closeSync,
  readSync,
  copyFileSync,
  mkdirSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { verifyUpdate } from './verify-release.mjs';

const root = resolve(import.meta.dirname, '../..');
const text = (p) => readFileSync(p, 'utf8');
const { version, remoteBetaVersion: beta } = JSON.parse(text(join(root, 'package.json')));
assert.match(beta, /^\d+\.\d+\.\d+-beta\.(0|[1-9]\d*)$/);
const tag = 'v' + beta;
const stem = 'Half-Harness-' + beta + '-unified-beta';
const name = stem + '-Setup.exe';
const release = join(root, 'release');
const app = join(release, stem, 'resources/app');
const pkg = JSON.parse(text(join(app, 'package.json')));
assert.equal(pkg.name, 'half-harness');
assert.equal(pkg.version, beta);
assert.ok(pkg.hhRemoteBeta === true && pkg.hhUnifiedRelay === true);
for (const path of ['dist-electron/main.cjs', 'dist-electron/runtime.cjs'])
  assert.ok(text(join(app, path)).includes(beta), path);
const chunks = join(app, 'dist/assets');
assert.ok(
  readdirSync(chunks).some((f) => /^index-.*\.js$/.test(f) && text(join(chunks, f)).includes(beta)),
);
for (const path of readdirSync(app, { recursive: true })) {
  assert.doesNotMatch(
    path,
    /(^|[\\/])(hh-tunwg\.exe|relay-host\.bin|registered\.txt|devices\.sqlite|registration\.json|issue-invite\.cmd|\.env|[^/\\]*\.pem)$/i,
  );
}
const original = join(release, name);
const size = statSync(original).size;
const trailer = Buffer.alloc(24);
const fd = openSync(original, 'r');
try {
  assert.equal(readSync(fd, trailer, 0, 24, size - 24), 24);
} finally {
  closeSync(fd);
}
assert.equal(trailer.toString('ascii', 8), 'HHSETUP_ZIP_V1!!');
assert.ok(trailer.readBigUInt64LE() > 0n && trailer.readBigUInt64LE() < BigInt(size - 24));
async function sha(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}
const digest = await sha(original);
const line = digest + '  ' + name;
const notes = text(join(import.meta.dirname, 'release-notes.md'))
  .replaceAll('{{tag}}', tag)
  .replace('{{installer}}', name)
  .replace('{{line}}', line);
assert.ok(notes.split(/\r?\n/).includes(line));
const output = join(release, tag);
const assets = join(output, 'assets');
const checksum = 'SHA256SUMS-windows-beta.txt';
mkdirSync(assets, { recursive: true });
assert.ok(
  readdirSync(assets).every((f) => [name, checksum].includes(f)),
  'Unexpected files in assets',
);
const file = join(assets, name);
copyFileSync(original, file);
assert.equal(await sha(file), digest);
writeFileSync(join(assets, checksum), line + '\n');
writeFileSync(join(output, 'RELEASE_NOTES.md'), notes);
await verifyUpdate({ root, file, name, tag, version, notes, digest, size });
writeFileSync(
  join(output, 'GEMINI_HANDOFF.md'),
  [
    '# Half Harness ' + tag + ' 发布交接（内部）',
    '',
    '1. 仅在获得发布授权后执行。使用 npm run remote:verify-installed 复核交付包。需在干净 Windows 环境另验双击安装、系统菜单、任务栏图标及自动重启。真实休眠唤醒待补测。保持邀请制。本批安装包未签名，若追加签名请重新生成文件摘要与发布正文。',
    '2. 确认源码包括新设置页、共享类型、测试、scripts/compile-installer.mjs 和 scripts/remote-beta 所需源码、installed-check.cs、verify-installed.mjs、grants.test.mjs、relay/soak.mjs 及独立锁文件。逐项复核未跟踪文件。排除凭据、环境文件、运维私有配置、测试输出、HANDOVER.md 和 release 目录。先推送确认过的源码提交。',
    '3. 从对应提交创建 ' +
      tag +
      '，在 GitHub 起草 Pre-release。不得设为 latest，正式版仍为 ' +
      version +
      '。用 RELEASE_NOTES.md 全文作正文，保留哈希和文件名间的两个空格。',
    '4. 只上传 assets 内的 ' +
      name +
      ' 和 ' +
      checksum +
      '。校验文件按原始字节上传，保留 LF，无 BOM。安装包大小 ' +
      size +
      ' 字节。发布前比对 SHA-256。若重建，重新生成全套产物及正文，避免混用。',
    '',
    line,
    '',
    '5. 网站位于同级 Half Harness Website。npm run build 和 npm test 通过后，按原 Cloudflare Pages 流程一起发布 dist 和 functions。确保 functions/api/beta.js 固定的标签与本批次一致。无需更新中继。',
    '6. 发布后检查 GitHub /releases/latest 仍指向正式版、两个附件 digest 正确、官网 /api/beta 返回 available=true、/zh-cn/#remote-beta 可下载、手机固定网址可用，并验证桌面 Beta 通道。旧正式客户端可能需要手动安装首次 Beta。',
    '7. 后续版本另用新标签。发现异常先暂停发放邀请码并下架异常预发布，复查更新通道和官网下载。不要在公开材料中附邀请码、运维信息、配对截图或本文件。',
    '',
  ].join('\n'),
);
console.log(output + '\n' + line);
