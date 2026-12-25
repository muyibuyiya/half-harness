/**
 * Zero-asset gentle Web Audio API notification chime for agent completion / approval alerts.
 */
export function playNotificationChime(volumePercent = 80, kind: 'done' | 'alert' = 'done'): void {
  try {
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const gain = ctx.createGain();
    const vol = Math.max(0.02, Math.min(1, volumePercent / 100)) * 0.16;
    gain.gain.setValueAtTime(0.001, ctx.currentTime);
    gain.connect(ctx.destination);

    const notes = kind === 'done' ? [587.33, 880] : [523.25, 659.25, 523.25];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const noteGain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, ctx.currentTime + i * 0.11);
      noteGain.gain.setValueAtTime(0.001, ctx.currentTime + i * 0.11);
      noteGain.gain.exponentialRampToValueAtTime(vol, ctx.currentTime + i * 0.11 + 0.02);
      noteGain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.11 + 0.28);
      osc.connect(noteGain);
      noteGain.connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.11);
      osc.stop(ctx.currentTime + i * 0.11 + 0.3);
    });
    setTimeout(() => void ctx.close(), 700);
  } catch {
    // ignore audio failure
  }
}
