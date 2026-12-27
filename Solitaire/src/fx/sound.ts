/** All sounds are synthesised with WebAudio: no audio files needed. */
export type SoundName = 'deal' | 'move' | 'flip' | 'stock' | 'win' | 'error';
let ctx: AudioContext | null = null;
let enabled = true;
let volume = 0.7;
export const configureSound = (on: boolean, vol: number) => { enabled = on; volume = vol; };
/** Browsers only allow audio after a user gesture. */
export function unlockAudio() {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
  } catch { ctx = null; }
}
function noise(at: number, dur: number, freq: number, gain: number) {
  const c = ctx!, len = Math.ceil(c.sampleRate * dur), buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2);
  const src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
  src.buffer = buf; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 0.8; g.gain.value = gain * volume;
  src.connect(f).connect(g).connect(c.destination); src.start(at);
}
function tone(at: number, dur: number, freq: number, gain: number) {
  const c = ctx!, o = c.createOscillator(), g = c.createGain();
  o.type = 'triangle'; o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(Math.max(0.001, gain * volume), at + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(c.destination); o.start(at); o.stop(at + dur);
}
export function playSound(name: SoundName) {
  if (!enabled || volume <= 0 || !ctx || ctx.state !== 'running') return;
  const t = ctx.currentTime;
  if (name === 'deal') for (let i = 0; i < 14; i++) noise(t + i * 0.065, 0.05, 2600, 0.5);
  else if (name === 'move') noise(t, 0.09, 1800, 0.8);
  else if (name === 'flip') { noise(t, 0.05, 3800, 0.6); noise(t + 0.06, 0.05, 2600, 0.5); }
  else if (name === 'stock') noise(t, 0.12, 1100, 0.9);
  else if (name === 'error') tone(t, 0.15, 150, 0.25);
  else [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => tone(t + i * 0.13, 0.45, f, 0.3));
}
