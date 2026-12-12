/*
 * Draws the Lissajous ribbon: twenty-four strands of one figure, a step apart in phase, each as bright and as thick
 * as its band against the others. The bands share the light out between the strands; how much light there is to
 * share is the level's alone.
 */

// -- Local Imports --
import { FIGURES } from "./fit";
import { spreadOf } from "./motion";
import { TAU, levelLight, ramp, rgba } from "../shared/lines";

// -- Type Imports --
import type { LineCtx } from "../shared/lines";
import type { MockRgb } from "../shared/mockStage";
import type { Motion } from "./motion";
import type { Placement } from "./fit";
import type { VisualSignal } from "../../../../../state/player/visualSignal";

export const STRANDS = 24;

/** The factor that spreads the light of the level over the bands: the mean of the shared bands lands on the level's curve. */
export function strandGain(bands: ArrayLike<number>, level: number): number {
  let mean = 0;
  for (let i = 0; i < STRANDS; i++) mean += bands[i];
  return (0.02 + 0.66 * level * (1 - 0.28 * level)) / Math.max(0.03, mean / STRANDS);
}

/** Draws figure `which` at `alpha`, strokes from the last strand to the first so the low bands lie on top. */
export function drawRibbon(
  ctx: LineCtx,
  p: Placement,
  m: Motion,
  s: VisualSignal,
  which: number,
  alpha: number,
  cols: readonly MockRgb[],
  light: boolean,
) {
  const [a, b] = FIGURES[which];
  const hf = p.heft[which];
  const n = 220 + 46 * Math.max(a, b);
  const lv = levelLight(s.level, 0.5);
  const gain = strandGain(s.bands, s.level);
  const spread = spreadOf(m, s);
  ctx.lineJoin = "round";
  for (let i = STRANDS - 1; i >= 0; i--) {
    const u = i / (STRANDS - 1);
    const bd = Math.min(1, s.bands[i] * gain);
    const phi = m.delta + m.roll + i * spread;
    const k = (1 - 0.005 * i) * (1 + 0.05 * m.punch);
    const path = new Path2D();
    for (let j = 0; j <= n; j++) {
      const t = (j / n) * TAU;
      const x = p.cx + p.ax * k * Math.sin(a * t + phi);
      const y = p.cy + p.ay * k * Math.sin(b * t);
      if (j) path.lineTo(x, y);
      else path.moveTo(x, y);
    }
    const w = (0.6 + 1.5 * bd + (1 - u) * 0.6) * hf;
    const al = alpha * lv * hf * (0.14 + 0.86 * Math.pow(bd, 1.15));
    ctx.strokeStyle = rgba(ramp(cols, u));
    ctx.globalCompositeOperation = light ? "multiply" : "lighter";
    ctx.globalAlpha = Math.min(1, al * 0.2);
    ctx.lineWidth = w * 4.5;
    ctx.stroke(path);
    if (light) ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = Math.min(1, al * (light ? 0.95 : 0.9));
    ctx.lineWidth = w;
    ctx.stroke(path);
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
}
