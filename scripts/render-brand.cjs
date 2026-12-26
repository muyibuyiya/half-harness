// Invoked by generate-icon.mjs with a private temporary directory.
const { app, BrowserWindow } = require('electron');
const { writeFileSync } = require('node:fs');
const { join } = require('node:path');
const brand = require('../assets/brand.json');
const tmp = process.argv[2];
app.setPath('userData', tmp);
app.disableHardwareAcceleration();
app
  .whenReady()
  .then(async () => {
    const win = new BrowserWindow({ show: false, webPreferences: { backgroundThrottling: false } });
    await win.loadURL('about:blank');
    for (const size of [16, 24, 32, 48, 64, 128, 256, 512]) {
      const [left, right] = size <= 32 ? brand.micro : brand.mark;
      const transform = size <= 32 ? 'translate(6 6) scale(.8125)' : 'translate(9 9) scale(.72)';
      const source = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 64 64">
      <rect x="1" y="1" width="62" height="62" rx="15" fill="${brand.mist}"/>
      <g transform="${transform}"><path d="${left}" fill="${brand.ink}"/><path d="${right}" fill="${brand.blue}"/></g>
    </svg>`;
      const url = 'data:image/svg+xml;base64,' + Buffer.from(source).toString('base64');
      const png = await win.webContents.executeJavaScript(`(async()=>{
      const image=new Image();
      image.src="${url}";
      await image.decode();
      const canvas=document.createElement('canvas');
      canvas.width=canvas.height=${size};
      const ctx=canvas.getContext('2d');
      ctx.imageSmoothingQuality='high';
      ctx.drawImage(image,0,0,${size},${size});
      return canvas.toDataURL().split(',')[1];
    })()`);
      const bytes = Buffer.from(png, 'base64');
      writeFileSync(join(tmp, 'icon-' + size + '.png'), bytes);
      if (size === 512) writeFileSync('assets/icon.png', bytes);
      if (size === 32) writeFileSync('public/icon.png', bytes);
    }
    win.destroy();
  })
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => app.quit());
