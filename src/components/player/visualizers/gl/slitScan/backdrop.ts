/*
 * The blurred copy of the cover behind Slit-scan. The blur is laid once per cover and size at a quarter of the
 * backing resolution, with room for its soft edge, and scaled up on the stage, so a frame only moves and fades it.
 */

// -- Type Imports --
import type { Scratch } from "../shared/paint";

// The blur's spread on the stage in backing pixels, and the scale the blur is laid at.
const SIGMA = 48;
const DOWN = 4;

export interface Backdrop {
  canvas: OffscreenCanvas;
  // The margin round the cover in the canvas, in its own pixels.
  pad: number;
  key: string;
}

/** The blurred cover for a backdrop `size` css px across at `dpr`; reuses `prev` when nothing changed. */
export function backdrop(scratch: Scratch, cover: OffscreenCanvas, coverId: string, size: number, dpr: number, prev: Backdrop | null): Backdrop {
  const n = Math.max(8, Math.round((size * dpr) / DOWN));
  const key = `${coverId}|${n}`;
  if (prev && prev.key === key) return prev;
  const sigma = SIGMA / DOWN;
  const pad = Math.ceil(sigma * 3);
  const canvas = scratch(n + pad * 2, n + pad * 2);
  const c = canvas.getContext("2d");
  if (!c) throw new Error("2d context unavailable");
  c.filter = `blur(${sigma}px)`;
  c.drawImage(cover, pad, pad, n, n);
  c.filter = "none";
  return { canvas, pad, key };
}

/** Draws the backdrop centred on (cx, cy), `size` css px across, under the css-px transform. */
export function drawBackdrop(c: OffscreenCanvasRenderingContext2D, b: Backdrop, cx: number, cy: number, size: number) {
  const n = b.canvas.width - b.pad * 2;
  const k = size / n;
  c.drawImage(b.canvas, cx - size / 2 - b.pad * k, cy - size / 2 - b.pad * k, b.canvas.width * k, b.canvas.height * k);
}
