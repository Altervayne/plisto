/*
 * The two stencils cut from the cover: the mid tones and the shadows, as white masks on transparent. The cover is read
 * with the GL flip undone and blurred a little, then its luminance is cut at two ranks, so the stencils hold whatever
 * the cover's brightness is. A mask is tinted in one colour on a reused canvas just before it is drawn.
 */

// -- Local Imports --
import { readCover } from "../shared/paint";

// -- Type Imports --
import type { MockRgb } from "../shared/mockStage";
import type { Rgb, Scratch } from "../shared/paint";

// The side of a stencil, in px.
export const CUT_SIZE = 192;

export interface StencilCut {
  // Reads the cover, or its colours when it has no pixels, and cuts the two masks.
  read: (cover: ImageBitmap | null, palette: readonly MockRgb[]) => void;
  // The mask of a layer (1 mid tones, 2 shadows) filled with `col`. The canvas is reused by the next call.
  tint: (layer: number, col: Rgb) => OffscreenCanvas;
}

export function createStencilCut(scratch: Scratch): StencilCut {
  const M = CUT_SIZE;
  const masks = [scratch(M, M), scratch(M, M)];
  const tinted = scratch(M, M);

  return {
    read(cover, palette) {
      const raw = scratch(M, M);
      const rx = raw.getContext("2d");
      const blurred = scratch(M, M);
      const bx = blurred.getContext("2d", { willReadFrequently: true });
      if (!rx || !bx) return;
      const img = rx.createImageData(M, M);
      img.data.set(readCover(scratch, cover, M, palette));
      rx.putImageData(img, 0, 0);
      bx.filter = "blur(2.2px)";
      bx.drawImage(raw, 0, 0);
      bx.filter = "none";
      const d = bx.getImageData(0, 0, M, M).data;
      const lum = new Float32Array(M * M);
      for (let i = 0; i < M * M; i++) lum[i] = d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11;
      const sorted = Float32Array.from(lum).sort();
      const lo = sorted[(M * M * 0.36) | 0];
      const hi = sorted[(M * M * 0.7) | 0];
      [hi, lo].forEach((th, k) => {
        const kx = masks[k].getContext("2d");
        if (!kx) return;
        const out = kx.createImageData(M, M);
        for (let i = 0; i < M * M; i++) {
          out.data[i * 4] = out.data[i * 4 + 1] = out.data[i * 4 + 2] = 255;
          out.data[i * 4 + 3] = lum[i] < th ? 255 : 0;
        }
        kx.putImageData(out, 0, 0);
      });
    },
    tint(layer, col) {
      const tx = tinted.getContext("2d");
      if (!tx) return tinted;
      tx.globalCompositeOperation = "source-over";
      tx.fillStyle = `rgb(${Math.round(col[0])}, ${Math.round(col[1])}, ${Math.round(col[2])})`;
      tx.fillRect(0, 0, M, M);
      tx.globalCompositeOperation = "destination-in";
      tx.drawImage(masks[layer - 1], 0, 0);
      tx.globalCompositeOperation = "source-over";
      return tinted;
    },
  };
}
