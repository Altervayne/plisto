/*
 * The blade of Squeegee and the paint layer it drags on. A pull lays a band of two colours, full where the blade is
 * loaded and broken where it runs dry, so the pulls under it show through. The paint is laid in strips of a fixed
 * width as the blade travels, so what a pull lays follows its length and travel, never the time it takes. The
 * resting canvas lays the same strips through `stripRaster`, a few pulls a frame.
 *
 * A pull covers at most `PULL_AREA` of the stage: a heavier beat takes a longer blade, and a long blade travels less
 * far.
 */

// -- Local Imports --
import { createLattice } from "./lattice";
import { createStripRaster } from "./stripRaster";
import { box, clamp, css, mix, rng, roundPath, seedOf, shade, surface } from "../shared/paint";

// -- Type Imports --
import type { Frame } from "../kit";
import type { StripRaster } from "./stripRaster";
import type { MockStage } from "../shared/mockStage";
import type { Ctx2D, PaintRect, Rgb, Scratch } from "../shared/paint";

// The most of the stage one beat pull may cover.
export const PULL_AREA = 0.18;
// The width of one strip of the blade, in CSS px.
const TRACK = 1.7;
// The longest step the blade lays in one go, in CSS px.
const STRIDE = 3;
// The scene's own seed.
const SQUEEGEE_SEED = 61;
// Pulls laid before the first frame, the first few broad.
const REST_PULLS = 15;

/**
 * `beat` a pull per beat; `scrape` short and narrow; `slow` a beat pull at a third of the pace; `rest` the broad
 * pulls of the resting canvas.
 */
export type PullKind = "beat" | "scrape" | "slow" | "rest";

export interface Pull {
  across: boolean;
  // Where the blade starts across its travel, and its length.
  cross0: number;
  len: number;
  x: number;
  from: number;
  end: number;
  dir: number;
  A: Rgb;
  B: Rgb;
  load: number;
  speed: number;
  seed: number;
  tilt: number;
  fresh: boolean;
}

export interface Blade {
  paint: OffscreenCanvas | null;
  pulls: Pull[];
  // Starts a new part-made picture: a fresh layer, reseeded, `resting` pulls waiting to be laid.
  restart: (st: MockStage, f: Pick<Frame, "trackSeq" | "still">, resting?: number) => void;
  // Lays the waiting pulls until `budget` ms have gone, at least a part of one. True once none is left.
  lay: (rects: readonly PaintRect[], budget: number) => boolean;
  // A new pull. `w` is its weight 0..1, `loud` the paint on the blade, `lean` picks the colours, 0 bass .. 1 highs.
  start: (w: number, loud: number, lean: number, kind: PullKind) => Pull;
  // Drags every pull on by dt and drops the ones whose blade has lifted.
  drag: (dt: number) => void;
  // Clears the paint off the words and the controls.
  tape: (rects: readonly PaintRect[]) => void;
}

/** Turns a context to the slight angle a pull's blade is held at, about the stage's centre. */
export function tiltTo(g: Ctx2D, p: Pull, W: number, H: number) {
  g.translate(W / 2, H / 2);
  g.rotate(p.tilt);
  g.translate(-W / 2, -H / 2);
}

export function createBlade(scratch: Scratch): Blade {
  let px: Ctx2D | null = null;
  let W = 1;
  let H = 1;
  let r = rng(SQUEEGEE_SEED);
  let tubes: Rgb[] = [];
  let dark = false;
  let count = 0;
  let ratio = 1;
  let waiting: Pull[] = [];
  const { noise, hash } = createLattice();
  const raster = createStripRaster(scratch);
  // A still rasters its paint on the CPU, as the GPU raster of tilted rects differs from run to run;
  // live frames keep the GPU, at about half the cost.
  let onCpu = false;
  const cpuScratch: Scratch = (w, h) => {
    const cv = scratch(w, h);
    cv.getContext("2d", { willReadFrequently: true });
    return cv;
  };

  const strip = (c: Ctx2D, p: Pull, m0: number, c0: number, m1: number, c1: number) => (p.across ? c.fillRect(m0, c0, m1, c1) : c.fillRect(c0, m0, c1, m1));

  /** Drags one pull on by dt, its strips into `into` when given. Returns false once the blade has lifted. */
  function pull(c: Ctx2D, p: Pull, dt: number, into?: StripRaster): boolean {
    const n = Math.max(2, Math.round(p.len / TRACK));
    const total = Math.abs(p.end - p.from);
    // The blade lands fast and slows as the paint under it runs out.
    let left = p.speed * dt * (1.5 - Math.abs(p.x - p.from) / total);
    if (p.fresh) {
      // Where the blade lands it leaves the bead it was loaded with.
      p.fresh = false;
      c.fillStyle = css(shade(p.A, -0.1));
      for (let j = 0; j < n; j++) if (noise(j * 0.05, p.seed + 9) < 0.6) strip(c, p, p.x - 2 - 3 * hash(j, 7), p.cross0 + j * TRACK, 4 + 5 * hash(j, 3), TRACK + 0.5);
    }
    while (left > 0) {
      const step = Math.min(STRIDE, left, Math.abs(p.end - p.x));
      if (step <= 0) break;
      const x0 = p.dir > 0 ? p.x : p.x - step;
      const xm = p.x + (p.dir * step) / 2;
      const done = Math.abs(xm - p.from) / total;
      // The blade runs dry toward the end of the pull.
      const th = p.load * (1.2 - 0.7 * done);
      for (let j = 0; j < n; j++) {
        const e = Math.min(j, n - 1 - j) / n;
        const edge = e < 0.004;
        const tooth = noise(xm * 0.005, j * 0.04 + p.seed) * 0.8 + noise(xm * 0.02, j * 0.6 + p.seed * 3) * 0.32;
        const wet = (th - tooth - Math.max(0, 0.1 - e) * 5 * noise(xm * 0.02, j * 0.2 + p.seed)) / 0.16;
        if (wet <= 0) continue;
        const k = clamp((noise(j * 0.028 + xm * 0.0012, p.seed * 5) - 0.3) * 2.4);
        const col = shade(mix(p.A, p.B, k * k * (3 - 2 * k)), (hash(j, p.seed | 0) - 0.5) * 0.16 - (edge ? 0.1 : 0));
        if (into) into.cell(p.cross0 + j * TRACK, TRACK + 0.5, [Math.round(col[0]), Math.round(col[1]), Math.round(col[2])], Math.min(1, wet * wet));
        else {
          c.fillStyle = css(col, Math.min(1, wet * wet));
          strip(c, p, x0, p.cross0 + j * TRACK, step + 0.6, TRACK + 0.5);
        }
      }
      into?.step(x0, step + 0.6);
      p.x += p.dir * step;
      left -= step;
      if (Math.abs(p.end - p.x) < 0.5) {
        // Where it lifts, what was left on the blade stays as a ridge.
        into?.draw(c);
        c.fillStyle = css(shade(mix(p.A, p.B, 0.5), -0.25), 0.8);
        for (let j = 0; j < n; j++) if (noise(j * 0.09, p.seed + 3) < 0.5) strip(c, p, p.x - 1.5 - 4 * hash(j, 5), p.cross0 + j * TRACK, 3 + 6 * hash(j, 9), TRACK + 0.5);
        return false;
      }
    }
    return true;
  }

  function dragOne(p: Pull, dt: number): boolean {
    const c = px;
    if (!c) return false;
    c.save();
    tiltTo(c, p, W, H);
    const on = pull(c, p, dt);
    c.restore();
    return on;
  }

  /** Lays the next part of the first waiting pull. True when that was the last of it and it is on the paint. */
  function rest(): boolean {
    const c = px;
    const p = waiting[0];
    if (!c || !p) return false;
    if (p.fresh) {
      const n = Math.max(2, Math.round(p.len / TRACK));
      raster.open(p.across, Math.min(p.from, p.end), Math.max(p.from, p.end) + 0.6, p.cross0, p.cross0 + n * TRACK + 0.5, ratio);
    }
    c.save();
    tiltTo(c, p, W, H);
    const on = pull(c, p, 0.05, raster);
    c.restore();
    if (!on) waiting.shift();
    return !on;
  }

  const B: Blade = {
    paint: null,
    pulls: [],
    restart(st, f, resting = REST_PULLS) {
      W = st.w;
      H = st.h;
      ratio = st.dpr;
      const [cv, c] = surface(f.still ? cpuScratch : scratch, W, H, st.dpr, f.still === onCpu ? B.paint : null);
      onCpu = f.still;
      B.paint = cv;
      px = c;
      dark = !st.light;
      tubes = box(st.palette);
      r = rng(seedOf(f.trackSeq, SQUEEGEE_SEED));
      B.pulls = [];
      count = 0;
      // A resting canvas: a first stack of pulls, broad ones underneath.
      waiting = [];
      for (let i = 0; i < resting; i++) {
        waiting.push(B.start(i < 5 ? 0.9 : 0.25 + 0.6 * r(), 0.3 + 0.5 * r(), r(), "rest"));
        B.pulls.pop();
      }
    },
    lay(rects, budget) {
      if (!waiting.length) return true;
      const until = performance.now() + budget;
      let landed = false;
      do landed = rest() || landed;
      while (waiting.length && performance.now() < until);
      if (landed) B.tape(rects);
      return !waiting.length;
    },
    start(w, loud, lean, kind) {
      const narrow = kind === "scrape";
      const across = narrow || r() < 0.86;
      const main = across ? W : H;
      const cross = across ? H : W;
      let len: number;
      let a: number;
      let b: number;
      if (kind === "rest") {
        len = cross * clamp(0.16 + 0.42 * w + 0.22 * r(), 0.16, 0.82);
        a = main * r() * 0.3;
        b = main * (0.68 + r() * 0.34);
      } else {
        len = narrow ? cross * (0.04 + 0.04 * r()) : cross * clamp(0.2 + 0.3 * w + 0.16 * r(), 0.2, 0.62);
        const travel = narrow ? main * (0.12 + 0.14 * r()) : Math.min(main * 0.6, (PULL_AREA * (0.5 + 0.5 * w) * main * cross) / len);
        a = r() * (main - travel);
        b = a + travel;
      }
      const back = r() < 0.5;
      const time = kind === "slow" ? 0.8 : narrow ? 0.16 : 0.26;
      const n = tubes.length;
      const i = Math.floor(clamp(lean + (r() - 0.5) * 0.5, 0, 0.999) * n);
      const veil: Rgb = dark ? [20, 18, 26] : [249, 247, 240];
      let A = tubes[(i + count) % n];
      let Bc = tubes[(i + count + 2 + ((r() * 3) | 0)) % n];
      if (count % 5 === 4 || narrow) Bc = veil;
      if (count % 11 === 10) A = veil;
      count++;
      const p: Pull = {
        across,
        cross0: r() * (cross - len),
        len,
        x: back ? b : a,
        end: back ? a : b,
        dir: back ? -1 : 1,
        from: back ? b : a,
        A,
        B: Bc,
        load: clamp(0.4 + 0.5 * loud + 0.15 * w),
        speed: Math.abs(b - a) / time,
        seed: r() * 90,
        tilt: (r() - 0.5) * 0.14,
        fresh: true,
      };
      B.pulls.push(p);
      return p;
    },
    drag(dt) {
      B.pulls = B.pulls.filter((p) => dragOne(p, dt));
    },
    tape(rects) {
      const c = px;
      if (!c) return;
      c.save();
      c.globalCompositeOperation = "destination-out";
      c.fillStyle = "#000";
      for (const k of rects) {
        if (k.kind !== "text" && k.kind !== "control") continue;
        roundPath(c, { x: k.x + 2, y: k.y + 2, w: k.w - 4, h: k.h - 4, kind: k.kind }, 4);
        c.fill();
      }
      c.restore();
    },
  };

  return B;
}
