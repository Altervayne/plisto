/*
 * The cover read for the Voxel Drop slab: n x n RGBA bytes, top row first. The frame's cover is flipped for GL, so it
 * is drawn back under a vertical flip before its pixels are read.
 */

/** The cover as n x n RGBA bytes with the GL flip undone, or null with no cover. */
export function readVoxelCover(scratch: (w: number, h: number) => OffscreenCanvas, cover: ImageBitmap | null, n: number): Uint8ClampedArray | null {
  if (!cover) return null;
  const c = scratch(n, n).getContext("2d", { willReadFrequently: true });
  if (!c) return null;
  c.translate(0, n);
  c.scale(1, -1);
  c.drawImage(cover, 0, 0, n, n);
  return c.getImageData(0, 0, n, n).data;
}
