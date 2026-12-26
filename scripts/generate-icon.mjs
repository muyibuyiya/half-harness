import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';

import { tmpdir } from 'node:os';
import { join } from 'node:path';

const electron = createRequire(import.meta.url)('electron');
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const tmp = mkdtempSync(join(tmpdir(), 'hh-brand-'));
try {
  execFileSync(electron, ['scripts/render-brand.cjs', tmp], {
    env,
    stdio: 'inherit',
    windowsHide: true
  });
  // Pack multi-resolution PNG-encoded ICO file (supported natively by Windows Vista/7/10/11 & Electron)
  const icoSizes = [16, 24, 32, 48, 64, 128, 256];
  const entries = icoSizes.map((sz) => ({
    size: sz,
    data: readFileSync(join(tmp, 'icon-' + sz + '.png'))
  }));

  const headerSize = 6 + entries.length * 16;
  const totalSize = headerSize + entries.reduce((sum, e) => sum + e.data.length, 0);
  const buf = Buffer.alloc(totalSize);

  // ICONDIR
  buf.writeUInt16LE(0, 0); // reserved
  buf.writeUInt16LE(1, 2); // type 1 = ICO
  buf.writeUInt16LE(entries.length, 4);

  let offset = headerSize;
  entries.forEach((entry, i) => {
    const pos = 6 + i * 16;
    buf.writeUInt8(entry.size >= 256 ? 0 : entry.size, pos + 0); // width (0 = 256)
    buf.writeUInt8(entry.size >= 256 ? 0 : entry.size, pos + 1); // height (0 = 256)
    buf.writeUInt8(0, pos + 2); // color palette
    buf.writeUInt8(0, pos + 3); // reserved
    buf.writeUInt16LE(1, pos + 4); // color planes
    buf.writeUInt16LE(32, pos + 6); // bits per pixel
    buf.writeUInt32LE(entry.data.length, pos + 8); // bytes in resource
    buf.writeUInt32LE(offset, pos + 12); // image offset
    entry.data.copy(buf, offset);
    offset += entry.data.length;
  });

  writeFileSync('assets/icon.ico', buf);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
console.log('Generated assets/icon.png and assets/icon.ico successfully.');
