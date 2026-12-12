/*
 * The pourers of Drip: four hands crossing a canvas on long looping paths, their enamel stamped as discs on one
 * persistent paint layer. A line is thick where a hand is slow and thin where it is fast. Paint stops at the words,
 * the cover and the controls. Every few seconds the layers laid so far sink back a step, in small veils.
 */

// -- Local Imports --
import { TAU, box, clamp, css, gap, noise, rng, seedOf, shade, surface } from "../shared/paint";

// -- Type Imports --
import type { Frame } from "../kit";
import type { MockStage } from "../shared/mockStage";
import type { Ctx2D, PaintRect, Rgb, Scratch } from "../shared/paint";
import type { VisualSignal } from "../../../../../state/player/visualSignal";

/** What the pourers read from a frame. */
export interface PourSignal {
  swell: number;
  bass: number;
  mid: number;
  high: number;
  beat: number;
  beatWeight: number;
  highHit: number;
}

// The layers sink back a fifth every SINK seconds, in STEPS small veils so the web never dims in one frame.
export const SINK = 16;
export const STEPS = 8;
const VEIL = 1 - Math.pow(0.8, 1 / STEPS);
// Seconds between one veil and the next.
const VEIL_GAP = 0.25;
// The scene's own seed.
const SEED = 31;
// Steps of a resting picture laid at a restart, and the step they run at.
const REST_STEPS = 520;
const REST_DT = 1 / 30;

/**
 * The signal the pourers follow. Under Calm the pours keep an even width from the loudness and the swell, the bands
 * and the beat are not read, so the frames do not depend on them.
 */
export function pourFor(s: Pick<VisualSignal, "drive" | "swell" | "loudness" | "bass" | "mid" | "high" | "beat" | "beatWeight" | "highHit">): PourSignal {
  if (s.drive > 0) return s;
  return {
    swell: s.swell,
    bass: 0.3 + 0.3 * s.loudness,
    mid: 0.25 + 0.25 * s.loudness,
    high: 0.2 + 0.2 * s.loudness,
    beat: 0,
    beatWeight: 0,
    highHit: 0,
  };
}

interface Pourer {
  base: number;
  v0: number;
  col: Rgb;
  f: number[];
  o: number[];
  ph: number;
  rad: number;
  run: number;
  at: [number, number];
  dir: number;
}

export interface Dripper {
  paint: OffscreenCanvas | null;
  // Starts a new part-made picture: a fresh layer, reseeded, a first pass of even pours and a few splats.
  restart: (st: MockStage, f: Pick<Frame, "cover" | "trackSeq">, rects: readonly PaintRect[]) => void;
  // Pours for dt on the signal, and sinks the layers when their time comes.
  step: (dt: number, s: PourSignal, rects: readonly PaintRect[]) => void;
}

export function createDripper(scratch: Scratch): Dripper {
  let px: Ctx2D | null = null;
  let r = rng(SEED);
  let rects: readonly PaintRect[] = [];
  let tubes: Rgb[] = [];
  let pour: Pourer[] = [];
  let ground: readonly number[] = [0, 0, 0];
  let W = 1;
  let H = 1;
  let dark = false;
  let beats = 0;
  let sink = 0;
  let sunk = 0;
  let whip = 0;

  const where = (p: Pourer, ph: number): [number, number] => [
    W * (0.5 + 0.56 * Math.sin(ph * p.f[0] + p.o[0]) * Math.cos(ph * p.f[1] * 0.31 + p.o[1]) + 0.1 * Math.sin(ph * 3.3 + p.o[2])),
    H * (0.5 + 0.56 * Math.cos(ph * p.f[2] + p.o[2]) * Math.sin(ph * p.f[3] * 0.27 + p.o[3]) + 0.1 * Math.cos(ph * 2.9 + p.o[0])),
  ];

  const open = (x: number, y: number, pad: number) => gap(rects, x, y, ["text", "tile", "control"]) > pad;

  /** One disc of enamel. Part 1 lays only its cast shadow, part 2 only the paint, so a run of discs reads as one line. */
  function blob(x: number, y: number, rad: number, col: string, gloss: boolean, part = 0) {
    const c = px;
    if (!c || !open(x, y, rad * 0.6 + 7)) return;
    if (part !== 2) {
      c.fillStyle = "rgba(0, 0, 0, 0.2)";
      c.beginPath();
      c.arc(x + 1.1, y + 1.7, rad, 0, TAU);
      c.fill();
    }
    if (part === 1) return;
    c.fillStyle = col;
    c.beginPath();
    c.arc(x, y, rad, 0, TAU);
    c.fill();
    if (gloss && rad > 2.6) {
      c.fillStyle = "rgba(255, 255, 255, 0.11)";
      c.beginPath();
      c.arc(x - rad * 0.34, y - rad * 0.34, rad * 0.24, 0, TAU);
      c.fill();
    }
  }

  /** Pours along the pourer's path for dt: discs stamped every pixel or so, their size set by load over speed. */
  function line(p: Pourer, speed: number, load: number, dt: number) {
    const a = where(p, p.ph);
    p.ph += speed * dt;
    const b = where(p, p.ph);
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const v = d / Math.max(dt, 1e-3);
    const rad = clamp((p.base * (0.35 + load)) / (1 + v / p.v0), 0.5, p.base * 1.5);
    p.rad += (rad - p.rad) * 0.35;
    const n = Math.max(1, Math.ceil(d / Math.max(0.9, p.rad * 0.5)));
    const col = css(p.col);
    p.run += d;
    for (let part = 1; part <= 2; part++) {
      for (let i = 1; i <= n; i++) {
        const k = i / n;
        const x = a[0] + (b[0] - a[0]) * k;
        const y = a[1] + (b[1] - a[1]) * k;
        const at = p.run - d * (1 - k);
        const wob = 0.35 + 1.5 * Math.pow(noise(at * 0.012, p.o[0]), 1.6) + 0.3 * noise(at * 0.09, p.o[1]);
        // A fast thin pour breaks into beads.
        if (v > p.v0 * 1.6 && noise(at * 0.06, p.o[2]) > 0.62) continue;
        const j = noise(at * 0.02, p.o[3]) - 0.5;
        const j2 = noise(at * 0.02, p.o[3] + 50) - 0.5;
        blob(x + j * 26, y + j2 * 26, p.rad * wob, col, true, part);
      }
    }
    p.at = b;
    p.dir = Math.atan2(b[1] - a[1], b[0] - a[0]);
  }

  function splat(x: number, y: number, dir: number, size: number, tone: Rgb) {
    const c = px;
    if (!c) return;
    const col = css(tone);
    if (open(x, y, size + 6)) {
      // The pool where the throw lands: one lobed shape, not a cluster of drops.
      const seed = r() * 50;
      const lobes = (ox: number, oy: number) => {
        c.beginPath();
        for (let i = 0; i <= 36; i++) {
          const a = (i / 36) * TAU;
          const q = size * (0.62 + 0.7 * noise((i % 36) * 0.55, seed) + 0.25 * noise((i % 36) * 1.9, seed + 4));
          if (i) c.lineTo(x + Math.cos(a) * q + ox, y + Math.sin(a) * q + oy);
          else c.moveTo(x + Math.cos(a) * q + ox, y + Math.sin(a) * q + oy);
        }
        c.fill();
      };
      c.fillStyle = "rgba(0, 0, 0, 0.22)";
      lobes(1.4, 2.2);
      c.fillStyle = col;
      lobes(0, 0);
      c.fillStyle = "rgba(255, 255, 255, 0.22)";
      c.beginPath();
      c.ellipse(x - size * 0.3, y - size * 0.34, size * 0.24, size * 0.12, -0.6, 0, TAU);
      c.fill();
    }
    const n = 9 + Math.round(size * 0.7);
    for (let i = 0; i < n; i++) {
      const a = dir + (r() - 0.5) * (r() < 0.25 ? 5 : 1.5);
      const far = size * (1.4 + 7 * r() * r());
      const rad = Math.max(0.7, size * 0.3 * (1 - far / (size * 9)) * (0.4 + r()));
      // A thrown drop lands stretched along its flight.
      const len = 1 + ((r() * 5) | 0);
      for (let k = 0; k < len; k++) blob(x + Math.cos(a) * (far + k * rad * 1.1), y + Math.sin(a) * (far + k * rad * 1.1), rad * (1 - k / (len + 0.6)), col, false);
    }
  }

  function tint(palette: MockStage["palette"]) {
    tubes = box(palette);
    const heavy: Rgb = dark ? [202, 206, 214] : [24, 22, 30];
    const fine: Rgb = dark ? [255, 252, 244] : shade(tubes[3], 0.1);
    const make = (base: number, v0: number, col: Rgb, seed: number): Pourer => {
      const q = rng(seed);
      return {
        base,
        v0,
        col,
        f: [0.7 + q() * 0.6, 0.6 + q() * 0.7, 0.75 + q() * 0.6, 0.5 + q() * 0.8],
        o: [q() * 9, q() * 9, q() * 9, q() * 9],
        ph: q() * 40,
        rad: 1,
        run: 0,
        at: [0, 0],
        dir: 0,
      };
    };
    pour = [make(11, 260, heavy, 2), make(5.2, 380, tubes[0], 5), make(4.4, 420, tubes[5], 8), make(2, 700, fine, 13)];
  }

  function recolour() {
    beats++;
    if (beats % 6 === 0) pour[1].col = tubes[(((beats / 6) * 3) % tubes.length) | 0];
    if (beats % 6 === 3) pour[2].col = tubes[(((beats / 6) * 5 + 2) % tubes.length) | 0];
  }

  const D: Dripper = {
    paint: null,
    restart(st, f, rs) {
      W = st.w;
      H = st.h;
      rects = rs;
      const [cv, c] = surface(scratch, W, H, st.dpr, D.paint);
      D.paint = cv;
      px = c;
      dark = !st.light;
      r = rng(seedOf(f.trackSeq, SEED));
      beats = 0;
      sink = 0;
      sunk = 0;
      whip = 0;
      ground = st.ground;
      tint(st.palette);
      // A resting picture: a first pass of even pours and a few thrown splats.
      const rest: PourSignal = { swell: 0.4, bass: 0.4, mid: 0.4, high: 0.35, beat: 0, beatWeight: 0, highHit: 0 };
      for (let i = 0; i < REST_STEPS; i++) {
        rest.beat = i % 34 === 20 ? 1 : 0;
        rest.beatWeight = rest.beat * 0.5;
        rest.highHit = i % 23 === 5 ? 1 : 0;
        rest.mid = 0.3 + 0.3 * noise(i * 0.03, 1);
        rest.high = 0.2 + 0.4 * noise(i * 0.05, 5);
        D.step(REST_DT, rest, rs);
      }
      whip = 0;
    },
    step(dt, s, rs) {
      rects = rs;
      line(pour[0], 0.2 + 0.5 * s.swell + whip * 2.4, 0.4 + s.bass, dt);
      line(pour[1], 0.3 + 1.5 * s.mid, 0.3 + s.mid, dt);
      line(pour[2], 0.26 + 1.3 * s.mid + 0.5 * s.high, 0.3 + s.mid, dt);
      line(pour[3], 0.5 + 2.6 * s.high, 0.3 + s.high, dt);
      whip *= Math.exp(-dt / 0.2);
      if (s.beat > 0) {
        const w = clamp(s.beatWeight + s.beat * 0.25, 0.2, 1.4);
        recolour();
        splat(pour[0].at[0], pour[0].at[1], pour[0].dir, 5 + 13 * w, pour[1 + (beats % 2)].col);
        whip = w;
      }
      if (s.highHit > 0.45) {
        const p = pour[3];
        const col = css(p.col);
        for (let i = 0; i < 8; i++) blob(p.at[0] + (r() - 0.5) * 90, p.at[1] + (r() - 0.5) * 90, 0.6 + r() * 1.6, col, false);
      }
      sink += dt;
      if (px && sink > SINK + sunk * VEIL_GAP) {
        px.save();
        px.globalCompositeOperation = "source-atop";
        px.fillStyle = css(ground, VEIL);
        px.fillRect(0, 0, W, H);
        px.restore();
        if (++sunk === STEPS) {
          sunk = 0;
          sink -= SINK + (STEPS - 1) * VEIL_GAP;
        }
      }
    },
  };
  return D;
}
