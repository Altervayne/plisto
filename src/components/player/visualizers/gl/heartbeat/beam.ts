/*
 * Draws the Heartbeat line as a beam would trace it across the stage at a steady rate: the steeper it runs, the less
 * light each length of it gets. Runs are sorted by slope into classes; a flat run or a turning point keeps its full
 * width, halo and white core, a steep run keeps its colour, gives up its halo and thins. So a taller line is not a
 * brighter stage, and the light under the line is shared over its length for the same reason.
 */

// -- Local Imports --
import { clamp, glow, levelLight, rgba } from "../shared/lines";
import { STEP } from "./trace";

// -- Type Imports --
import type { LineCtx, Room } from "../shared/lines";
import type { MockRgb } from "../shared/mockStage";
import type { Trace } from "./trace";

// The share of light kept per class of slope, and how strongly a slope thins the line.
const WEIGHT = [1, 0.8, 0.62, 0.48, 0.37, 0.28, 0.2];
const BEAM = 0.5;

/** Draws the line at heights `hts` over its base, in the three inks, at the brightness of the level. */
export function drawBeam(ctx: LineCtx, T: Trace, L: Room, hts: Float32Array, cols: readonly MockRgb[], level: number, light: boolean) {
  const B = L.b;
  const { base, ox0, ox1 } = T;
  const area = new Path2D();
  const runs = WEIGHT.map(() => new Path2D());
  let px = 0;
  let py = 0;
  let was = -1;
  let drawn = 0;
  let length = 0;
  area.moveTo(B.x0, base);
  for (let i = 0; i < hts.length; i++) {
    const x = i * STEP;
    if (x < B.x0 - STEP || x > B.x1 + STEP) continue;
    const y = base - hts[i];
    if (drawn++) {
      const slope = (y - py) / STEP;
      const keep = Math.pow(1 + slope * slope, -BEAM / 2);
      let c = 0;
      while (c < WEIGHT.length - 1 && keep < (WEIGHT[c] + WEIGHT[c + 1]) / 2) c++;
      if (c !== was) runs[c].moveTo(px, py);
      runs[c].lineTo(x, y);
      was = c;
      length += Math.hypot(STEP, y - py);
    }
    px = x;
    py = y;
    area.lineTo(x, y);
  }
  area.lineTo(B.x1, base);
  area.closePath();

  // Highs at the far ends, bass beside the cover.
  const span = B.x1 - B.x0;
  const at = (x: number) => clamp((x - B.x0) / span, 0, 1);
  const tl = at(ox0);
  const tr = at(ox1);
  const grad = ctx.createLinearGradient(B.x0, 0, B.x1, 0);
  grad.addColorStop(0, rgba(cols[2]));
  grad.addColorStop(tl * 0.5, rgba(cols[1]));
  grad.addColorStop(tl, rgba(cols[0]));
  grad.addColorStop(tr, rgba(cols[0]));
  grad.addColorStop(tr + (1 - tr) * 0.5, rgba(cols[1]));
  grad.addColorStop(1, rgba(cols[2]));
  const lv = levelLight(level);

  ctx.globalCompositeOperation = light ? "multiply" : "lighter";
  ctx.globalAlpha = (light ? 0.2 : 0.16) * lv * Math.min(1, (4 * span) / Math.max(1, length));
  ctx.fillStyle = grad;
  ctx.fill(area);
  ctx.globalAlpha = 0.22;
  ctx.strokeStyle = grad;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(B.x0, base);
  ctx.lineTo(B.x1, base);
  ctx.stroke();
  runs.forEach((path, c) => {
    // A steep run keeps its colour and gives up its halo first; the white core shows only where the beam lingers.
    const share = WEIGHT[c];
    const halo = Math.pow(share, 1.6);
    const hot = c < 2 ? share : 0;
    const line = Math.min(1, (share * 8.4 - hot - halo * 4.6) / 2.8);
    const k = Math.pow(line, 0.6);
    glow(ctx, path, grad, 2.8 * k, (lv * line) / k, light, halo / line);
    if (!hot) return;
    ctx.lineJoin = "round";
    ctx.strokeStyle = light ? "rgba(18, 20, 30, 0.5)" : "rgba(255, 255, 255, 0.92)";
    ctx.lineWidth = light ? 0.9 : 1.1;
    ctx.globalAlpha = lv * hot;
    ctx.stroke(path);
  });
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
}
