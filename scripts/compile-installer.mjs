import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export function compileInstaller(
  ROOT,
  DISPLAY_VERSION,
  BUILD_TMP,
  STUB_EXE,
  { beta = false, testSource } = {},
) {
  const cscExe = 'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe';
  const wpfDir = 'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\WPF';
  const fxDir = 'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319';

  if (!existsSync(cscExe)) {
    throw new Error(`.NET Framework csc.exe not found at ${cscExe}`);
  }

  const srcFile = path.join(ROOT, 'installer', 'HalfHarnessSetup', 'Program.cs');
  const brand = JSON.parse(readFileSync(path.join(ROOT, 'assets', 'brand.json'), 'utf8'));
  const genVersionFile = path.join(BUILD_TMP, 'AppVersion.g.cs');
  writeFileSync(
    genVersionFile,
    `namespace HalfHarnessSetup {
    internal static class GeneratedVersion {
      public const string Value = "${DISPLAY_VERSION}";
      public ${testSource ? 'static' : 'static readonly'} bool IsBeta = ${beta};
    }
    internal static class Brand {
      public const string Left = "${brand.mark[0]}", Right = "${brand.mark[1]}";
      public const string MicroLeft = "${brand.micro[0]}", MicroRight = "${brand.micro[1]}";
      public const string Ink = "${brand.ink}", Blue = "${brand.blue}", Mist = "${brand.mist}";
    }
  }\n`,
    'utf8',
  );
  const manifestFile = path.join(ROOT, 'installer', 'HalfHarnessSetup', 'app.manifest');
  const iconFile = path.join(ROOT, 'assets', 'icon.ico');

  const cscArgs = [
    '/nologo',
    '/utf8output',
    ...(testSource ? ['/target:exe', '/main:HalfHarnessSetup.InstallerCheck'] : ['/target:winexe']),
    '/codepage:65001',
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
    genVersionFile,
    ...(testSource ? [testSource] : []),
  ];

  execFileSync(cscExe, cscArgs, { stdio: 'inherit', windowsHide: true });
}
