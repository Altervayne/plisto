/*
 * Draws the Spirograph: the ring or rack and the wheel as fine dashes for teeth, the three lines fading with age under
 * the wheel, and a bead on each pen and on the line where each beat fell. Brightness is the eased level alone.
 */

// -- Local Imports --
import { penAt, wheelAt } from "./toy";
import { LIFE, POINTS } from "./trail";
import { TAU, bead, clamp, levelLight, rgba } from "../shared/lines";

// -- Type Imports --
import type { LineCtx } from "../shared/lines";
import type { MockRgb } from "../shared/mockStage";
import type { Roll } from "./roll";
import type { Toy } from "./toy";
import type { Trail } from "./trail";

// Points drawn in one stroke: a run shares one age.
const RUN = 40;

/** The ring or rack and the wheel, as dashed teeth. */
export function drawGear(ctx: LineCtx, T: Toy, R: Roll, light: boolean) {
  const { cx, cy, r, rack } = T;
  const ink: MockRgb = light ? [40, 44, 60] : [220, 226, 240];
  ctx.globalCompositeOperation = light ? "multiply" : "lighter";
  ctx.strokeStyle = rgba(ink, light ? 0.34 : 0.26);
  ctx.lineWidth = 3;
  ctx.setLineDash([1.2, 4.2]);
  ctx.beginPath();
  if (rack) ctx.roundRect(rack.x0 + 3, rack.y0 + 3, rack.x1 - rack.x0 - 6, rack.y1 - rack.y0 - 6, rack.rho - 3);
  else ctx.arc(cx, cy, T.R + 3, 0, TAU);
  ctx.stroke();
  const [wx, wy, rot] = wheelAt(T, R.th);
  ctx.save();
  ctx.translate(wx, wy);
  ctx.rotate(rot);
  ctx.beginPath();
  ctx.arc(0, 0, r - 2.5, 0, TAU);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.lineWidth = 1;
  ctx.strokeStyle = rgba(ink, light ? 0.3 : 0.22);
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.2, 0, TAU);
  ctx.stroke();
  for (let j = 0; j < 3; j++) {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(r * 0.96 * Math.cos((j * TAU) / 3), r * 0.96 * Math.sin((j * TAU) / 3));
    ctx.stroke();
  }
  ctx.restore();
  ctx.setLineDash([]);
  ctx.lineWidth = 1;
  ctx.strokeStyle = rgba(ink, light ? 0.16 : 0.1);
  ctx.beginPath();
  if (rack) ctx.roundRect(rack.x0 + 7.5, rack.y0 + 7.5, rack.x1 - rack.x0 - 15, rack.y1 - rack.y0 - 15, rack.rho - 7.5);
  else ctx.arc(cx, cy, T.R + 7.5, 0, TAU);
  ctx.stroke();
  ctx.globalCompositeOperation = "source-over";
}

/** The three lines, oldest first, in runs that share an age. */
export function drawLines(ctx: LineCtx, tr: Trail, clock: number, cols: readonly MockRgb[], level: number, light: boolean) {
  const lv = levelLight(level);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  for (let j = 2; j >= 0; j--) {
    const xy = tr.xy[j];
    ctx.strokeStyle = rgba(cols[j]);
    for (let a = 0; a < tr.count - 1; a += RUN) {
      const end = Math.min(RUN, tr.count - 1 - a);
      const i0 = (tr.head - tr.count + a + POINTS * 2) % POINTS;
      const mid = (i0 + ((end / 2) | 0)) % POINTS;
      const fresh = 1 - clamp((clock - tr.born[mid]) / LIFE, 0, 1);
      const al = Math.pow(fresh, 1.4);
      if (al < 0.012) continue;
      ctx.beginPath();
      for (let q = 0; q <= end; q++) {
        const i = (i0 + q) % POINTS;
        if (q) ctx.lineTo(xy[i * 2], xy[i * 2 + 1]);
        else ctx.moveTo(xy[i * 2], xy[i * 2 + 1]);
      }
      ctx.globalCompositeOperation = light ? "multiply" : "lighter";
      if (fresh > 0.55) {
        ctx.globalAlpha = (fresh - 0.55) * 0.5 * lv;
        ctx.lineWidth = 7;
        ctx.stroke();
      }
      if (light) ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = Math.min(1, (0.1 + 0.9 * al) * (0.6 + 0.4 * lv));
      ctx.lineWidth = 0.9 + 1.2 * al;
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
}

/** A bead on each pen, flaring with its band and the last beat, and the beads the beats left on the line. */
export function drawBeads(ctx: LineCtx, T: Toy, R: Roll, grp: readonly number[], cols: readonly MockRgb[], light: boolean) {
  for (let j = 0; j < 3; j++) {
    const p = penAt(T, j, R.th, R.hole[j]);
    bead(ctx, p[0], p[1], 3 + 2.5 * grp[j] + 3 * R.flare, cols[j], 1, light);
  }
  for (const q of R.marks) {
    const a = 1 - clamp((R.clock - q.at) / LIFE, 0, 1);
    if (a > 0.02) bead(ctx, q.x, q.y, 1.2 + 1.8 * q.w, cols[q.j], a * a, light);
  }
}
