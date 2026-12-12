/*
 * Draws the Life field: a dot per living cell that grows and warms with age, a faint pinpoint where one has died,
 * and a lattice of specks on the rest. A beat's swell of dot size rolls out from the cover. Brightness follows the
 * eased level alone: a swollen dot is drawn fainter by as much as it is larger and its halo keeps its size, so the
 * swell moves through the field and adds no light to it.
 */

// -- Local Imports --
import { hues } from "../shared/dots";
import { TAU, clamp, mix, rgba } from "../shared/lines";

// -- Type Imports --
import type { Life } from "./field";
import type { LineCtx } from "../shared/lines";
import type { MockStage } from "../shared/mockStage";

const BUCKETS = 10;
const WAVE_SPEED = 620;
// The three sizes a swollen dot is drawn at, as multiples of its resting size.
const SWELL = [1, 1.25, 1.55];

export function drawLife(c: LineCtx, S: Life, st: MockStage, level: number) {
  const { cols, rows, P, ox, oy, dead, vis, ash, age, wave } = S;
  const light = st.light === 1;
  const inks = hues(st.palette, light, 160, 100);
  const lv = 0.6 + 0.4 * level;
  const tint = light ? [30, 32, 44] : [255, 252, 244];
  const front = (S.clock - S.beatAt) * WAVE_SPEED;
  const swell = S.beatAmp * Math.exp(-(S.clock - S.beatAt) / 0.5);
  // Young to old: a pale spark of the third colour, then the first colour, then the second for what has stood longest.
  const spark = mix(inks[2], tint, light ? 0.1 : 0.45);
  const colOf = (b: number) => {
    const u = b / (BUCKETS - 1);
    return u < 0.3 ? mix(spark, inks[2], u / 0.3) : u < 0.65 ? mix(inks[2], inks[0], (u - 0.3) / 0.35) : mix(inks[0], inks[1], (u - 0.65) / 0.35);
  };
  const body: Path2D[] = [];
  const halo: Path2D[] = [];
  for (let b = 0; b < BUCKETS * SWELL.length; b++) body.push(new Path2D());
  for (let b = 0; b < BUCKETS; b++) halo.push(new Path2D());
  const trail = [new Path2D(), new Path2D(), new Path2D()];
  const lattice = new Path2D();
  for (let y = 1; y < rows - 1; y++) {
    const cy = oy + (y + 0.5) * P;
    for (let x = 1; x < cols - 1; x++) {
      const i = y * cols + x;
      if (dead[i]) continue;
      const cx = ox + (x + 0.5) * P;
      const v = vis[i];
      if (v > 0.03) {
        const old = clamp(age[i] / 40, 0, 1);
        const d = (wave[i] - front) / 70;
        const up = 1 + 0.7 * swell * Math.exp(-d * d);
        const r0 = P * (0.2 + 0.27 * Math.sqrt(old)) * v;
        const r = r0 * up;
        const b = Math.round(Math.pow(old, 0.6) * (BUCKETS - 1));
        const sw = up < 1.12 ? 0 : up < 1.4 ? 1 : 2;
        const at = body[sw * BUCKETS + b];
        at.moveTo(cx + r, cy);
        at.arc(cx, cy, r, 0, TAU);
        halo[b].moveTo(cx + r0 * 2.3, cy);
        halo[b].arc(cx, cy, r0 * 2.3, 0, TAU);
      } else {
        const a = ash[i];
        if (a > 0.04) {
          const t = a > 0.55 ? 2 : a > 0.22 ? 1 : 0;
          const r = 0.9 + 1.1 * a;
          trail[t].moveTo(cx + r, cy);
          trail[t].arc(cx, cy, r, 0, TAU);
        } else {
          lattice.moveTo(cx + 0.8, cy);
          lattice.arc(cx, cy, 0.8, 0, TAU);
        }
      }
    }
  }
  c.fillStyle = rgba(light ? [40, 44, 60] : [200, 206, 225], light ? 0.16 : 0.12);
  c.fill(lattice);
  trail.forEach((p, t) => {
    c.fillStyle = rgba(mix(inks[1], inks[0], t / 2), [0.26, 0.46, 0.75][t] * lv);
    c.fill(p);
  });
  c.globalCompositeOperation = light ? "multiply" : "lighter";
  halo.forEach((p, b) => {
    c.fillStyle = rgba(colOf(b), (light ? 0.12 : 0.2) * lv);
    c.fill(p);
  });
  c.globalCompositeOperation = "source-over";
  body.forEach((p, n) => {
    const k = SWELL[Math.floor(n / BUCKETS)];
    c.fillStyle = rgba(colOf(n % BUCKETS), (0.55 + 0.45 * lv) / (k * k));
    c.fill(p);
  });
}
