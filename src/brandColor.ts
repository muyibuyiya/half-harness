// Conservative reference surfaces for translucent light and obsidian glass.
function luminance(rgb: number[]) {
  return rgb.reduce((sum, channel, i) => {
    const c = channel / 255;
    return sum + [0.2126, 0.7152, 0.0722][i] *
      (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  }, 0);
}

export function brandAccent(hex: string, dark = false) {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return dark ? '#70aaff' : '#245bd3';
  const rgb = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  const surface = luminance(dark ? [40, 48, 68] : [219, 228, 240]);
  for (let step = 0; step <= 100; step++) {
    const adjusted = rgb.map(c => Math.round(c + ((dark ? 255 : 0) - c) * step / 100));
    const lum = luminance(adjusted);
    const ratio = dark ? (lum + 0.05) / (surface + 0.05) : (surface + 0.05) / (lum + 0.05);
    if (ratio >= 4.5) return '#' + adjusted.map(c => c.toString(16).padStart(2, '0')).join('');
  }
  return dark ? '#ffffff' : '#000000';
}
