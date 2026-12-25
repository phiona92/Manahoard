/**
 * The scanner's sounds, written as notes instead of recordings: nothing to download and no licence to mind.
 * Whoever changes a note should listen to it on a phone, whose speaker swallows everything deep.
 */
export type Tier = 1 | 2 | 3;
type Ctx = BaseAudioContext;
type To = AudioNode;

const hz = (n: number) => 440 * 2 ** ((n - 69) / 12);
/** Chance that is the same every time, so a sound never varies. */
const seeded = (s: number) => () => (s = (s * 16807) % 2147483647) / 2147483647;
const gain = (c: Ctx, to: To | AudioParam, v = 1) => { const g = c.createGain(); g.gain.value = v; g.connect(to as To); return g; };
const filter = (c: Ctx, to: To, type: BiquadFilterType, f: number, q = 0.7) => { const x = c.createBiquadFilter(); x.type = type; x.frequency.value = f; x.Q.value = q; x.connect(to); return x; };
const osc = (c: Ctx, to: To, type: OscillatorType, f: number, at: number, end: number, cents = 0) => { const o = c.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = cents; o.connect(to); o.start(at); o.stop(end); return o; };
/** Quick rise, then dying away like something struck. */
const strike = (c: Ctx, to: To, at: number, v: number, dur: number, rise = 0.003) => { const g = gain(c, to, 0); g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(v, at + rise); g.gain.exponentialRampToValueAtTime(0.0001, at + dur); return g; };
const noise = (c: Ctx, to: To, at: number, sec: number, seed: number) => {
  const b = c.createBuffer(1, Math.ceil(sec * c.sampleRate), c.sampleRate), d = b.getChannelData(0), r = seeded(seed), s = c.createBufferSource();
  for (let i = 0; i < d.length; i++) d[i] = r() * 2 - 1;
  s.buffer = b;
  s.connect(to);
  s.start(at);
};

function bell(c: Ctx, to: To, n: number, at: number, v: number, dur: number) {
  for (const [k, a, d] of [[1, 1, 1], [2, 0.35, 0.6], [2.76, 0.22, 0.4], [5.4, 0.1, 0.18]] as const) osc(c, strike(c, to, at, v * a, dur * d), 'sine', hz(n) * k, at, at + dur);
}
function marimba(c: Ctx, to: To, n: number, at: number, v: number, dur: number) {
  osc(c, strike(c, to, at, v, dur), 'sine', hz(n), at, at + dur);
  osc(c, strike(c, to, at, v * 0.35, dur * 0.25), 'sine', hz(n) * 3.95, at, at + dur);
  osc(c, strike(c, to, at, v * 0.12, 0.03), 'sine', hz(n) * 9.2, at, at + 0.05);
}
function harp(c: Ctx, to: To, n: number, at: number, v: number, dur: number) {
  osc(c, strike(c, to, at, v, dur), 'triangle', hz(n), at, at + dur);
  osc(c, strike(c, to, at, v * 0.25, dur * 0.4), 'sine', hz(n) * 2, at, at + dur, 4);
}
/** Three players, never quite in tune; the tone opens up as they blow harder and trembles once it is held. */
function brass(c: Ctx, to: To, n: number, at: number, dur: number, v: number) {
  const f = hz(n), lp = filter(c, to, 'lowpass', f, 0.9), g = gain(c, lp, 0);
  lp.frequency.setValueAtTime(f * 1.2, at);
  lp.frequency.linearRampToValueAtTime(f * 7, at + 0.05);
  lp.frequency.exponentialRampToValueAtTime(f * 3.6, at + dur * 0.7);
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(v, at + 0.025);
  g.gain.linearRampToValueAtTime(v * 0.75, at + 0.12);
  g.gain.setValueAtTime(v * 0.75, at + dur * 0.8);
  g.gain.linearRampToValueAtTime(0, at + dur + 0.07);
  for (const cents of [-7, 0, 8]) {
    const o = osc(c, gain(c, g, 0.36), 'sawtooth', f, at, at + dur + 0.1, cents), depth = gain(c, o.detune, 0);
    depth.gain.setValueAtTime(0, at + 0.25);
    depth.gain.linearRampToValueAtTime(11, at + 0.6);
    osc(c, depth, 'sine', 5.4, at, at + dur + 0.1);
  }
}
function choir(c: Ctx, to: To, n: number, at: number, dur: number, v: number) {
  const g = gain(c, to, 0);
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(v, at + 0.22);
  g.gain.setValueAtTime(v, at + dur * 0.55);
  g.gain.linearRampToValueAtTime(0, at + dur);
  // What makes an "ah" of a buzz.
  for (const [f, q, a] of [[700, 5, 1], [1150, 7, 0.6], [2700, 8, 0.25]] as const) { const b = filter(c, gain(c, g, a), 'bandpass', f, q); for (const cents of [-12, 3, 11]) osc(c, b, 'sawtooth', hz(n), at, at + dur, cents); }
}
function drum(c: Ctx, to: To, at: number, v: number, f: number) {
  for (const [k, a, d] of [[1, 1, 0.6], [2, 0.55, 0.3], [3.1, 0.3, 0.16]] as const) osc(c, strike(c, to, at, v * a, d), 'sine', f * k * 1.5, at, at + d).frequency.exponentialRampToValueAtTime(f * k, at + 0.07);
  hiss(c, to, at, 0.06, 900, v * 0.4, 'lowpass');
}
function hiss(c: Ctx, to: To, at: number, dur: number, f: number, v: number, type: BiquadFilterType = 'highpass') { noise(c, filter(c, strike(c, to, at, v * 0.6, dur, 0.012), type, f), at, dur, 11 + f); }
function riser(c: Ctx, to: To, dur: number, v: number) {
  const g = gain(c, to, 0), b = filter(c, g, 'bandpass', 300, 2.5);
  b.frequency.setValueAtTime(300, 0);
  b.frequency.exponentialRampToValueAtTime(6500, dur);
  g.gain.setValueAtTime(0.0001, 0);
  g.gain.exponentialRampToValueAtTime(v, dur * 0.95);
  g.gain.linearRampToValueAtTime(0, dur);
  noise(c, b, 0, dur, 5);
}
function coins(c: Ctx, to: To, from: number, until: number, count: number, seed: number, v: number) {
  const r = seeded(seed);
  for (let i = 0; i < count; i++) {
    const at = from + (until - from) * (i / count) ** 0.8 + r() * 0.03, f = 2300 + r() * 2600;
    for (const k of [1, 1.47, 2.09]) osc(c, strike(c, to, at, (v * (0.5 + r() * 0.5)) / k, 0.16 + r() * 0.14), 'sine', f * k, at, at + 0.32);
  }
}

/** `peak` is the loudness, `drive` rounds off the peaks, so that a drum does not push the music behind it into the background. */
const SOUNDS: Record<Tier, { sec: number; room: number; peak: number; drive: number; make: (c: Ctx, o: To) => void }> = {
  // Heard hundreds of times, so short and quiet.
  1: { sec: 0.6, room: 0.1, peak: 0.38, drive: 0.5, make: (c, o) => { marimba(c, o, 79, 0, 0.55, 0.45); marimba(c, o, 86, 0.085, 0.6, 0.5); } },
  2: { sec: 1.9, room: 0.28, peak: 0.62, drive: 1.2, make: (c, o) => {
    [60, 64, 67, 71, 72, 76, 79, 83, 84].forEach((n, i) => harp(c, o, n, i * 0.045, 0.28 + i * 0.015, 1.1));
    [84, 88, 91, 96].forEach((n, i) => bell(c, o, n, 0.43 + i * 0.012, 0.3, 1.3));
    coins(c, o, 0.5, 1, 7, 31, 0.05);
  } },
  3: { sec: 4, room: 0.38, peak: 0.92, drive: 2.6, make: (c, o) => {
    riser(c, o, 0.6, 0.5);
    [57, 60, 64, 69].forEach((n, i) => harp(c, o, n, 0.2 + i * 0.09, 0.2, 0.6));
    drum(c, o, 0.62, 0.605, 82);
    drum(c, o, 0.64, 0.385, 123);
    hiss(c, o, 0.62, 1.5, 3800, 0.34);
    for (const n of [57, 64, 69, 73, 76]) choir(c, o, n, 0.62, 2.5, 0.3);
    for (const n of [45, 57, 64, 69]) brass(c, o, n, 0.62, 1.1, 0.2);
    brass(c, o, 81, 1.05, 0.95, 0.24);
    coins(c, o, 0.95, 2.7, 34, 77, 0.17);
    [93, 97, 100, 105].forEach((n, i) => bell(c, o, n, 1.1 + i * 0.11, 0.2, 1.5));
  } },
};

/** Plays the notes into memory once; from then on the sound costs next to nothing. */
export async function render(tier: Tier, rate: number): Promise<AudioBuffer> {
  const { sec, room, peak, drive, make } = SOUNDS[tier];
  const c = new OfflineAudioContext(2, Math.ceil(sec * rate), rate), out = gain(c, c.destination), hall = c.createConvolver();
  const echo = c.createBuffer(2, Math.round(rate * 1.4), rate);
  for (const ch of [0, 1]) { const d = echo.getChannelData(ch), r = seeded(91 + ch); for (let i = 0; i < d.length; i++) d[i] = (r() * 2 - 1) * Math.exp((-5.5 * i) / d.length); }
  hall.buffer = echo;
  out.connect(hall);
  hall.connect(gain(c, c.destination, room));
  make(c, out);
  const b = await c.startRendering(), sides = [b.getChannelData(0), b.getChannelData(1)];
  let top = 0;
  for (const d of sides) for (let i = 0; i < d.length; i++) top = Math.max(top, Math.abs(d[i]!));
  const k = drive / (top || 1), full = peak / Math.tanh(drive), end = Math.round(rate * Math.min(0.35, sec * 0.25));
  for (const d of sides) for (let i = 0; i < d.length; i++) d[i] = Math.tanh(d[i]! * k) * full * Math.min(1, (d.length - i) / end);
  return b;
}
