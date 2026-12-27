// O-phase unified coordinate system across screenshot pixels, window client area,
// and physical multi-monitor screen coordinates (100%-200% DPI + negative secondary monitors),
// plus on-demand local Windows WinRT OCR for self-drawn controls.
import { execFile } from 'node:child_process';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface WindowGeometry {
  /** Physical screen bounding rect of the window (may have negative x/y on secondary monitors). */
  windowPhysical: Rect;
  /** Physical screen bounding rect of the client area inside the window. */
  clientPhysical: Rect;
  /** Captured screenshot dimensions in pixels. */
  captureWidth: number;
  captureHeight: number;
  /** Monitor DPI scale factor (e.g. 1.0, 1.25, 1.5, 2.0). */
  dpiScale: number;
}

export interface OcrWordBox {
  text: string;
  /** Normalized 0..100 coordinates relative to the image. */
  x: number;
  y: number;
  width: number;
  height: number;
}

export function isValidGeometry(g: WindowGeometry): boolean {
  return (
    Number.isFinite(g.dpiScale) && g.dpiScale >= 0.5 && g.dpiScale <= 4 &&
    g.windowPhysical.width > 0 && g.windowPhysical.height > 0 &&
    g.clientPhysical.width > 0 && g.clientPhysical.height > 0 &&
    g.captureWidth > 0 && g.captureHeight > 0
  );
}

/**
 * Convert a screenshot pixel coordinate (px, py) to physical screen coordinates (sx, sy).
 * Supports arbitrary DPI scaling (100%, 125%, 150%, 200%) and negative-coordinate monitors.
 */
export function screenshotPixelToPhysical(
  g: WindowGeometry,
  px: number,
  py: number
): Point2D | null {
  if (!isValidGeometry(g)) return null;
  if (!Number.isFinite(px) || !Number.isFinite(py)) return null;
  if (px < 0 || py < 0 || px > g.captureWidth || py > g.captureHeight) return null;

  const rx = px / g.captureWidth;
  const ry = py / g.captureHeight;
  return {
    x: Math.round(g.windowPhysical.x + rx * g.windowPhysical.width),
    y: Math.round(g.windowPhysical.y + ry * g.windowPhysical.height)
  };
}

/**
 * Convert physical screen coordinates (sx, sy) to logical client-area DIP coordinates.
 */
export function physicalToClientDip(
  g: WindowGeometry,
  sx: number,
  sy: number
): Point2D | null {
  if (!isValidGeometry(g)) return null;
  if (
    sx < g.clientPhysical.x ||
    sy < g.clientPhysical.y ||
    sx > g.clientPhysical.x + g.clientPhysical.width ||
    sy > g.clientPhysical.y + g.clientPhysical.height
  ) {
    return null;
  }
  return {
    x: Math.round(((sx - g.clientPhysical.x) / g.dpiScale) * 100) / 100,
    y: Math.round(((sy - g.clientPhysical.y) / g.dpiScale) * 100) / 100
  };
}

/**
 * Convert logical client-area DIP coordinates back to physical screen coordinates.
 */
export function clientDipToPhysical(
  g: WindowGeometry,
  cx: number,
  cy: number
): Point2D | null {
  if (!isValidGeometry(g)) return null;
  const sx = Math.round(g.clientPhysical.x + cx * g.dpiScale);
  const sy = Math.round(g.clientPhysical.y + cy * g.dpiScale);
  if (
    sx < g.clientPhysical.x ||
    sy < g.clientPhysical.y ||
    sx > g.clientPhysical.x + g.clientPhysical.width ||
    sy > g.clientPhysical.y + g.clientPhysical.height
  ) {
    return null;
  }
  return { x: sx, y: sy };
}

/**
 * Convert physical screen coordinates to screenshot pixel coordinates.
 */
export function physicalToScreenshotPixel(
  g: WindowGeometry,
  sx: number,
  sy: number
): Point2D | null {
  if (!isValidGeometry(g)) return null;
  if (
    sx < g.windowPhysical.x ||
    sy < g.windowPhysical.y ||
    sx > g.windowPhysical.x + g.windowPhysical.width ||
    sy > g.windowPhysical.y + g.windowPhysical.height
  ) {
    return null;
  }
  const rx = (sx - g.windowPhysical.x) / g.windowPhysical.width;
  const ry = (sy - g.windowPhysical.y) / g.windowPhysical.height;
  return {
    x: Math.round(rx * g.captureWidth),
    y: Math.round(ry * g.captureHeight)
  };
}

/**
 * Check if a physical screen point is occluded by any higher-z-order window rect.
 */
export function isPointOccluded(point: Point2D, occluders: Rect[]): boolean {
  for (const r of occluders) {
    if (
      point.x >= r.x &&
      point.x < r.x + r.width &&
      point.y >= r.y &&
      point.y < r.y + r.height
    ) {
      return true;
    }
  }
  return false;
}

/**
 * On-demand local Windows OCR using built-in WinRT Windows.Media.Ocr.OcrEngine.
 * Runs in memory via stdin base64 PNG/JPEG -> stdout JSON word boxes; never writes files to disk.
 */
export function runLocalWindowsOcr(
  imageBase64: string,
  languageTag = 'zh-Hans-CN',
  timeoutMs = 6000
): Promise<OcrWordBox[]> {
  if (process.platform !== 'win32' || !imageBase64) return Promise.resolve([]);
  const psScript = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Storage.Streams, ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Media.Ocr, ContentType=WindowsRuntime]
$null = [Windows.Globalization.Language, Windows.Globalization, ContentType=WindowsRuntime]
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
function Await($op, $type) {
  $m = $asTaskGeneric.MakeGenericMethod($type)
  $t = $m.Invoke($null, @($op))
  $t.Wait()
  return $t.Result
}
$b64 = [Console]::In.ReadToEnd().Trim()
$bytes = [Convert]::FromBase64String($b64)
$ms = New-Object System.IO.MemoryStream(,$bytes)
$ras = [System.IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($ms)
$decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($ras)) ([Windows.Graphics.Imaging.BitmapDecoder])
$bmp = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
$w = [double]$bmp.PixelWidth; $h = [double]$bmp.PixelHeight
$lang = New-Object Windows.Globalization.Language('${languageTag.replace(/[^a-zA-Z0-9-]/g, '')}')
$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($lang)
if ($null -eq $engine) { $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages() }
if ($null -eq $engine) { Write-Output '[]'; exit 0 }
$res = Await ($engine.RecognizeAsync($bmp)) ([Windows.Media.Ocr.OcrResult])
$out = @()
foreach ($line in $res.Lines) {
  foreach ($word in $line.Words) {
    $r = $word.BoundingRect
    $out += @{
      text = $word.Text
      x = [Math]::Round(($r.X / $w) * 100, 2)
      y = [Math]::Round(($r.Y / $h) * 100, 2)
      width = [Math]::Round(($r.Width / $w) * 100, 2)
      height = [Math]::Round(($r.Height / $h) * 100, 2)
    }
  }
}
ConvertTo-Json -InputObject $out -Compress
`;
  return new Promise((resolve) => {
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    const child = execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', psScript],
      { timeout: timeoutMs, maxBuffer: 2 * 1024 * 1024, windowsHide: true, env },
      (err, stdout) => {
        if (err || !stdout) return resolve([]);
        try {
          const parsed = JSON.parse(stdout.trim());
          const arr = Array.isArray(parsed) ? parsed : parsed ? [parsed] : [];
          resolve(
            arr.filter(
              (item): item is OcrWordBox =>
                item &&
                typeof item.text === 'string' &&
                Number.isFinite(item.x) &&
                Number.isFinite(item.y)
            )
          );
        } catch {
          resolve([]);
        }
      }
    );
    child.stdin?.end(imageBase64);
  });
}
