/*
 * A 36-bar test song at 120 bpm whose intensity rises the way the blow curve was tuned against: a sparse intro, a
 * build whose beats stay light, a loud drop of full-weight kicks, and a breakdown. A simplified signal follower turns
 * it into the fields Shatter reads, at Balanced (gain 1). Test only.
 */

// -- Type Imports --
import type { VisualSignal } from "../../../../../state/player/visualSignal";

const BANDS = 24;
const FEED_HZ = 30;
const STEP = 60 / 120 / 4;
const BAR = STEP * 16;
const ATTACK = 0.5;
const DECAY = 0.15;
const BEAT_MIN_GAP = 0.3;
const BEAT_MAX_PER_SEC = 3;
const LOUD_SCALE = 0.65;
const SURGE_STEP = 0.08;
const MOTION_MEAN_TAU = 1.5;
const MOTION_GATE = 0.75;
const MOTION_CONTRAST = 2.5;
const MOTION_ATTACK = 0.05;
const RELEASE = 0.4;

const SONG: [string, number][] = [
  ["intro", 8],
  ["build", 8],
  ["drop", 12],
  ["breakdown", 8],
];
const SONG_BARS = SONG.reduce((a, [, n]) => a + n, 0);

function hash(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function vnoise(x: number): number {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  return hash(i) * (1 - u) + hash(i + 1) * u;
}

const bump = (center: number, width: number, gain = 1) =>
  Float32Array.from({ length: BANDS }, (_, i) => gain * Math.exp(-((i - center) ** 2) / (2 * width * width)));

const KICK = bump(1.2, 1.6);
const KICK_CLICK = bump(11, 2.5, 0.3);
const SNARE = bump(12.5, 3.5, 0.9);
const SNARE_AIR = bump(19, 3, 0.5);
const HAT = bump(21.5, 1.8, 0.8);
const CHORDS = [
  [7, 10, 13],
  [6, 9, 14],
  [8, 11, 15],
  [5, 10, 12],
];
const BASS_NOTES = [2.4, 3.6, 2.0, 4.2];

function songAt(bar: number): { name: string; at: number; len: number } {
  let b = bar % SONG_BARS;
  for (const [name, n] of SONG) {
    if (b < n) return { name, at: b, len: n };
    b -= n;
  }
  return { name: "intro", at: 0, len: SONG[0][1] };
}

/** Velocity of an instrument's hit on a sixteenth (kick, snare, hat, bass), 0 for none. */
function hit(inst: number, bar: number, step: number): number {
  const { name, at, len } = songAt(bar);
  const r = hash(bar * 31 + step * 7 + inst * 3);
  const last = at === len - 1;
  if (inst === 0) {
    if (name === "intro") return at >= 4 && step === 0 ? 0.45 : 0;
    if (name === "build") return last ? 0 : step % 4 === 0 ? 0.5 + (0.4 * at) / len : 0;
    if (name === "drop") {
      if (step % 4 === 0) return 0.9 + 0.1 * r;
      if (at % 4 === 3 && (step === 10 || step === 13 || step === 15)) return 0.75;
      return step === 14 && hash(bar * 13) > 0.5 ? 0.6 : 0;
    }
    return 0;
  }
  if (inst === 1) {
    if (name === "build") {
      const every = at < 4 ? 8 : at < 6 ? 4 : at < 7 ? 2 : 1;
      return (step + 4) % every === 0 ? 0.35 + (0.5 * (at + step / 16)) / len : 0;
    }
    if (name === "drop") return step === 4 || step === 12 ? 0.85 + 0.15 * r : 0;
    if (name === "breakdown") return at % 2 === 1 && step === 12 ? 0.3 : 0;
    return 0;
  }
  if (inst === 2) {
    if (name === "intro") return step % 4 === 2 ? 0.22 : 0;
    if (name === "build") return step % 2 === 0 ? 0.25 + (0.25 * at) / len + (step % 4 === 2 ? 0.15 : 0) : 0;
    if (name === "drop") return 0.32 + (step % 4 === 2 ? 0.4 : 0) + 0.15 * r;
    return step % 8 === 4 ? 0.2 : 0;
  }
  if (name === "drop") return step % 4 === 2 || step === 7 || step === 15 ? 0.85 : 0;
  if (name === "build") return at >= 4 && step % 4 === 2 ? 0.45 : 0;
  return step === 0 ? 0.5 : 0;
}

function shape(bar: number, inBar: number) {
  const { name, at, len } = songAt(bar);
  const prog = (at + inBar) / len;
  if (name === "intro") return { pad: 0.5, loud: 0.55, sweep: -1, lead: 0 };
  if (name === "build") return { pad: 0.45, loud: at === len - 1 ? 0.28 : 0.34 + 0.14 * prog, sweep: prog, lead: 0.3 * prog };
  if (name === "drop") return { pad: 0.42, loud: 1.25, sweep: -1, lead: 1 };
  return { pad: 0.75, loud: 0.55, sweep: -1, lead: 0 };
}

/** The latest hit at or before t, decaying at `rate`. */
function envelope(inst: number, t: number, rate: number): number {
  const now = Math.floor(t / STEP);
  for (let k = 0; k < 16; k++) {
    const s = now - k;
    if (s < 0) break;
    const vel = hit(inst, Math.floor(s / 16), s % 16);
    if (vel > 0) return vel * Math.exp(-(t - s * STEP) * rate);
  }
  return 0;
}

function synth(t: number, out: Float32Array) {
  const bar = Math.floor(t / BAR);
  const inBar = (t / BAR) % 1;
  const kick = envelope(0, t, 7);
  const snare = envelope(1, t, 9);
  const hat = envelope(2, t, 28);
  const bass = envelope(3, t, 3.5);
  const chord = CHORDS[bar % 4];
  const note = BASS_NOTES[bar % 4];
  const sh = shape(bar, inBar);
  const pad = sh.pad * (0.85 + 0.15 * Math.sin(t * 1.7));
  const sweep = Math.max(0, sh.sweep);
  const stab = sh.lead > 0 ? sh.lead * Math.exp(-((t / (STEP * 2)) % 1) * 4) : 0;
  const stabNote = 9 + (bar % 4) * 1.5;
  for (let i = 0; i < BANDS; i++) {
    let p = (kick * KICK[i]) ** 2 + (kick * KICK_CLICK[i]) ** 2 + (snare * SNARE[i]) ** 2 + (snare * SNARE_AIR[i]) ** 2 + (hat * HAT[i]) ** 2;
    const bp = bass * 0.75 * Math.exp(-((i - note) ** 2) / 2.2);
    let chordP = 0;
    for (const c of chord) chordP += Math.exp(-((i - c) ** 2) / 2.6);
    p += bp * bp + (pad * 0.45 * chordP) ** 2;
    if (stab > 0) p += (stab * 0.55 * Math.exp(-((i - stabNote) ** 2) / 3)) ** 2;
    if (sh.sweep >= 0) p += ((0.2 + 0.5 * sweep) * Math.exp(-((i - (4 + 18 * sweep)) ** 2) / 5)) ** 2;
    const x = Math.sqrt(p) * sh.loud + 0.05 * vnoise(t * 3 + i * 1.7) * (1 - i / 40);
    out[i] = Math.min(1, 1 - Math.exp(-x * 1.7));
  }
}

const ease = (prev: number, target: number, dt: number, tau: number) => prev + (target - prev) * (1 - Math.exp(-dt / tau));
const unit = (x: number) => Math.min(1, Math.max(0, x));

/** The song from its start; each step returns the signal fields a Brutalist follower reads. */
export function createBlowSong() {
  const raw = new Float32Array(BANDS);
  const prev = new Float32Array(BANDS);
  const sig = {
    bands: new Float32Array(BANDS),
    bass: 0,
    mid: 0,
    high: 0,
    loudness: 0.3,
    beat: 0,
    beatWeight: 0,
    bassHit: 0,
    surge: 0,
    cut: 0,
    drive: 1,
  };
  let clock = 0;
  let acc = 0;
  let rms = 0.2;
  let rmsRaw = 0;
  let fluxRaw = 0;
  let lastOnset = -1;
  let beatRaw = 0;
  let loudFast = 0.3;
  let loudSlow = 0.3;
  let lastSurge = -9;
  let lastCut = -9;
  let bwHold = 0;
  let bwValue = 0;
  let bassRaw = 0;
  let bassPrev = 0;
  let bassMean = 0;
  let bassEnv = 0;
  let hitRaw = 0;
  let hitEnv = 0;
  let recentRise = 0.05;
  const history: number[] = [];
  const fired: number[] = [];

  const admit = (now: number) => {
    if (fired.length && now - fired[fired.length - 1] < BEAT_MIN_GAP) return false;
    return fired.filter((t) => now - t < 1).length < BEAT_MAX_PER_SEC;
  };

  const feed = () => {
    prev.set(raw);
    synth(clock, raw);
    let flux = 0;
    let sq = 0;
    let lo = 0;
    for (let i = 0; i < BANDS; i++) {
      const d = raw[i] - prev[i];
      if (d > 0) flux += d * (i < 6 ? 1.6 : i < 14 ? 0.8 : 0.5);
      sq += raw[i] * raw[i];
      if (i < 5) lo += raw[i];
    }
    bassPrev = bassRaw;
    bassRaw = lo / 5;
    rmsRaw = Math.min(1, Math.sqrt(sq / BANDS) * 1.35);
    const rise = Math.max(0, bassRaw - bassPrev);
    recentRise = Math.max(0.05, recentRise * Math.exp(-1 / FEED_HZ / 3), rise);
    hitRaw = Math.max(hitRaw, rise / recentRise);
    fluxRaw = Math.min(1, flux / 2.2);
    const mean = history.length ? history.reduce((a, b) => a + b, 0) / history.length : 0;
    let strength = 0;
    if (clock - lastOnset > 0.18 && fluxRaw > mean * 1.4 + 0.06) strength = Math.min(1, 0.35 + (fluxRaw - mean) * 2.4);
    history.push(fluxRaw);
    if (history.length > FEED_HZ) history.shift();
    if (strength > 0) {
      lastOnset = clock;
      if (admit(clock)) {
        fired.push(clock);
        if (fired.length > BEAT_MAX_PER_SEC) fired.shift();
        beatRaw = strength;
      }
    }
  };

  return {
    step(dt: number): VisualSignal {
      clock += dt;
      acc += dt;
      while (acc >= 1 / FEED_HZ) {
        acc -= 1 / FEED_HZ;
        feed();
      }
      const b = sig.bands;
      let lo = 0;
      let mi = 0;
      let hi = 0;
      for (let i = 0; i < BANDS; i++) {
        b[i] += (raw[i] - b[i]) * (raw[i] > b[i] ? ATTACK : DECAY);
        if (i < 5) lo += b[i];
        else if (i < 15) mi += b[i];
        else hi += b[i];
      }
      sig.bass = lo / 5;
      sig.mid = mi / 10;
      sig.high = hi / 9;
      rms += (rmsRaw - rms) * (rmsRaw > rms ? 0.35 : 0.08);
      const db = 20 * Math.log10(Math.max(1e-4, rms * LOUD_SCALE));
      sig.loudness = ease(sig.loudness, unit((db + 33) / 27), dt, 0.6);
      bassMean = ease(bassMean, bassRaw, dt, MOTION_MEAN_TAU);
      const rise = unit((bassRaw - bassMean * MOTION_GATE) * MOTION_CONTRAST);
      bassEnv = ease(bassEnv, rise, dt, rise > bassEnv ? MOTION_ATTACK : RELEASE);
      hitEnv = Math.max(hitRaw > 0.12 ? hitRaw : 0, hitEnv * Math.exp(-dt / 0.1));
      hitRaw = 0;
      sig.bassHit = hitEnv;
      sig.beat = beatRaw;
      if (beatRaw > 0) {
        bwHold = 0.15;
        bwValue = 0;
      }
      if (bwHold > 0) {
        bwHold -= dt;
        const share = 0.25 + 0.75 * unit(bassEnv * 1.3);
        bwValue = Math.max(bwValue, sig.beat * share * unit((sig.loudness - 0.2) / 0.25));
      } else bwValue = 0;
      sig.beatWeight = bwValue;
      beatRaw = 0;
      loudFast = ease(loudFast, sig.loudness, dt, 0.5);
      loudSlow = ease(loudSlow, sig.loudness, dt, 2.5);
      sig.surge = 0;
      sig.cut = 0;
      if (clock > 6) {
        const d = loudFast - loudSlow;
        if (d > SURGE_STEP && clock - lastSurge > 4) {
          lastSurge = clock;
          sig.surge = unit(d * 4);
        }
        if (d < -SURGE_STEP && clock - lastCut > 4) {
          lastCut = clock;
          sig.cut = unit(-d * 4);
        }
      }
      return sig as unknown as VisualSignal;
    },
  };
}
