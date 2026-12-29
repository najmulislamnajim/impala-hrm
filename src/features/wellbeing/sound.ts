export type SoundKey = "rain" | "waves" | "wind" | "hum";
export const SOUNDS: { value: SoundKey; label: string }[] = [{ value: "rain", label: "Rain" }, { value: "waves", label: "Waves" }, { value: "wind", label: "Wind" }, { value: "hum", label: "Deep hum" }];

/** Makes calm sound in the browser, so no audio files are needed. Call the returned function to stop it. */
export function playSound(key: SoundKey, volume = 0.5) {
  const ctx = new AudioContext();
  const out = ctx.createGain();
  out.gain.setValueAtTime(0, ctx.currentTime);
  out.gain.linearRampToValueAtTime(volume, ctx.currentTime + 2);
  out.connect(ctx.destination);
  const noise = (brown: boolean) => {
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 6, ctx.sampleRate);
    const d = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; last = brown ? (last + 0.02 * w) / 1.02 : w; d[i] = brown ? last * 3.5 : w * 0.35; }
    const src = ctx.createBufferSource();
    Object.assign(src, { buffer, loop: true });
    src.start();
    return src;
  };
  const filter = (type: BiquadFilterType, hz: number, q = 0.7) => { const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = hz; f.Q.value = q; return f; };
  const wobble = (param: AudioParam, hz: number, depth: number) => { const o = ctx.createOscillator(); const g = ctx.createGain(); o.frequency.value = hz; g.gain.value = depth; o.connect(g).connect(param); o.start(); };
  if (key === "rain") noise(false).connect(filter("highpass", 900)).connect(filter("lowpass", 7000)).connect(out);
  else if (key === "waves") { const swell = ctx.createGain(); swell.gain.value = 0.55; wobble(swell.gain, 0.11, 0.45); noise(true).connect(filter("lowpass", 900)).connect(swell).connect(out); }
  else if (key === "wind") { const f = filter("bandpass", 420, 1.2); wobble(f.frequency, 0.07, 220); const g = ctx.createGain(); g.gain.value = 2; noise(true).connect(f).connect(g).connect(out); }
  else for (const [hz, level] of [[55, 0.3], [82.5, 0.18], [110.4, 0.1]]) { const o = ctx.createOscillator(); const g = ctx.createGain(); o.frequency.value = hz; g.gain.value = level; o.connect(g).connect(out); o.start(); }
  return { stop: () => { out.gain.cancelScheduledValues(ctx.currentTime); out.gain.setTargetAtTime(0, ctx.currentTime, 0.4); setTimeout(() => void ctx.close(), 1500); }, volume: (v: number) => out.gain.setTargetAtTime(v, ctx.currentTime, 0.1) };
}
