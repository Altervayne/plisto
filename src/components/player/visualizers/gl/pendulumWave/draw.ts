/*
 * Draws the Pendulum Wave rows: the rail and the strings, one line through the bobs, and the bobs with the streak of
 * their last moments. Each bob is a band, so a bob grows with its band; every brightness follows the level alone.
 */

// -- Local Imports --
import { band, bead, glow, levelLight, ramp, rgba } from "../shared/lines";

// -- Type Imports --
import type { LineCtx } from "../shared/lines";
import type { MockRgb } from "../shared/mockStage";
import type { Rig } from "./rig";

export function drawRig(ctx: LineCtx, rig: Rig, cols: readonly MockRgb[], bands: ArrayLike<number>, level: number, light: boolean) {
  const lv = levelLight(level);
  const ink: MockRgb = light ? [40, 44, 60] : [220, 226, 240];
  const rail = rig.rail;
  for (const r of rig.rows) {
    if (!r.length) continue;
    const first = r[0];
    const last = r[r.length - 1];
    ctx.globalCompositeOperation = light ? "multiply" : "lighter";
    ctx.lineCap = "round";
    ctx.strokeStyle = rgba(ink, light ? 0.5 : 0.4);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(first.px - first.side * 10, rail);
    ctx.lineTo(last.px + first.side * 10, rail);
    ctx.stroke();
    for (const p of r) {
      ctx.strokeStyle = rgba(ramp(cols, p.u), (light ? 0.7 : 0.6) * lv);
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(p.px, rail);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = "source-over";

    if (r.length > 2) {
      const path = new Path2D();
      path.moveTo(first.x, first.y);
      for (let i = 1; i < r.length - 1; i++) path.quadraticCurveTo(r[i].x, r[i].y, (r[i].x + r[i + 1].x) / 2, (r[i].y + r[i + 1].y) / 2);
      path.lineTo(last.x, last.y);
      const g = ctx.createLinearGradient(first.x, 0, last.x, 0);
      g.addColorStop(0, rgba(cols[0]));
      g.addColorStop(0.5, rgba(cols[1]));
      g.addColorStop(1, rgba(cols[2]));
      glow(ctx, path, g, 1.7, 0.85 * lv, light);
    }

    for (const p of r) {
      const col = ramp(cols, p.u);
      const bd = band(bands, p.u * 23);
      const h = p.hist;
      ctx.globalCompositeOperation = light ? "multiply" : "lighter";
      ctx.strokeStyle = rgba(col, 0.34 * lv);
      ctx.lineWidth = 1.4 + 2.2 * bd;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(h[0], h[1]);
      for (let q = 2; q < h.length; q += 2) ctx.lineTo(h[q], h[q + 1]);
      ctx.stroke();
      ctx.globalCompositeOperation = "source-over";
      bead(ctx, p.x, p.y, 2.6 + 5.5 * bd, col, 0.6 + 0.4 * lv, light);
    }
  }
}
