/*
 * Dead Load's landing: the dust a block throws out of the gap and shakes from the beam, and the cracks a strong landing
 * leaves in the anvil.
 */

// -- Local Imports --
import { clamp } from "../shared/concrete";

// -- Type Imports --
import type { Dust } from "../shared/concrete";
import type { Rig } from "./hall";

export interface Crack {
  pts: [number, number][];
  age: number;
}

// The most cracks the anvils hold at once.
const MAX_CRACKS = 5;

/** A crack down through the anvil from (x, y). It ends where the cast ends: at the anvil's side or its foot. */
function crackFrom(cracks: Crack[], x: number, y: number, dir: number, r: () => number, maxY: number, x0: number, x1: number) {
  const pts: [number, number][] = [[x, y]];
  let a = dir;
  for (let i = 0, n = 5 + Math.floor(r() * 6); i < n; i++) {
    a = clamp(a + (r() - 0.5) * 1.1, dir - 0.8, dir + 0.8);
    const l = 6 + r() * 12;
    const p = pts[pts.length - 1];
    const q: [number, number] = [p[0] + Math.cos(a) * l, p[1] + Math.sin(a) * l];
    if (q[0] < x0 || q[0] > x1 || q[1] > maxY) break;
    pts.push(q);
  }
  cracks.push({ pts, age: 0 });
  if (cracks.length > MAX_CRACKS) cracks.shift();
}

/** A block lands on its anvil with `power`: dust jets out of the gap, drifts from the beam, and a strong one cracks the anvil. */
export function land(rig: Rig, power: number, D: Dust, cracks: Crack[], rr: () => number) {
  const y = rig.anvilTop;
  const n = Math.round(60 * power);
  for (let i = 0; i < n; i++) {
    for (const s of [-1, 1]) {
      D.add(rig.cx + s * rig.rw * 0.5, y - rr() * 5, s * (140 + rr() * 620) * power, -rr() * 170 * power, 0.5 + rr() * 0.9, i % 3 ? 0.6 + rr() * 1.4 : 4 + rr() * 9, 3.2);
    }
  }
  for (let i = 0; i < 10 * power; i++) D.add(rig.x + rr() * rig.w, rig.y + rig.bh, (rr() - 0.5) * 20, 30 + rr() * 60, 0.9 + rr() * 0.8, 1 + rr() * 2, 0.6);
  if (power > 0.95) {
    const side = rr() < 0.5 ? -1 : 1;
    crackFrom(cracks, rig.cx + side * rig.rw * (0.15 + rr() * 0.3), y + 2, Math.PI / 2 - side * (0.25 + 0.5 * rr()), rr, rig.y + rig.h - 3, rig.cx - rig.w * 0.3, rig.cx + rig.w * 0.3);
  }
}
