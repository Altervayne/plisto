/*
 * Shadow Plan's static layers, drawn once per layout and theme: the paved deck with its cast bays, joints, planters
 * and drains, washed behind the words and the controls; and the soft mask that thins the shadows there.
 */

// -- Local Imports --
import { concrete, dRect, offscreen, rgb, tones, wash } from "../shared/concrete";

// -- Type Imports --
import type { Ctx2D, Scratch } from "../shared/concrete";
import type { Estate } from "./layout";

export interface Deck {
  // The deck, 12 px larger on every side so a jolt never shows its edge.
  ground: OffscreenCanvas;
  // Opaque where the shadows are thinned.
  quiet: OffscreenCanvas;
  // The layer the shadows are cast into each frame.
  shadows: [OffscreenCanvas, Ctx2D];
}

export function buildDeck(scratch: Scratch, E: Estate, W: number, H: number, dpr: number, light: boolean): Deck {
  const T = tones(light);
  const r = E.rnd;
  const { cell, x0, y0, nx, ny, keep, G } = E;
  const [gcv, g] = offscreen(scratch, W + 24, H + 24, dpr);
  concrete(g, 0, 0, W + 24, H + 24, { base: light ? [188, 184, 176] : [30, 31, 36], seed: 7, dir: "h", board: 54, light, k: 0.55, stains: 0 });
  g.strokeStyle = light ? "rgba(60,62,72,0.28)" : "rgba(0,0,0,0.5)";
  g.lineWidth = 1;
  for (let i = 0; i <= nx; i++) {
    g.beginPath();
    g.moveTo(12 + x0 + i * cell, 0);
    g.lineTo(12 + x0 + i * cell, H + 24);
    g.stroke();
  }
  for (let j = 0; j <= ny; j++) {
    g.beginPath();
    g.moveTo(0, 12 + y0 + j * cell);
    g.lineTo(W + 24, 12 + y0 + j * cell);
    g.stroke();
  }
  for (const [i, j] of E.open) {
    const px = 12 + x0 + (i + 0.5) * cell;
    const py = 12 + y0 + (j + 0.5) * cell;
    const k = r();
    if (keep.some((q) => dRect(px - 12, py - 12, q) < 4)) continue;
    if (k < 0.45) {
      // A round planter with its shadow.
      const pr = cell * (0.2 + r() * 0.12);
      g.fillStyle = light ? "rgba(50,56,76,0.4)" : "rgba(0,0,0,0.6)";
      g.beginPath();
      g.arc(px + 3, py + 4, pr, 0, 7);
      g.fill();
      g.fillStyle = rgb(light ? T.lit : T.face);
      g.beginPath();
      g.arc(px, py, pr, 0, 7);
      g.fill();
      g.fillStyle = light ? "#4b5a3e" : "#161d16";
      g.beginPath();
      g.arc(px, py, pr * 0.72, 0, 7);
      g.fill();
    } else if (k < 0.7) {
      // A drain grate.
      g.fillStyle = light ? "rgba(40,44,56,0.55)" : "rgba(0,0,0,0.7)";
      for (let q = -2; q <= 2; q++) g.fillRect(px - 9, py + q * 3.2, 18, 1.4);
    }
  }
  g.translate(12, 12);
  const words = G.text.concat(G.ctrl);
  wash(g, words, light ? [226, 223, 216] : [20, 21, 25], light ? 0.93 : 0.7);
  const [quiet, qc] = offscreen(scratch, W, H, dpr);
  wash(qc, words, [0, 0, 0], 1, 20);
  return { ground: gcv, quiet, shadows: offscreen(scratch, W, H, dpr) };
}
