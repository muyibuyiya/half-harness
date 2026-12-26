import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const ASSETS_DIR = path.join(ROOT, 'assets');
const TMP_DIR = path.join(ASSETS_DIR, '.tmp-icons');
mkdirSync(TMP_DIR, { recursive: true });

// Render crisp multi-resolution PNGs of Scheme B (Pure White/Soft Silver Squircle + Ink Black Fluid Arch H)
// using Windows .NET System.Drawing HighQuality anti-aliased Bezier rendering.
const psScript = `
Add-Type -AssemblyName System.Drawing

function New-RoundedRectPath([float]$x, [float]$y, [float]$w, [float]$h, [float]$r) {
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = $r * 2
  $p.AddArc($x, $y, $d, $d, 180, 90)
  $p.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $p.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
  $p.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $p.CloseFigure()
  return $p
}

function Render-Icon([int]$size, [string]$outPath) {
  $bmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.Clear([System.Drawing.Color]::Transparent)

  $s = [float]$size / 64.0

  # Soft ambient drop shadow behind squircle (for >= 48px)
  if ($size -ge 48) {
    $shadowPath = New-RoundedRectPath (3.2 * $s) (4.4 * $s) (57.6 * $s) (57.6 * $s) (15.5 * $s)
    $shadowBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(24, 15, 23, 42))
    $g.FillPath($shadowBrush, $shadowPath)
    $shadowBrush.Dispose()
    $shadowPath.Dispose()
  }

  # Pure White -> Soft Silver Squircle plate (Scheme B)
  $platePath = New-RoundedRectPath (2.5 * $s) (2.0 * $s) (59.0 * $s) (59.0 * $s) (15.5 * $s)
  $rect = New-Object System.Drawing.RectangleF((2.5 * $s), (2.0 * $s), (59.0 * $s), (59.0 * $s))
  $bgBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
    $rect,
    [System.Drawing.Color]::FromArgb(255, 255, 255, 255),
    [System.Drawing.Color]::FromArgb(255, 234, 239, 247),
    [System.Drawing.Drawing2D.LinearGradientMode]::Vertical
  )
  $g.FillPath($bgBrush, $platePath)
  $bgBrush.Dispose()

  # Crisp hairline metallic border
  $borderWidth = [Math]::Max(1.0, 1.0 * $s)
  $borderPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(26, 15, 23, 42), $borderWidth)
  $g.DrawPath($borderPen, $platePath)
  $borderPen.Dispose()
  $platePath.Dispose()

  # Fluid Arch H silhouette (exact same cubic Bezier path as BrandLogo.tsx, scaled 0.74x centered)
  $hPath = New-Object System.Drawing.Drawing2D.GraphicsPath
  $ox = 8.32 * $s
  $oy = 7.8 * $s
  $hs = 0.74 * $s

  function Pt([float]$x, [float]$y) {
    return New-Object System.Drawing.PointF(($ox + $x * $hs), ($oy + $y * $hs))
  }

  $hPath.AddBezier((Pt 21.8 11.2), (Pt 22.3 20.5), (Pt 25.0 27.0), (Pt 32.0 27.0))
  $hPath.AddBezier((Pt 32.0 27.0), (Pt 39.0 27.0), (Pt 41.7 20.5), (Pt 42.2 11.2))
  $hPath.AddBezier((Pt 42.2 11.2), (Pt 42.4 8.8),  (Pt 44.5 7.8),  (Pt 46.5 8.8))
  $hPath.AddBezier((Pt 46.5 8.8),  (Pt 48.2 9.6),  (Pt 48.7 11.8), (Pt 48.1 15.2))
  $hPath.AddBezier((Pt 48.1 15.2), (Pt 46.5 24.5), (Pt 47.2 37.5), (Pt 53.6 50.6))
  $hPath.AddBezier((Pt 53.6 50.6), (Pt 54.5 52.4), (Pt 53.2 54.6), (Pt 51.0 54.4))
  $hPath.AddBezier((Pt 51.0 54.4), (Pt 48.5 54.1), (Pt 46.3 51.8), (Pt 44.2 47.4))
  $hPath.AddBezier((Pt 44.2 47.4), (Pt 40.9 40.4), (Pt 37.0 34.4), (Pt 32.0 34.4))
  $hPath.AddBezier((Pt 32.0 34.4), (Pt 27.0 34.4), (Pt 23.1 40.4), (Pt 19.8 47.4))
  $hPath.AddBezier((Pt 19.8 47.4), (Pt 17.7 51.8), (Pt 15.5 54.1), (Pt 13.0 54.4))
  $hPath.AddBezier((Pt 13.0 54.4), (Pt 10.8 54.6), (Pt 9.5 52.4),  (Pt 10.4 50.6))
  $hPath.AddBezier((Pt 10.4 50.6), (Pt 16.8 37.5), (Pt 17.5 24.5), (Pt 15.9 15.2))
  $hPath.AddBezier((Pt 15.9 15.2), (Pt 15.3 11.8), (Pt 15.8 9.6),  (Pt 17.5 8.8))
  $hPath.AddBezier((Pt 17.5 8.8),  (Pt 19.5 7.8),  (Pt 21.6 8.8),  (Pt 21.8 11.2))
  $hPath.CloseFigure()

  $inkRect = New-Object System.Drawing.RectangleF((10 * $s), (10 * $s), (44 * $s), (44 * $s))
  $inkBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
    $inkRect,
    [System.Drawing.Color]::FromArgb(255, 34, 38, 46),
    [System.Drawing.Color]::FromArgb(255, 16, 18, 24),
    [System.Drawing.Drawing2D.LinearGradientMode]::Vertical
  )
  $g.FillPath($inkBrush, $hPath)
  $inkBrush.Dispose()
  $hPath.Dispose()

  $bmp.Save($outPath, [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose()
  $bmp.Dispose()
}

$sizes = @(16, 24, 32, 48, 64, 128, 256, 512)
foreach ($sz in $sizes) {
  $out = Join-Path "${TMP_DIR.replace(/\\/g, '\\\\')}" ("icon-" + $sz + ".png")
  Render-Icon $sz $out
}
`;

const psFile = path.join(TMP_DIR, 'render.ps1');
writeFileSync(psFile, psScript, 'utf8');
execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', psFile], {
  stdio: 'inherit'
});

// Copy 512px PNG as assets/icon.png (meets Linux AppImage/deb & macOS icns high-res icon requirements)
const png512 = readFileSync(path.join(TMP_DIR, 'icon-512.png'));
writeFileSync(path.join(ASSETS_DIR, 'icon.png'), png512);

// Pack multi-resolution PNG-encoded ICO file (supported natively by Windows Vista/7/10/11 & Electron)
const icoSizes = [16, 24, 32, 48, 64, 128, 256];
const entries = icoSizes.map((sz) => ({
  size: sz,
  data: readFileSync(path.join(TMP_DIR, `icon-${sz}.png`))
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

writeFileSync(path.join(ASSETS_DIR, 'icon.ico'), buf);
rmSync(TMP_DIR, { recursive: true, force: true });
console.log('Generated assets/icon.png and assets/icon.ico successfully.');
