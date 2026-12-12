/*
 * Draws the Falling Sand grid: a round grain per cell in the cover's colours, kept full where `inks` would wash
 * them toward white, a lit crest on the bed's surface, and the grains in the air lit by the eased level. The bed
 * sinks into the ground toward the floor.
 */

// -- Local Imports --
import { SOLID } from "./solids";
import { TAU, clamp, mix, rgba } from "../shared/lines";

// -- Type Imports --
import type { Sand } from "./solids";
import type { LineCtx } from "../shared/lines";
import type { MockRgb, MockStage } from "../shared/mockStage";

/** The ten grain colours: three shades of each cover colour, then the pale seam. */
export function grainColours(st: MockStage): MockRgb[] {
  const light = st.light === 1;
  const tint: MockRgb = light ? [20, 22, 30] : [255, 255, 255];
  const out: MockRgb[] = [];
  for (const c of st.palette) {
    // Lifted off the dark ground, held under the paper on the light one.
    const l = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
    const to = light ? Math.min(l, 150) : Math.max(l, 125);
    const s: MockRgb = [clamp(to + (c[0] - l) * 1.35, 0, 255), clamp(to + (c[1] - l) * 1.35, 0, 255), clamp(to + (c[2] - l) * 1.35, 0, 255)];
    out.push(s, mix(s, tint, 0.14), mix(s, st.ground, 0.2));
  }
  out.push(light ? [255, 255, 255] : [246, 240, 226]);
  return out;
}

export function drawSand(c: LineCtx, S: Sand, st: MockStage, level: number) {
  const { g, cols, rows, P, ox, oy } = S;
  const light = st.light === 1;
  const gr = st.ground;
  const cols3 = grainColours(st);
  const paths = cols3.map(() => new Path2D());
  const crest = new Path2D();
  const air = new Path2D();
  const r = P * 0.45;
  for (let y = 0; y < rows; y++) {
    const cy = oy + (y + 0.5) * P;
    for (let x = 0; x < cols; x++) {
      const i = y * cols + x;
      const v = g[i];
      if (v === 0 || v === SOLID) continue;
      const cx = ox + (x + 0.5) * P;
      const p = paths[v - 1];
      p.moveTo(cx + r, cy);
      p.arc(cx, cy, r, 0, TAU);
      if (y < rows - 1 && g[i + cols] === 0) {
        air.moveTo(cx + r * 0.7, cy);
        air.arc(cx, cy, r * 0.7, 0, TAU);
      } else if (y > 0 && g[i - cols] === 0) {
        crest.moveTo(cx + r * 0.62, cy - r * 0.25);
        crest.arc(cx, cy - r * 0.25, r * 0.62, 0, TAU);
      }
    }
  }
  paths.forEach((p, i) => {
    c.fillStyle = rgba(cols3[i], 1);
    c.fill(p);
  });
  const shine: MockRgb = light ? [255, 255, 255] : [255, 250, 238];
  c.fillStyle = rgba(shine, light ? 0.4 : 0.3);
  c.fill(crest);
  c.fillStyle = rgba(shine, (light ? 0.3 : 0.5) * (0.5 + 0.5 * level));
  c.fill(air);
  const fy = oy + rows * P;
  const deep = rows * P * 0.36;
  const shade = c.createLinearGradient(0, fy - deep, 0, fy);
  shade.addColorStop(0, rgba(gr, 0));
  shade.addColorStop(1, rgba(gr, light ? 0.35 : 0.45));
  c.fillStyle = shade;
  c.fillRect(0, fy - deep, st.w, deep + 2);
  c.fillStyle = rgba(gr);
  c.fillRect(0, fy, st.w, st.h - fy);
}
