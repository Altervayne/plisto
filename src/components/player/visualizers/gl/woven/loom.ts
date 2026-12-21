/*
 * The frame loom of Woven around the cloth: two uprights beside the tile and nothing above or below it, so the words
 * keep their room; the bare warp with the cover inked on its threads as the weaver's cartoon; and the shuttle at the
 * head of the open pick.
 */

// -- Local Imports --
import { TAU, css, shade } from "../shared/paint";
import { clipTile, pickY } from "./cloth";

// -- Type Imports --
import type { Loom } from "./cloth";
import type { Home } from "../shared/coverPlay";
import type { Ctx2D, Rgb } from "../shared/paint";

/** The wood of the loom by theme. */
export const woodOf = (dark: boolean): Rgb => (dark ? [92, 70, 52] : [150, 112, 78]);

export function drawUprights(c: Ctx2D, lm: Loom, wood: Rgb) {
  const { hm } = lm;
  const gap = 9;
  for (const sx of [hm.x - gap, hm.x + hm.w + gap]) {
    const g = c.createLinearGradient(sx - 4, 0, sx + 4, 0);
    g.addColorStop(0, css(shade(wood, 0.3)));
    g.addColorStop(1, css(shade(wood, -0.4)));
    c.fillStyle = g;
    c.beginPath();
    c.roundRect(sx - 4, hm.y - 2, 8, hm.h + 4, 3);
    c.fill();
    // Pegs where the warp bars sit.
    c.fillStyle = css(shade(wood, -0.5));
    c.beginPath();
    c.arc(sx, hm.y + 5, 1.6, 0, TAU);
    c.arc(sx, hm.y + hm.h - 5, 1.6, 0, TAU);
    c.fill();
  }
}

/** The corner tile sewn on as a patch: a hem of plain linen round it, held by a running stitch. */
export function drawPatch(c: Ctx2D, hm: Home, dark: boolean) {
  const m = 7;
  c.fillStyle = css(dark ? [58, 53, 47] : [214, 204, 184]);
  c.beginPath();
  c.roundRect(hm.x - m, hm.y - m, hm.w + 2 * m, hm.h + 2 * m, hm.rad * 0.5);
  c.fill();
  c.save();
  c.lineCap = "round";
  for (const [dy, a] of [
    [0.9, 0],
    [0, 1],
  ]) {
    c.strokeStyle = a ? css(dark ? [226, 214, 186] : [92, 74, 58]) : "rgba(0, 0, 0, 0.45)";
    c.lineWidth = 1.6;
    c.setLineDash([5, 4.2]);
    c.beginPath();
    c.roundRect(hm.x - 3.6, hm.y - 3.6 + dy, hm.w + 7.2, hm.h + 7.2, hm.rad * 0.7);
    c.stroke();
  }
  c.restore();
}

/**
 * The warp above the fell: bare ends with the cartoon inked on the threads, so a dark cover stays dark, and the
 * cartoon dim through the gaps between them. Leaves the context clipped to the tile; the caller restores it.
 */
export function drawWarp(c: Ctx2D, lm: Loom, ends: number, art: OffscreenCanvas, fell: number, dark: boolean) {
  const { hm, P } = lm;
  c.save();
  clipTile(c, hm);
  c.fillStyle = css(dark ? [22, 21, 20] : [226, 220, 206]);
  c.fillRect(hm.x, hm.y, hm.w, hm.h);
  c.globalAlpha = 0.3;
  c.drawImage(art, hm.x, hm.y, hm.w, hm.h);
  c.save();
  c.beginPath();
  for (let i = 0; i < ends; i++) c.rect(hm.x + (i + 0.5) * P - P * 0.22, hm.y, P * 0.44, fell - hm.y + 2);
  c.clip();
  c.globalAlpha = 0.8;
  c.drawImage(art, hm.x, hm.y, hm.w, hm.h);
  c.globalAlpha = 1;
  c.fillStyle = css(dark ? [196, 188, 170] : [236, 230, 214], dark ? 0.16 : 0.3);
  c.fillRect(hm.x, hm.y, hm.w, hm.h);
  c.restore();
  c.globalAlpha = 1;
}

/** The shuttle at `upto` warp ends into pick r, travelling left to right on even picks, and the fell line under it. */
export function drawShuttle(c: Ctx2D, lm: Loom, ends: number, r: number, upto: number, fell: number, wood: Rgb) {
  const { hm, P, ph } = lm;
  const cy = pickY(lm, r);
  const sx = hm.x + (r % 2 === 0 ? upto : ends - upto) * P;
  c.fillStyle = css(shade(wood, -0.1));
  c.beginPath();
  c.roundRect(sx - P * 4, cy - ph * 0.9, P * 8, ph * 1.8, ph * 0.9);
  c.fill();
  c.fillStyle = css(shade(wood, 0.3));
  c.fillRect(sx - P * 2.8, cy - ph * 0.6, P * 5.6, ph * 0.35);
  c.fillStyle = "rgba(0, 0, 0, 0.2)";
  c.fillRect(hm.x, fell - 1, hm.w, 2);
}
