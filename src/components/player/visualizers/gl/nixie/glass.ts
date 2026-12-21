/*
 * The panel and glass Nixie's tubes sit in: the hammer-tone front panel, the smoked windows cut in it, and the glass
 * envelope of a tube. The windows are dark smoked glass in both themes, so the neon keeps its contrast by day.
 */

// -- Local Imports --
import { seeded } from "../shared/analog";
import { mix, rgba } from "../shared/lines";

// -- Type Imports --
import type { Scratch } from "../shared/analog";
import type { LineCtx } from "../shared/lines";
import type { MockRgb, MockStage } from "../shared/mockStage";

/** The neon's colour for the theme, and the hot core of a column or a lit cathode. */
export const neon = (light: 0 | 1): MockRgb => (light ? [255, 112, 34] : [255, 128, 48]);
export const HOT: MockRgb = [255, 200, 140];

const TILE = 192;

/** A mottled hammer-tone tile, drawn once and laid as a repeating pattern. */
export function hammerTile(scratch: Scratch): OffscreenCanvas {
  const cv = scratch(TILE, TILE);
  const x = cv.getContext("2d");
  if (!x) throw new Error("2d context unavailable");
  const r = seeded(41);
  for (let i = 0; i < 900; i++) {
    const px = r() * TILE;
    const py = r() * TILE;
    const rr = 2 + r() * 7;
    const g = x.createRadialGradient(px - rr * 0.3, py - rr * 0.3, 0, px, py, rr);
    const a = 0.01 + r() * 0.018;
    g.addColorStop(0, `rgba(255,255,255,${a})`);
    g.addColorStop(0.7, `rgba(0,0,0,${a * 0.8})`);
    g.addColorStop(1, "rgba(0,0,0,0)");
    x.fillStyle = g;
    // Each fleck is laid again a tile away, so the pattern wraps without a seam.
    for (const [dx, dy] of [[0, 0], [TILE, 0], [-TILE, 0], [0, TILE], [0, -TILE]]) {
      x.setTransform(1, 0, 0, 1, dx, dy);
      x.fillRect(px - rr, py - rr, rr * 2, rr * 2);
    }
    x.setTransform(1, 0, 0, 1, 0, 0);
  }
  return cv;
}

/** The front panel over the stage: near-black green enamel by night, a mid grey-green by day, hammer-toned. */
export function drawPanel(c: LineCtx, st: MockStage, x0: number, w: number, pattern: CanvasPattern | null) {
  c.fillStyle = rgba(mix([20, 25, 22], [170, 176, 166], st.light));
  c.fillRect(x0, 0, w, st.h);
  if (!pattern) return;
  c.fillStyle = pattern;
  c.fillRect(x0, 0, w, st.h);
}

/** A smoked window cut in the panel: dark glass, a shadowed top lip and a lit bottom lip. */
export function windowCut(c: LineCtx, light: 0 | 1, x: number, y: number, w: number, h: number, r: number) {
  c.fillStyle = light ? "rgba(34,30,30,0.9)" : "rgba(4,6,5,0.92)";
  c.beginPath();
  c.roundRect(x, y, w, h, r);
  c.fill();
  c.strokeStyle = light ? "rgba(0,0,0,0.35)" : "rgba(0,0,0,0.7)";
  c.lineWidth = 2;
  c.beginPath();
  c.moveTo(x + r, y + 1);
  c.lineTo(x + w - r, y + 1);
  c.stroke();
  c.strokeStyle = light ? "rgba(255,255,255,0.55)" : "rgba(255,255,255,0.08)";
  c.lineWidth = 1;
  c.beginPath();
  c.moveTo(x + r, y + h + 0.5);
  c.lineTo(x + w - r, y + h + 0.5);
  c.stroke();
}

/** A glass envelope: dark edges, a bright streak down one side, and a sliver of the given ink reflected opposite. */
export function envelope(c: LineCtx, x: number, y: number, w: number, h: number, ink: readonly number[] | null, round: number) {
  const g = c.createLinearGradient(x, 0, x + w, 0);
  g.addColorStop(0, "rgba(255,255,255,0.10)");
  g.addColorStop(0.2, "rgba(255,255,255,0.02)");
  g.addColorStop(0.8, "rgba(255,255,255,0.02)");
  g.addColorStop(1, "rgba(255,255,255,0.12)");
  c.fillStyle = g;
  c.beginPath();
  c.roundRect(x, y, w, h, round);
  c.fill();
  c.strokeStyle = "rgba(255,255,255,0.14)";
  c.lineWidth = 1;
  c.stroke();
  if (ink) {
    c.fillStyle = rgba(ink, 0.22);
    c.fillRect(x + w * 0.16, y + round, w * 0.08, h - round * 2);
  }
  c.fillStyle = "rgba(255,255,255,0.4)";
  c.fillRect(x + w * 0.72, y + round, 1.3, h - round * 2);
}
