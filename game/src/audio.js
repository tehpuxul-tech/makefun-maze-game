// Tiny WebAudio synth for Verdant Gate: footsteps, pickups, gate fanfare.
// No audio files, no network. Starts lazily on the first user gesture.

let ctx = null;
let muted = false;

export function setMuted(value) { muted = value; }
export function isMuted() { return muted; }

function ensure() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return ctx; }
  try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { ctx = null; }
  return ctx;
}

function tone(freq, dur, type = 'sine', gain = 0.08, delay = 0, slideTo = null) {
  if (muted || !ensure()) return;
  const t0 = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  amp.gain.setValueAtTime(gain, t0);
  amp.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(amp).connect(ctx.destination);
  osc.start(t0); osc.stop(t0 + dur + 0.02);
}

export const sfx = {
  step() { tone(180 + Math.random() * 40, 0.05, 'triangle', 0.015); },
  bump() { tone(90, 0.09, 'square', 0.03); },
  gem() { tone(880, 0.12, 'sine', 0.06); tone(1318, 0.16, 'sine', 0.05, 0.07); },
  key() { tone(659, 0.14, 'triangle', 0.07); tone(988, 0.2, 'triangle', 0.07, 0.1); },
  bramble() { tone(220, 0.18, 'sawtooth', 0.04, 0, 110); },
  locked() { tone(196, 0.15, 'square', 0.04); tone(147, 0.2, 'square', 0.04, 0.12); },
  unlock() { tone(523, 0.15, 'triangle', 0.07); tone(784, 0.15, 'triangle', 0.07, 0.12); tone(1046, 0.3, 'triangle', 0.08, 0.24); },
  win() { [523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, 0.28, 'triangle', 0.07, i * 0.11)); },
  click() { tone(440, 0.06, 'sine', 0.04); },
};
