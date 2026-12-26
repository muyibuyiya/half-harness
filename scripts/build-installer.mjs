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
const DISPLAY_VERSION = String(PKG.version);
const PE_VERSION = `${DISPLAY_VERSION.split('-')[0]}.0`;
const RELEASE_DIR = path.join(ROOT, 'release', `Half-Harness-${DISPLAY_VERSION}`);
const OUT_SETUP_EXE = path.join(ROOT, 'release', `Half-Harness-${DISPLAY_VERSION}-Setup.exe`);
const BUILD_TMP = path.join(ROOT, 'release', '.installer-build');
const STUB_EXE = path.join(BUILD_TMP, 'Half-Harness-Setup-Stub.exe');
const PAYLOAD_ZIP = path.join(BUILD_TMP, `Half-Harness-${DISPLAY_VERSION}-payload.zip`);
const MAGIC = Buffer.from('HHSETUP_ZIP_V1!!', 'ascii');

if (!existsSync(path.join(RELEASE_DIR, 'Half Harness.exe'))) {
  throw new Error(`Portable release not found at ${RELEASE_DIR}. Run \`npm run package\` first.`);
}

const cscExe = 'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe';
const wpfDir = 'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\WPF';
const fxDir = 'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319';

if (!existsSync(cscExe)) {
  throw new Error(`.NET Framework csc.exe not found at ${cscExe}`);
}

mkdirSync(BUILD_TMP, { recursive: true });
rmSync(STUB_EXE, { force: true });
rmSync(PAYLOAD_ZIP, { force: true });
rmSync(OUT_SETUP_EXE, { force: true });

console.log('1/4 Compiling Per-Monitor DPI v2 WPF Vector Setup stub...');
const srcFile = path.join(ROOT, 'installer', 'HalfHarnessSetup', 'Program.cs');
const brand = JSON.parse(readFileSync(path.join(ROOT, 'assets', 'brand.json'), 'utf8'));
const genVersionFile = path.join(BUILD_TMP, 'AppVersion.g.cs');
writeFileSync(
  genVersionFile,
  `namespace HalfHarnessSetup {
    internal static class GeneratedVersion { public const string Value = "${DISPLAY_VERSION}"; }
    internal static class Brand {
      public const string Left = "${brand.mark[0]}", Right = "${brand.mark[1]}";
      public const string MicroLeft = "${brand.micro[0]}", MicroRight = "${brand.micro[1]}";
      public const string Ink = "${brand.ink}", Blue = "${brand.blue}", Mist = "${brand.mist}";
    }
  }\n`,
  'utf8'
);
const manifestFile = path.join(ROOT, 'installer', 'HalfHarnessSetup', 'app.manifest');
const iconFile = path.join(ROOT, 'assets', 'icon.ico');

const cscArgs = [
  '/nologo',
  '/target:winexe',
  '/optimize+',
  '/platform:x64',
  `/out:${STUB_EXE}`,
  `/win32manifest:${manifestFile}`,
  ...(existsSync(iconFile) ? [`/win32icon:${iconFile}`] : []),
  `/r:${path.join(wpfDir, 'PresentationFramework.dll')}`,
  `/r:${path.join(wpfDir, 'PresentationCore.dll')}`,
  `/r:${path.join(wpfDir, 'WindowsBase.dll')}`,
  `/r:${path.join(fxDir, 'System.Xaml.dll')}`,
  `/r:${path.join(fxDir, 'System.Windows.Forms.dll')}`,
  `/r:${path.join(fxDir, 'System.IO.Compression.dll')}`,
  `/r:${path.join(fxDir, 'System.IO.Compression.FileSystem.dll')}`,
  `/r:${path.join(fxDir, 'Microsoft.CSharp.dll')}`,
  srcFile,
  path.join(ROOT, 'installer', 'HalfHarnessSetup', 'AssetCleanup.cs'),
  genVersionFile
];

execFileSync(cscExe, cscArgs, { stdio: 'inherit', windowsHide: true });

console.log('2/4 Patching Setup executable PE metadata & icon...');
await rcedit(STUB_EXE, {
  ...(existsSync(iconFile) ? { icon: iconFile } : {}),
  'version-string': {
    CompanyName: 'Half Harness',
    FileDescription: `Half Harness ${DISPLAY_VERSION} 安装程序`,
    ProductName: 'Half Harness Setup',
    OriginalFilename: `Half-Harness-${DISPLAY_VERSION}-Setup.exe`,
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

console.log(`4/4 Assembling single-file Half-Harness-${DISPLAY_VERSION}-Setup.exe...`);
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
