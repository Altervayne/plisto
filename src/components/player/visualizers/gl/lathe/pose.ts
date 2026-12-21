/*
 * Where the cutter head sits and which way the carriage runs: the pose whose footprint covers the fewest working
 * parts, searched over the stage at a few scales and sixteen headings. The disc's centre lies far back along the
 * carriage, so the grooves curve tighter as the cut walks in. Found once per stage geometry.
 */

// -- Local Imports --
import { analogFrame, blocked, inside } from "../shared/analog";
import { TAU } from "../shared/lines";

// -- Type Imports --
import type { AnalogFrame } from "../shared/analog";
import type { MockStage } from "../shared/mockStage";
import type { VisRect } from "../../../../../visRuntime/protocol";

export interface LathePose {
  // The stylus on the stage, the carriage's heading (outward along +u) and the drawing scale.
  px: number;
  py: number;
  th: number;
  s: number;
  // The way the disc's surface slides away from the stylus along the groove: +1 toward larger angles, -1 toward smaller.
  wd: 1 | -1;
}

export interface LatheDisc {
  R: number;
  // The radius the stylus cuts at, and the disc's centre.
  rc: number;
  cx: number;
  cy: number;
}

/**
 * True when a centered cover has its words right beside it, as a small tile in the stage's corner does. The tile
 * then joins its words as one stop, the way the corner place joins them.
 */
function tileBesideWords(g: MockStage["geo"]): boolean {
  const t = g.tile;
  return g.place !== "corner" && g.hush.some((r) => r[0] > t[0] && r[0] - (t[0] + t[2]) < 48 && r[1] < t[1] + t[3] && r[1] + r[3] > t[1]);
}

/** The rects the head keeps off, padded by 8. */
export function latheStops(st: MockStage): VisRect[] {
  return blocked(tileBesideWords(st.geo) ? { ...st, geo: { ...st.geo, place: "corner" } } : st, 8);
}

export function findPose(st: MockStage, F: AnalogFrame = analogFrame(st), W: AnalogFrame = F): LathePose {
  const block = latheStops(st);
  const s0 = Math.min(F.w, F.floor) / 720;
  let best: LathePose = { px: F.x0 + F.w * 0.3, py: F.floor * 0.5, th: 0, s: s0, wd: 1 };
  let bestN = Infinity;
  for (const s of [s0, s0 * 0.8, s0 * 0.64, s0 * 0.52, s0 * 0.44]) {
    for (let gx = 0.12; gx <= 0.88; gx += 0.04) {
      for (let gy = 0.14; gy <= 0.86; gy += 0.04) {
        const px = F.x0 + F.w * gx;
        const py = F.floor * gy;
        // Keep the stylus off-centre so the disc reads as a slice, not a whole record.
        const base = Math.abs(gx - 0.5) * 4 + (1 - s / s0) * 30;
        for (let a = 0; a < 16; a++) {
          const th = (a / 16) * TAU;
          const ux = Math.cos(th);
          const uy = Math.sin(th);
          let n = base;
          // The head and carriage run outward along +u; the microscope swings in at +v. The nose, stylus and
          // microscope stay clear and on stage; the far end of the carriage weighs less.
          for (let d = -60; d <= 300 && n < bestN; d += 20) {
            for (let w = -120; w <= 150; w += 30) {
              const x = px + (ux * d - uy * w) * s;
              const y = py + (uy * d + ux * w) * s;
              if (inside(x, y, block)) n += d < 150 ? 4 : 0.6;
              else if (x < W.x0 + 36 || x > W.x1 - 36 || y < 10 || y > F.floor - 30) n += d < 150 ? 14 : 2;
            }
          }
          if (n < bestN) {
            bestN = n;
            best = { px, py, th, s, wd: 1 };
          }
        }
      }
    }
  }
  best.wd = wakeSide(best, block, W);
  return best;
}

/** The side of the stylus, along the groove, with the longer clear run: the wake leaves that way. */
function wakeSide(P: LathePose, block: readonly VisRect[], W: AnalogFrame): 1 | -1 {
  const run = (sign: number) => {
    // The groove's tangent at the stylus runs along +v of the carriage's frame.
    const tx = -Math.sin(P.th) * sign;
    const ty = Math.cos(P.th) * sign;
    let d = 0;
    for (; d < 400; d += 10) {
      const x = P.px + tx * d * P.s;
      const y = P.py + ty * d * P.s;
      if (inside(x, y, block) || x < W.x0 || x > W.x1 || y < 0) break;
    }
    return d;
  };
  return run(1) >= run(-1) ? 1 : -1;
}

/** The disc under the stylus at track position `p`; `kick` pushes the head outward a hair. */
export function discAt(F: AnalogFrame, P: LathePose, p: number, kick: number): LatheDisc {
  const R = 2.4 * Math.max(F.w, F.floor);
  const rIn = R * 0.38;
  const rc = R - (R - rIn) * p - kick * 4 * P.s;
  return { R, rc, cx: P.px - Math.cos(P.th) * rc, cy: P.py - Math.sin(P.th) * rc };
}

/** The cut-history bucket at radius `r`: 0 at the rim, `n - 1` at the innermost radius the cut reaches. */
export function bucketAt(R: number, r: number, n: number): number {
  const k = Math.floor(((R - r) / (R * 0.62)) * n);
  return k < 0 ? 0 : k > n - 1 ? n - 1 : k;
}
