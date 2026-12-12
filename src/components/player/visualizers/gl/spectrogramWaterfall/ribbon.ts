/*
 * Draws the Spectrogram Waterfall: one ribbon of 48 strands that leaves the cover both ways along a slow S, wide and
 * short of rows toward the near corner, thin and packed with rows toward the far one. Each strand is as thick as its
 * band was loud when that row left the cover, bass down the spine and highs along the edges. A beat flicks the
 * cloth and the flick runs down both arms. Light on the dark ground, ink on the light one.
 */

// -- Local Imports --
import { BANDS, levelAt } from "./cloth";
import { mix, ramp, rgba } from "../shared/lines";
import { stageBox } from "../shared/rings";

// -- Type Imports --
import type { Cloth } from "./cloth";
import type { LineCtx } from "../shared/lines";
import type { MockRgb, MockStage } from "../shared/mockStage";

// Samples along an arm.
const NS = 150;

export interface Spans {
  px: Float32Array;
  py: Float32Array;
  nx: Float32Array;
  ny: Float32Array;
  wd: Float32Array;
  ln: Float32Array;
  age: Float32Array;
}

export const createSpans = (): Spans => {
  const a = () => new Float32Array(NS + 1);
  return { px: a(), py: a(), nx: a(), ny: a(), wd: a(), ln: a(), age: a() };
};

/** How many rows ago the cloth shows at the share `s` of an arm: `rows` at the far end, packed by `pow`. */
export const rowAge = (rows: number, pow: number, s: number, acc: number) => Math.max(0, rows * Math.pow(s, pow) + acc);

const bez = (p0: number, p1: number, p2: number, p3: number, t: number) => {
  const m = 1 - t;
  return m * m * m * p0 + 3 * m * m * t * p1 + 3 * m * t * t * p2 + t * t * t * p3;
};

interface Arm {
  end: [number, number];
  dir: number;
  wide: number;
  rows: number;
  pow: number;
}

/** The two arms: toward the viewer (wider, fewer rows a pixel) and away (thinner, rows packing closer). */
function arms(st: MockStage, by: number, S: number, w0: number): Arm[] {
  const F = stageBox(st);
  return [
    { end: [F.x0 - 60, Math.min(F.floor - 30 - w0 * 0.95, by + S * 0.62)], dir: -1, wide: 1.9, rows: 120, pow: 0.85 },
    { end: [F.x1 + 60, Math.max(42, by - S * 0.88)], dir: 1, wide: 0.26, rows: 300, pow: 1.4 },
  ];
}

/**
 * Draws the ribbon at the brightness of the eased level. `env` is the beat envelope, `t` the clock the wave and the
 * flicks run on. The beat spreads the cloth at the cover but the strands keep the thickness of the unspread lane,
 * so it adds no light.
 */
export function drawRibbon(c: LineCtx, st: MockStage, m: Cloth, sp: Spans, ink: readonly MockRgb[], level: number, env: number, t: number) {
  const { px, py, nx, ny, wd, ln, age } = sp;
  const dark = st.light === 0;
  const bright = 0.42 + 0.58 * level + 0.25 * st.light;
  const cv = st.geo.cover;
  const S = cv[2];
  const bx = cv[0] + S / 2;
  const by = cv[1] + cv[3] / 2;
  const w0 = S * 0.44;

  if (dark) c.globalCompositeOperation = "lighter";
  for (const arm of arms(st, by, S, w0)) {
    const tx = 0.9 * arm.dir;
    const ty = -0.44 * arm.dir;
    const ex = arm.end[0];
    const ey = arm.end[1];
    const x1 = bx + tx * S * 0.8;
    const y1 = by + ty * S * 0.8;
    const x2 = ex - (ex - bx) * 0.4;
    const y2 = ey;
    for (let j = 0; j <= NS; j++) {
      const s = j / NS;
      px[j] = bez(bx, x1, x2, ex, s);
      py[j] = bez(by, y1, y2, ey, s);
    }
    for (let j = 0; j <= NS; j++) {
      const a = Math.max(0, j - 1);
      const b = Math.min(NS, j + 1);
      const dx = px[b] - px[a];
      const dy = py[b] - py[a];
      const dl = Math.hypot(dx, dy) || 1;
      nx[j] = (-dy / dl) * arm.dir;
      ny[j] = (dx / dl) * arm.dir;
    }
    // The cloth: a slow wave that grows away from the cover, and the flicks of the last beats running down it.
    for (let j = 0; j <= NS; j++) {
      const s = j / NS;
      let off = Math.min(1, s * 3) * w0 * 0.1 * m.wave * Math.sin(s * 7 * arm.dir - t * 0.8);
      for (const bt of m.beats) {
        const q = (s - (t - bt.t) * 0.95) / 0.11;
        // The flick rises over a few frames, so the cloth at the cover never jumps on the beat's own frame.
        if (q > -4 && q < 4) off += bt.a * (1 - s * 0.6) * Math.exp(-q * q) * w0 * 0.1 * (1 - Math.exp(-(t - bt.t) / 0.04));
      }
      px[j] += nx[j] * off;
      py[j] += ny[j] * off;
      ln[j] = (w0 * (1 + (arm.wide - 1) * Math.pow(s, 0.8))) / (BANDS * 2);
      wd[j] = ln[j] * BANDS * 2 * (1 + 0.22 * env * Math.exp(-s / 0.1));
      age[j] = rowAge(arm.rows, arm.pow, s, m.acc);
    }
    const far = arm.dir > 0 ? 0.62 : 0.9;
    // One strand per band and side, bass on the spine: its thickness is that band's level when the row left.
    for (let i = 0; i < BANDS * 2; i++) {
      const band = i < BANDS ? BANDS - 1 - i : i - BANDS;
      const uc = (i + 0.5) / (BANDS * 2) - 0.5;
      const col = ramp([ink[0], ink[2], ink[1]], Math.pow(band / (BANDS - 1), 0.8));
      const grad = c.createLinearGradient(bx, by, ex, ey);
      grad.addColorStop(0, rgba(col, 0.95 * bright));
      grad.addColorStop(far, rgba(col, 0.6 * bright));
      grad.addColorStop(1, rgba(col, 0));
      c.beginPath();
      for (let pass = 0; pass < 2; pass++) {
        for (let q = 0; q <= NS; q++) {
          const j = pass ? NS - q : q;
          const half = ln[j] * (0.07 + 0.03 * st.light + 0.5 * levelAt(m, age[j], band)) * (pass ? -1 : 1);
          const o = uc * wd[j] + half;
          const x = px[j] + nx[j] * o;
          const y = py[j] + ny[j] * o;
          if (!pass && !q) c.moveTo(x, y);
          else c.lineTo(x, y);
        }
      }
      c.closePath();
      c.fillStyle = grad;
      c.fill();
    }
    // The selvedges: two thin lines that keep the ribbon's shape when the music is quiet.
    for (const side of [-0.52, 0.52]) {
      const grad = c.createLinearGradient(bx, by, ex, ey);
      grad.addColorStop(0, rgba(ink[1], 0.8 * bright));
      grad.addColorStop(far, rgba(ink[1], 0.45 * bright));
      grad.addColorStop(1, rgba(ink[1], 0));
      c.beginPath();
      for (let j = 0; j <= NS; j++) {
        const x = px[j] + nx[j] * wd[j] * side;
        const y = py[j] + ny[j] * wd[j] * side;
        if (j) c.lineTo(x, y);
        else c.moveTo(x, y);
      }
      c.lineWidth = 1.1;
      c.strokeStyle = grad;
      c.stroke();
    }
  }
  c.globalCompositeOperation = "source-over";
  if (st.geo.place === "corner") {
    // With no cover over it, the present shows as one bright thread across the ribbon.
    const w = (w0 * (1 + 0.2 * env)) / 2;
    c.beginPath();
    c.moveTo(bx - 0.44 * w, by - 0.9 * w);
    c.lineTo(bx + 0.44 * w, by + 0.9 * w);
    c.lineWidth = 2;
    c.lineCap = "round";
    c.strokeStyle = rgba(dark ? mix(ink[2], [255, 255, 255], 0.6) : ink[0], bright);
    c.stroke();
  }
}
