/*
 * Nixie's bargraph tubes (the IN-13 kind): each in its own smoked window, with an exhaust tip, a mesh wire, the neon
 * column climbing it with a brighter head, and the always-lit cathode dot below. The head wavers with the highs,
 * never under Calm. The first tube of each bank carries the printed dB scale, every tube its ticks and frequency.
 */

// -- Local Imports --
import { DB_MARKS, TUBE_W, hzLabel } from "./layout";
import { HOT, envelope, neon, windowCut } from "./glass";
import { TAU, rgba } from "../shared/lines";

// -- Type Imports --
import type { NixieTube } from "./layout";
import type { LineCtx } from "../shared/lines";
import type { MockRgb } from "../shared/mockStage";
import type { VisualSignal } from "../../../../../state/player/visualSignal";

export interface TubeLook {
  c: LineCtx;
  light: 0 | 1;
  // The glow round the neon, on eased loudness.
  glow: number;
  sig: Pick<VisualSignal, "drive" | "high">;
  t: number;
  print: MockRgb;
}

/** One tube in its window with its column at `v` (0..1). */
export function drawBargraph(L: TubeLook, tube: NixieTube, v: number, ink: readonly number[]) {
  const { c, light, glow, sig } = L;
  const { x, top, bot, i } = tube;
  const tw = TUBE_W;
  const mid = x + tw / 2;
  const N = neon(light);
  windowCut(c, light, x - 6, top - 6, tw + 12, bot - top + 12, tw / 2 + 6);
  envelope(c, x, top, tw, bot - top, ink, tw / 2);
  c.fillStyle = "rgba(255,255,255,0.18)";
  c.beginPath();
  c.arc(mid, top + 3, 2.2, 0, TAU);
  c.fill();
  const a0 = top + tw * 0.8;
  const a1 = bot - tw * 0.9;
  c.strokeStyle = "rgba(150,150,160,0.32)";
  c.lineWidth = 1;
  c.beginPath();
  c.moveTo(mid + 3, a0);
  c.lineTo(mid + 3, a1);
  c.stroke();
  const h = (a1 - a0) * v;
  const y0 = a1 - h;
  c.save();
  c.shadowColor = rgba(N, 0.85);
  c.shadowBlur = 8 + 14 * glow;
  c.fillStyle = rgba(N, 0.9);
  c.fillRect(mid - 3.5, y0, 6, h);
  c.restore();
  c.fillStyle = rgba(HOT, 0.9);
  c.fillRect(mid - 1, y0, 2, h);
  const wob = sig.drive > 0 ? (Math.sin(L.t * 31 + i * 2.1) * 0.5 + Math.sin(L.t * 47 + i) * 0.5) * sig.high : 0;
  c.save();
  c.shadowColor = rgba(N, 1);
  c.shadowBlur = 14;
  c.fillStyle = rgba(HOT);
  c.beginPath();
  c.ellipse(mid, y0 + 1, 4.6, (6 + 3 * wob) / 2, 0, 0, TAU);
  c.fill();
  c.restore();
  c.fillStyle = rgba(N, 0.9);
  c.beginPath();
  c.arc(mid, a1 + 6, 2.2, 0, TAU);
  c.fill();
  c.fillStyle = "rgba(120,120,126,0.7)";
  for (let p = -1; p <= 1; p++) c.fillRect(mid + p * 4 - 0.6, bot - 4, 1.2, 6);
}

/** The ticks beside a tube, the dB figures on a bank's first tube, and the frequency under it. */
export function drawTubeScale(L: TubeLook, tube: NixieTube, n: number) {
  const { c } = L;
  const { x, top, bot, i } = tube;
  const a0 = top + TUBE_W * 0.8;
  const a1 = bot - TUBE_W * 0.9;
  c.fillStyle = rgba(L.print, 0.55);
  c.font = '9px "Segoe UI", sans-serif';
  c.textAlign = "right";
  for (let s = 0; s < DB_MARKS.length; s++) {
    const y = a1 - (a1 - a0) * (1 - (s / (DB_MARKS.length - 1)) * 0.9);
    c.fillRect(x - 11, y, 4, 1);
    if (i % 4 === 0) c.fillText(DB_MARKS[s], x - 13, y + 3);
  }
  c.font = '600 9px "Segoe UI", sans-serif';
  c.textAlign = "center";
  c.fillText(hzLabel(i / (n - 1)), tube.cx, bot + 20);
  c.textAlign = "start";
}
