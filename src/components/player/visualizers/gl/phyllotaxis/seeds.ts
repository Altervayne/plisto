/*
 * The seeds of the head, placed and sized once a frame and then painted. A seed's ring sets its colour and, with its
 * band, its size; a beat's wave and a seed born on a beat add to it. The head holds as much seed as the song is loud,
 * so a ring that swells takes size from the rest and the whole never brightens with it.
 */

// -- Local Imports --
import { CAP, RINGS } from "./motion";
import { SPACING, showAt } from "./head";
import { TAU, band, clamp, mix, ramp, rgba } from "../shared/lines";

// -- Type Imports --
import type { Growth } from "./motion";
import type { Head } from "./head";
import type { LineCtx } from "../shared/lines";
import type { MockRgb } from "../shared/mockStage";
import type { VisualSignal } from "../../../../../state/player/visualSignal";

const GA = Math.PI * (3 - Math.sqrt(5));
// The mean band level a seed is sized for when the song is quiet, and when it is loud.
const SEED_REST = 0.12;
const SEED_LOUD = 0.43;

export interface Seeds {
  x: Float32Array;
  y: Float32Array;
  // Size as a share of the spacing, the position along the head from 0 at the core to 1 at the rim, and the beat mark.
  size: Float32Array;
  t: Float32Array;
  mark: Float32Array;
  count: number;
  // The factor that keeps the whole head at the size the song's loudness calls for.
  share: number;
}

export function createSeeds(total: number): Seeds {
  const f = () => new Float32Array(total);
  return { x: f(), y: f(), size: f(), t: f(), mark: f(), count: 0, share: 1 };
}

/** Places and sizes every seed of the head for this frame. */
export function placeSeeds(S: Seeds, H: Head, G: Growth, s: VisualSignal) {
  const { L, hx, hy, r0, Rb, Rmax, total, cut } = H;
  const top = Math.floor(G.head);
  const norm = RINGS * 1.02;
  const span = Rmax - r0;
  // A wider head swells by the same distance at its rim, not the same share of its width.
  const swell = 1 + 0.03 * G.pulse * Math.min(1, 320 / Rmax);
  const jolt = G.pulse * 0.00003;
  // The wind and the twist are counted in seeds; a head of many more seeds turns its rim by the same angle.
  const turn = Math.min(1, 1400 / total);
  const ref = SEED_REST + (SEED_LOUD - SEED_REST) * Math.pow(clamp((s.loudness - 0.3) / 0.57, 0, 1.15), 1.8);
  let count = 0;
  let ink = 0;
  let inkRef = 0;
  for (let k = top; k > top - total; k--) {
    const n = G.head - k;
    const q = n / total;
    const rb = Math.sqrt(r0 * r0 + (Rb * Rb - r0 * r0) * q);
    const t = (rb - r0) / (Rb - r0);
    const x24 = Math.min(RINGS - 0.001, t * RINGS);
    const b = Math.floor(x24);
    const fr = x24 - b;
    // A head louder than the room is pressed in at the rim instead of leaving it.
    let u = (G.cum[b] + fr * G.width[b]) / norm;
    if (u > 0.8) u = 0.8 + 0.17 * Math.tanh((u - 0.8) / 0.17);
    const rr = (r0 + span * u) * swell;
    const ang = ((k * GA) % TAU) + n * turn * (G.wind + jolt) + G.twist;
    const x = hx + rr * Math.cos(ang);
    const y = hy + rr * Math.sin(ang);
    if (x < -12 || x > L.W + 12 || y < -12 || y > L.b.y1) continue;
    if (cut && x > cut[0] && x < cut[2] && y > cut[1] && y < cut[3]) continue;
    const show = showAt(H, x, y);
    if (show < 0.02) continue;
    let wave = 0;
    for (const w of G.waves) {
      const d = (t - w.age * 0.85) / 0.075;
      wave += w.k * Math.exp(-d * d) * Math.exp(-w.age * 1.3);
    }
    const m = G.mark[((k % CAP) + CAP) % CAP];
    const bd = band(G.bandE, x24);
    // Born small, full size by the third ring, and let go at the rim.
    const gate = clamp(n / 5, 0, 1) * clamp((1 - q) / 0.035, 0, 1) * show;
    const w = (0.13 + 0.09 * t + 0.27 * bd + 0.2 * wave + 0.26 * m) * gate;
    const w0 = (0.13 + 0.09 * t + 0.27 * ref) * gate;
    ink += w * w;
    inkRef += w0 * w0;
    S.x[count] = x;
    S.y[count] = y;
    S.size[count] = w;
    S.t[count] = t;
    S.mark[count] = m;
    count++;
  }
  S.count = count;
  // The head holds as much seed as the song is loud. The bands, a beat's wave and the beat seeds share it out between
  // the rings, so a swelling ring takes from the others and the whole never brightens with it.
  S.share = clamp(Math.sqrt(inkRef / Math.max(ink, 1e-6)), 0.4, 1.8);
}

/** Paints the placed seeds: a soft halo and a core on the dark ground, one pass of ink on the light one. */
export function paintSeeds(c: LineCtx, S: Seeds, cols: readonly MockRgb[], lv: number, light: boolean) {
  c.globalCompositeOperation = light ? "multiply" : "lighter";
  const beatTo: MockRgb = light ? [20, 20, 30] : [255, 255, 255];
  for (let pass = 0; pass < (light ? 1 : 2); pass++) {
    for (let i = 0; i < S.count; i++) {
      const size = SPACING * S.size[i] * S.share;
      if (size < 0.25) continue;
      const base = ramp(cols, S.t[i]);
      const col = S.mark[i] > 0 ? mix(base, beatTo, 0.3) : base;
      if (pass === 0 && !light) {
        c.fillStyle = rgba(col, 0.085 * lv);
        c.beginPath();
        c.arc(S.x[i], S.y[i], size * 2.7, 0, TAU);
        c.fill();
      } else {
        c.fillStyle = rgba(col, light ? 0.72 + 0.2 * lv : lv);
        c.beginPath();
        c.arc(S.x[i], S.y[i], size, 0, TAU);
        c.fill();
      }
    }
  }
  c.globalCompositeOperation = "source-over";
}
