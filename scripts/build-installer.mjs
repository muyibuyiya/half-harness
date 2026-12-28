import { compileInstaller } from './compile-installer.mjs';
import { execFileSync } from 'node:child_process';
import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs';
import path from 'node:path';
import { rcedit } from 'rcedit';

const ROOT = process.cwd();
const PKG = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const unified = process.argv.includes('--unified-beta');
const DISPLAY_VERSION = String(unified ? PKG.remoteBetaVersion : PKG.version);
if (unified && !/^\d+\.\d+\.\d+-beta\.(0|[1-9]\d*)$/.test(DISPLAY_VERSION))
  throw Error('Expected X.Y.Z-beta.N for the unified Windows build');
const PE_VERSION = `${DISPLAY_VERSION.split('-')[0]}.0`;
const beta = unified || process.argv.includes('--remote-beta');
const isBetaLabel = beta || /-(?:beta|alpha|rc)\b/i.test(DISPLAY_VERSION);
const suffix = unified ? '-unified-beta' : beta ? '-remote-beta' : '';
const RELEASE_DIR = path.join(ROOT, 'release', `Half-Harness-${DISPLAY_VERSION}${suffix}`);
const OUT_SETUP_EXE = path.join(ROOT, 'release', `Half-Harness-${DISPLAY_VERSION}${suffix}-Setup.exe`);
const BUILD_TMP = path.join(ROOT, 'release', '.installer-build' + suffix);
const STUB_EXE = path.join(BUILD_TMP, 'Half-Harness-Setup-Stub.exe');
const PAYLOAD_ZIP = path.join(BUILD_TMP, `Half-Harness-${DISPLAY_VERSION}-payload.zip`);
const MAGIC = Buffer.from('HHSETUP_ZIP_V1!!', 'ascii');

if (!existsSync(path.join(RELEASE_DIR, 'Half Harness.exe'))) {
  throw new Error(`Portable release not found at ${RELEASE_DIR}. Run \`npm run package\` first.`);
}

const packaged = JSON.parse(readFileSync(path.join(RELEASE_DIR, 'resources/app/package.json'), 'utf8'));
const expectUnified = unified || !beta;
if ((packaged.hhUnifiedRelay === true) !== expectUnified || (packaged.hhRemoteBeta === true) !== beta || packaged.version !== DISPLAY_VERSION)
  throw Error('Installer channel or version mismatch');

mkdirSync(BUILD_TMP, { recursive: true });
rmSync(STUB_EXE, { force: true });
rmSync(PAYLOAD_ZIP, { force: true });
rmSync(OUT_SETUP_EXE, { force: true });

console.log('1/4 Compiling Per-Monitor DPI v2 WPF Vector Setup stub...');
compileInstaller(ROOT, DISPLAY_VERSION, BUILD_TMP, STUB_EXE, { beta: isBetaLabel });
const iconFile = path.join(ROOT, 'assets', 'icon.ico');

console.log('2/4 Patching Setup executable PE metadata & icon...');
await rcedit(STUB_EXE, {
  ...(existsSync(iconFile) ? { icon: iconFile } : {}),
  'version-string': {
    CompanyName: 'Half Harness',
    FileDescription: `Half Harness ${DISPLAY_VERSION} ${isBetaLabel ? 'Beta' : '正式版'} 安装程序`,
    ProductName: 'Half Harness Setup',
    OriginalFilename: path.basename(OUT_SETUP_EXE),
    InternalName: 'HalfHarnessSetup'
  },
  'file-version': PE_VERSION,
  'product-version': PE_VERSION
});

console.log(`3/4 Compressing Half-Harness-${DISPLAY_VERSION} payload into ZIP...`);
const psScript = [
  'Add-Type -AssemblyName System.IO.Compression.FileSystem;',
  `[System.IO.Compression.ZipFile]::CreateFromDirectory('${RELEASE_DIR.replace(/'/g, "''")}', '${PAYLOAD_ZIP.replace(/'/g, "''")}', [System.IO.Compression.CompressionLevel]::Optimal, $false)`
].join(' ');
execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', psScript], {
  stdio: 'inherit',
  windowsHide: true
});

console.log(`4/4 Assembling single-file Half-Harness-${DISPLAY_VERSION}${suffix}-Setup.exe...`);
async function appendFile(src, dstStream) {
  return new Promise((resolve, reject) => {
    const rs = createReadStream(src);
    rs.on('error', reject);
    rs.on('end', resolve);
    rs.pipe(dstStream, { end: false });
  });
}

const zipSize = statSync(PAYLOAD_ZIP).size;
const stubSize = statSync(STUB_EXE).size;
const outStream = createWriteStream(OUT_SETUP_EXE);

await appendFile(STUB_EXE, outStream);
await appendFile(PAYLOAD_ZIP, outStream);

const sizeBuf = Buffer.alloc(8);
sizeBuf.writeBigInt64LE(BigInt(zipSize), 0);
outStream.write(sizeBuf);
outStream.write(MAGIC);

await new Promise((resolve, reject) => {
  outStream.on('error', reject);
  outStream.on('finish', resolve);
  outStream.end();
});

rmSync(BUILD_TMP, { recursive: true, force: true });

const finalMb = (statSync(OUT_SETUP_EXE).size / 1024 / 1024).toFixed(1);
console.log(
  `Single-file HiDPI WPF Installer ready: ${OUT_SETUP_EXE} (${finalMb} MB, stub=${Math.round(stubSize / 1024)} KB)`
);
