export async function copyImageDataUrl(dataUrl: string): Promise<boolean> {
  if (!dataUrl || typeof navigator === 'undefined' || !navigator.clipboard?.write) {
    return false;
  }
  try {
    let pngBlob: Blob | null = null;
    if (/^data:image\/png;base64,/i.test(dataUrl)) {
      const res = await fetch(dataUrl);
      pngBlob = await res.blob();
    } else {
      pngBlob = await new Promise<Blob | null>((resolve) => {
        const img = new Image();
        img.onload = () => {
          try {
            const canvas = document.createElement('canvas');
            canvas.width = img.naturalWidth || img.width || 1;
            canvas.height = img.naturalHeight || img.height || 1;
            const ctx = canvas.getContext('2d');
            if (!ctx) return resolve(null);
            ctx.drawImage(img, 0, 0);
            canvas.toBlob((blob) => resolve(blob), 'image/png');
          } catch {
            resolve(null);
          }
        };
        img.onerror = () => resolve(null);
        img.src = dataUrl;
      });
    }
    if (!pngBlob) return false;
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
    return true;
  } catch {
    return false;
  }
}

export function downloadImageDataUrl(dataUrl: string, name?: string): void {
  if (!dataUrl || typeof document === 'undefined') return;
  const mimeMatch = /^data:image\/([a-zA-Z0-9+.-]+);/i.exec(dataUrl);
  const ext = mimeMatch ? mimeMatch[1].toLowerCase().replace('jpeg', 'jpg') : 'png';
  const rawName = (name ?? '').trim();
  const fileName = rawName
    ? /\.[a-zA-Z0-9]{2,5}$/.test(rawName)
      ? rawName
      : `${rawName}.${ext}`
    : `image-${Date.now()}.${ext}`;
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}
