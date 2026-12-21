/*
 * Where the VU meter sits on the stage: the pivot under the seek bar, the scale radius and its sweep, and the badge
 * that carries the cover. A narrow stage shortens the sweep so the end figures stay on it. The badge goes where no
 * needle passes, below either end of the sweep; the largest free spot is the fallback.
 */

// -- Local Imports --
import { analogFrame, blocked, spots } from "../shared/analog";
import { clamp } from "../shared/lines";

// -- Type Imports --
import type { MockStage } from "../shared/mockStage";
import type { VisRect } from "../../../../../visRuntime/protocol";

/** Half the widest sweep: the scale spans a quarter turn. */
export const SWEEP = Math.PI / 4;
// The y of the scale's crown.
export const SCALE_TOP = 62;

/** The dB marks that carry a figure. */
export const MAJOR_DB: readonly number[] = [-20, -10, -7, -5, -3, -2, -1, 0, 1, 2, 3];

/** A dB value as a needle position 0..1. The scale is linear in voltage, so the top end spreads out. */
export const scalePos = (db: number) => (Math.pow(10, db / 20) - 0.1) / (Math.pow(10, 3 / 20) - 0.1);

export interface VuGeometry {
  px: number;
  py: number;
  scaleR: number;
  // Half the sweep the scale uses on this stage.
  sw: number;
  // The badge: its x, y and side, or null when the stage has no room for one.
  plate: [number, number, number] | null;
}

const meets = (a: VisRect, b: VisRect) => a[0] < b[0] + b[2] && a[0] + a[2] > b[0] && a[1] < b[1] + b[3] && a[1] + a[3] > b[1];

export function layVu(st: MockStage): VuGeometry {
  const F = analogFrame(st);
  const top = SCALE_TOP;
  let scaleR = (F.w * 0.5 - 34) / Math.sin(SWEEP);
  let py = top + scaleR;
  if (py < F.floor + 24) {
    py = F.floor + 24;
    scaleR = py - top;
  }
  const px = F.cx;
  const sw = Math.min(SWEEP, Math.asin(clamp((F.w * 0.5 - 46) / (scaleR + 30), 0.2, 1)));

  const block = blocked(st, 14);
  const tan = Math.tan(sw);
  let plate: VuGeometry["plate"] = null;
  // Largest badge first, nearest the scale's end.
  for (let s = 104; s >= 56 && !plate; s -= 8) {
    const tall = s + 64;
    const y = F.floor - 22 - tall;
    for (const side of [1, -1]) {
      const reach = (py - y) * tan + 16;
      const x = side > 0 ? px + reach : px - reach - s;
      const r: VisRect = [x - 8, y - 8, s + 16, tall + 8];
      if (r[0] < F.x0 + 26 || r[0] + r[2] > F.x1 - 26 || y < top + 40 || block.some((q) => meets(r, q))) continue;
      plate = [x, y, s];
      break;
    }
  }
  if (!plate) {
    const crown: VisRect = [F.x0, 0, F.w, top + 40];
    const sides: VisRect[] = [
      [F.x0, 0, 44, st.h],
      [F.x1 - 44, 0, 44, st.h],
    ];
    const sp = spots(st, 1, { square: true, pad: 18, extra: [crown, ...sides] })[0];
    if (sp && sp[2] > 80 && sp[3] > 100) {
      const s = Math.min(sp[2] * 0.7, sp[3] * 0.5, 104);
      plate = [sp[0] + sp[2] / 2 - s / 2, sp[1] + sp[3] / 2 - s * 0.62, s];
    }
  }
  return { px, py, scaleR, sw, plate };
}
