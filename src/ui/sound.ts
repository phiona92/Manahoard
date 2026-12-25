import { usePrefs } from '../store.ts';
import { render } from './chimes.ts';
import type { Tier } from './chimes.ts';

/** Sounds, because iPhones cannot vibrate for a web page. */
let audio: AudioContext | null = null;
let ready: Partial<Record<Tier, AudioBuffer>> | null = null;
let playing: { source: AudioBufferSourceNode; volume: GainNode } | null = null;

/** Opens the audio output. Browsers only allow that while the user taps something. */
export function wake() {
  if (!usePrefs.getState().scan.sound) return;
  try {
    audio ??= new AudioContext();
    void audio.resume().catch(() => undefined);
    if (!ready) void prepare(ready = {}, audio.sampleRate);
  } catch { /* no sound then */ }
}
/** One after the other, the most frequent first. Until its sound is there, a card gets the plain tone. */
async function prepare(into: Partial<Record<Tier, AudioBuffer>>, rate: number) {
  for (const tier of [1, 2, 3] as const) try { into[tier] = await render(tier, rate); } catch { /* the plain tone has to do */ }
}
/** An open audio output draws power even in silence. A sound cut short must not go on once it opens again. */
export function hush() {
  playing?.source.stop();
  playing = null;
  void audio?.suspend().catch(() => undefined);
}

export function chime(tier: Tier) {
  if (!audio || audio.state !== 'running') return;
  const buffer = ready?.[tier];
  if (!buffer) return beep(1320);
  fade();
  const source = audio.createBufferSource(), volume = audio.createGain(), mine = { source, volume };
  source.buffer = buffer;
  source.connect(volume).connect(audio.destination);
  source.onended = () => { if (playing === mine) playing = null; };
  source.start();
  playing = mine;
}
/** The next card does not wait for the last one's fanfare. */
function fade() {
  if (!playing || !audio) return;
  const at = audio.currentTime;
  playing.volume.gain.setValueAtTime(1, at);
  playing.volume.gain.linearRampToValueAtTime(0, at + 0.12);
  playing.source.stop(at + 0.13);
  playing = null;
}
/** The low tone asks something, see `repeat` in steady.ts. */
export function beep(hz = 660) {
  if (!audio || audio.state !== 'running') return;
  fade();
  const o = audio.createOscillator(), g = audio.createGain(), at = audio.currentTime;
  o.frequency.value = hz;
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(0.16, at + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, at + 0.13);
  o.connect(g).connect(audio.destination);
  o.start(at);
  o.stop(at + 0.14);
}
