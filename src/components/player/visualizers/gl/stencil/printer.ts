/*
 * The printer of Stencil: one persistent paint layer, the prints sprayed on it and the pass the can is working on. A
 * print is three passes: a colour block, the mid stencil, the key stencil. A pass is sprayed over three frames so it
 * reads as a stroke of the can; a strong beat also leaves a run of paint under the print. When the wall is full a
 * second coat starts over the first, in other colours.
 */

// -- Local Imports --
import { createStencilCut } from "./cut";
import { drawJoints, layoutPrints } from "./wall";
import { box, clamp, css, ease, gap, hash, rng, seedOf, shade, surface, TAU } from "../shared/paint";

// -- Type Imports --
import type { Frame } from "../kit";
import type { MockStage } from "../shared/mockStage";
import type { Ctx2D, PaintRect, Rgb, Scratch } from "../shared/paint";
import type { PrintCell } from "./wall";

// The scene's own seed.
const SEED = 23;
// Frames a pass takes to be laid.
const PASS_FRAMES = 3;

interface Pass {
  i: number;
  layer: number;
  left: number;
}

interface Run {
  x: number;
  y: number;
  left: number;
  w: number;
  col: Rgb;
  v: number;
}

export interface Printer {
  paint: OffscreenCanvas | null;
  joints: OffscreenCanvas | null;
  // Starts a new part-made picture: a fresh layer, reseeded, the first prints laid.
  restart: (st: MockStage, f: Pick<Frame, "cover" | "trackSeq">, rects: readonly PaintRect[]) => void;
  // Queues one pass of the can on the current print; a heavy beat may leave a run.
  next: (weight: number) => void;
  // Paces an idle pass: true once every 1.1 s of `dt`.
  idle: (dt: number) => boolean;
  // Lays the queued passes, a spatter on a high hit and the runs, then eases the mist.
  step: (rects: readonly PaintRect[], dt: number, spatter: boolean, swell: number) => void;
  // The mist under the can, working across the print that is being sprayed.
  mist: (c: Ctx2D, t: number) => void;
}

export function createPrinter(scratch: Scratch): Printer {
  const cut = createStencilCut(scratch);
  let px: Ctx2D | null = null;
  let r = rng(SEED);
  let src: ImageBitmap | null | undefined;
  let tubes: Rgb[] = [];
  let cells: PrintCell[] = [];
  let S = 150;
  let at = 0;
  let pass = 0;
  let coat = 0;
  let queue: Pass[] = [];
  let runs: Run[] = [];
  let wait = 0;
  let fog = 0;
  let dark = false;

  const colours = (i: number): Rgb[] => {
    const n = tubes.length;
    const a = tubes[(i * 3 + coat * 2) % n];
    const b = tubes[(i * 3 + 3 + coat * 5) % n];
    const k = tubes[(i * 3 + 5) % n];
    return dark ? [a, shade(b, 0.3), [16, 14, 22]] : [a, shade(b, -0.12), shade(k, -0.74)];
  };

  /** One pass of the can over a print. `layer` 0 is the block, 1 the mid stencil, 2 the key; `strength` is the paint laid. */
  function spray(c: Ctx2D, cell: PrintCell, i: number, layer: number, strength: number) {
    const col = colours(i)[layer];
    c.save();
    c.translate(cell.x + S / 2, cell.y + S / 2);
    c.rotate(cell.rot + (layer ? (hash(i, layer) - 0.5) * 0.03 : 0));
    const ox = layer ? (hash(i * 3, layer) - 0.5) * 9 : 0;
    const oy = layer ? (hash(i * 5, layer) - 0.5) * 9 : 0;
    c.globalAlpha = strength;
    if (layer === 0) {
      c.fillStyle = css(col);
      c.filter = "blur(11px)";
      c.globalAlpha = strength * (dark ? 0.3 : 0.15);
      c.fillRect(-S / 2 - 7, -S / 2 - 7, S + 14, S + 14);
      c.filter = "blur(1.1px)";
      c.globalAlpha = strength;
      c.fillRect(-S / 2, -S / 2, S, S);
    } else {
      const t = cut.tint(layer, col);
      c.filter = "blur(5px)";
      c.globalAlpha = strength * 0.25;
      c.drawImage(t, -S / 2 + ox, -S / 2 + oy, S, S);
      c.filter = "blur(0.6px)";
      c.globalAlpha = strength;
      c.drawImage(t, -S / 2 + ox, -S / 2 + oy, S, S);
    }
    c.filter = "none";
    c.globalAlpha = 0.7 * strength;
    c.fillStyle = css(col);
    for (let k = 0; k < 16; k++) {
      const a = r() * TAU;
      const d = S * (0.5 + r() * r() * 0.35);
      c.beginPath();
      c.arc(Math.cos(a) * d * 1.1, Math.sin(a) * d * 1.1, 0.5 + r() * 1.3, 0, TAU);
      c.fill();
    }
    c.restore();
  }

  function leaveRun(cell: PrintCell, i: number, layer: number, weight: number) {
    runs.push({ x: cell.x + S * (0.15 + r() * 0.7), y: cell.y + S * (0.75 + r() * 0.24), left: 26 + 80 * weight * r(), w: 1.6 + 1.6 * r(), col: colours(i)[layer], v: 70 });
  }

  const P: Printer = {
    paint: null,
    joints: null,
    restart(st, f, rects) {
      const [cv, c] = surface(scratch, st.w, st.h, st.dpr, P.paint);
      P.paint = cv;
      px = c;
      // With no pixels the cut comes from the colours, which may have changed.
      if (src !== f.cover || !f.cover) {
        cut.read(f.cover, st.palette);
        src = f.cover;
      }
      tubes = box(st.palette);
      dark = !st.light;
      r = rng(seedOf(f.trackSeq, SEED));
      wait = 0;
      P.joints = drawJoints(scratch, st, P.joints);
      ({ size: S, cells } = layoutPrints(st, rects, r));
      at = 0;
      pass = 0;
      coat = 0;
      queue = [];
      runs = [];
      const done = Math.round(cells.length * 0.42);
      for (let i = 0; i < done; i++) for (let l = 0; l < 3; l++) spray(c, cells[i], i, l, 0.94);
      at = done;
    },
    next(weight) {
      if (!cells.length) return;
      if (at >= cells.length) {
        at = 0;
        coat++;
      }
      queue.push({ i: at, layer: pass, left: PASS_FRAMES });
      if (weight > 0.62 && pass > 0) leaveRun(cells[at], at, pass, weight);
      pass++;
      if (pass > 2) {
        pass = 0;
        at++;
      }
    },
    idle(dt) {
      wait += dt;
      if (wait <= 1.1) return false;
      wait = 0;
      return true;
    },
    step(rects, dt, spatter, swell) {
      const c = px;
      if (!c) return;
      for (const q of queue) {
        if (q.left > 0) {
          spray(c, cells[q.i], q.i, q.layer, 0.5);
          q.left--;
        }
      }
      queue = queue.filter((q) => q.left > 0);
      if (spatter && cells.length) {
        const cell = cells[Math.min(at, cells.length - 1)];
        c.fillStyle = css(colours(at)[Math.min(2, pass)], 0.8);
        for (let i = 0; i < 7; i++) {
          const a = r() * TAU;
          const d = S * (0.35 + r() * 0.5);
          c.beginPath();
          c.arc(cell.x + S / 2 + Math.cos(a) * d, cell.y + S / 2 + Math.sin(a) * d, 0.6 + r() * 1.5, 0, TAU);
          c.fill();
        }
      }
      for (const d of runs) {
        let step = Math.min(d.left, d.v * dt);
        // A run stops at the words and the controls.
        if (gap(rects, d.x, d.y + step + 3, ["text", "control"]) < 0) {
          step = 0;
          d.left = 0;
        }
        c.strokeStyle = css(d.col, 0.92);
        c.lineWidth = d.w;
        c.lineCap = "round";
        c.beginPath();
        c.moveTo(d.x, d.y);
        c.lineTo(d.x + (r() - 0.5) * 0.4, d.y + step);
        c.stroke();
        d.y += step;
        d.left -= step;
        d.v = Math.max(9, d.v * Math.exp(-dt / 1.4));
        if (d.left <= 0) {
          c.fillStyle = css(d.col);
          c.beginPath();
          c.arc(d.x, d.y, d.w * 0.95, 0, TAU);
          c.fill();
        }
      }
      runs = runs.filter((d) => d.left > 0);
      fog += (clamp(0.25 + swell) - fog) * ease(dt, 0.25);
    },
    mist(c, t) {
      if (!cells.length) return;
      const cell = cells[Math.min(at, cells.length - 1)];
      const col = colours(at)[Math.min(2, pass)];
      const mx = cell.x + S * (0.5 + 0.38 * Math.sin(t * 5.1));
      const my = cell.y + S * (0.5 + 0.38 * Math.sin(t * 1.7 + 1));
      const rad = 16 + 34 * fog;
      const g = c.createRadialGradient(mx, my, 0, mx, my, rad);
      g.addColorStop(0, css(col, 0.5));
      g.addColorStop(1, css(col, 0));
      c.fillStyle = g;
      c.fillRect(mx - rad, my - rad, rad * 2, rad * 2);
    },
  };

  return P;
}
