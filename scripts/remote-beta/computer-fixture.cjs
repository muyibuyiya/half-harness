const { execFileSync, spawn } = require('node:child_process');
const { join } = require('node:path');
module.exports = function startFixture(dir, image) {
  const exe = join(dir, 'ComputerFixture.exe');
  const fx = join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319');
  execFileSync(
    join(fx, 'csc.exe'),
    [
      '/nologo',
      '/codepage:65001',
      '/out:' + exe, '/platform:x64',
      ...['UIAutomationClient','UIAutomationTypes'].map(n=>'/r:'+join(fx,'WPF',n+'.dll')),
      join(__dirname, '../../electron/native/ForegroundStep.cs'),
      join(__dirname, '../../electron/native/InputStep.cs'),
      join(__dirname, 'ForegroundFixture.cs'),
      '/r:System.Xaml.dll',
      ...['PresentationFramework', 'PresentationCore', 'WindowsBase'].map(
        (n) => '/r:' + join(fx, 'WPF', n + '.dll')
      ),
      join(__dirname, 'ComputerFixture.cs')
    ],
    { windowsHide: true, stdio: 'inherit' }
  );
  return spawn(exe, image ? [image] : [], { windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'] });
};
