// Run from Node, so PowerShell waits for the GUI process and checks its exit code.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { join } from 'node:path';
import electron from 'electron';
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
for (const breakPipe of [false, true]) {
  const child = spawn(
    electron,
    [join(import.meta.dirname, 'device-lab.cjs'), '--check', '--encrypted'],
    {
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      timeout: 28000,
    },
  );
  let started = false,
    output = '',
    errors = '';
  child.stderr.on('data', (chunk) => {
    errors += chunk;
  });
  child.stdout.on('data', (chunk) => {
    output += chunk;
    if (breakPipe && !started && output.includes('Lab profile')) {
      started = true;
      child.stdout.destroy();
    }
  });
  const [code, signal] = await once(child, 'close');
  if (
    code !== 0 ||
    (breakPipe ? !started : !output.includes('Real desktop and loopback model OK'))
  ) {
    throw Error(
      'Lab self-check failed ' +
        (signal ?? code) +
        ' ' +
        errors.slice(-1000) +
        ' ' +
        output.slice(-500),
    );
  }
  console.log(
    breakPipe ? 'Closed output pipe: encrypted self-check exited normally' : output.trim(),
  );
}
