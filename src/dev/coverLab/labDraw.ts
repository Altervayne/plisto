/*
 * Drawing and fingerprint helpers of the cover lab. A cover is drawn on an OffscreenCanvas, the surface the
 * render workers use, or on a page canvas, the surface the mockup drew on. The two rasterize anti-aliased clip
 * edges differently, so pixels are only ever compared surface to like surface.
 */

// -- Local Imports --
import { LIBRARY_COVERS, type LibraryCover } from "../../components/covers/library/registry";

// -- Type Imports --
import type { Ctx, DrawOptions } from "../../components/covers/library/kit";

/** The titles the mockup's contact sheets draw, cover i taking title i mod 16. */
export const SHEET_TITLES = [
  "Concrete Orchard", "Low Season", "Ultramarine Static", "Hotel Pool at Night", "Velours", "Small Hours",
  "The Long Way Round the Ringroad", "Sundial", "Kilowatt Lullabies", "Northbound", "Second Breakfast", "Blue Hour Radio",
  "Paper Planets", "Satellite Kitchen", "Parallel Parking", "Cinders & Citrus",
];

export type DrawFn = (ctx: Ctx, size: number, opts?: DrawOptions) => void;

export type Surface = OffscreenCanvas | HTMLCanvasElement;

/** The drawn covers, narrowed to one type when typeId is given. */
export function drawnCovers(typeId: string | null): LibraryCover[] {
  return LIBRARY_COVERS.filter((c) => c.draw !== null && (!typeId || c.typeId === typeId));
}

/** Draws on an OffscreenCanvas, or on a page canvas when onPage is set. */
export function drawCanvas(draw: DrawFn, size: number, opts?: DrawOptions, onPage = false): Surface {
  let canvas: Surface;
  if (onPage) {
    canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
  } else canvas = new OffscreenCanvas(size, size);
  draw(canvas.getContext("2d") as Ctx, size, opts);
  return canvas;
}

export function pixelsOf(canvas: Surface): Uint8ClampedArray {
  return (canvas.getContext("2d") as Ctx).getImageData(0, 0, canvas.width, canvas.height).data;
}

export async function digest(bytes: BufferSource): Promise<string> {
  const sum = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(sum.slice(0, 12), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function blobDigest(blob: Blob): Promise<string> {
  return digest(await blob.arrayBuffer());
}

export function jpegOf(canvas: OffscreenCanvas, quality: number): Promise<Blob> {
  return canvas.convertToBlob({ type: "image/jpeg", quality });
}

/** Pixels that differ between two equal-sized buffers, and the largest channel gap among them. */
export function pixelDiff(a: Uint8ClampedArray, b: Uint8ClampedArray): { pixels: number; maxDelta: number } {
  let pixels = 0, maxDelta = 0;
  for (let i = 0; i < a.length; i += 4) {
    const d = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]), Math.abs(a[i + 3] - b[i + 3]));
    if (d > 0) {
      pixels++;
      maxDelta = Math.max(maxDelta, d);
    }
  }
  return { pixels, maxDelta };
}
