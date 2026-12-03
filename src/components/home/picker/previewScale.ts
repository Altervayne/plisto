/*
 * The picker preview's fit: a box drawn at the footprint it takes on Home, from its span and the live
 * cell width, then scaled down only as far as the stage needs. The wrapper takes the scaled size, so the
 * whole box always shows and nothing past it takes room.
 */

// -- Unit Imports --
import { SIZE_SPAN } from "../boxCatalog";
import { GAP, ROW_H } from "../bentoGrid";

// -- Type Imports --
import type { BoxSize } from "../boxCatalog";

/** A box's preview: its Home footprint, the scale it is drawn at, and the scaled size its wrapper takes. */
export interface PreviewFit {
  width: number;
  height: number;
  scale: number;
  fitWidth: number;
  fitHeight: number;
}

/** Fits a box of `size` on Home cells `cellWidth` wide into an area, never scaling it up. */
export function previewScale(
  size: BoxSize,
  cellWidth: number,
  area: { width: number; height: number },
): PreviewFit {
  const { cols, rows } = SIZE_SPAN[size];
  const width = cols * cellWidth + (cols - 1) * GAP;
  const height = rows * ROW_H + (rows - 1) * GAP;
  const scale = Math.max(0, Math.min(1, area.width / width, area.height / height));
  // Floor, so a fraction of a pixel never pushes the wrapper past the area.
  return {
    width,
    height,
    scale,
    fitWidth: Math.floor(width * scale),
    fitHeight: Math.floor(height * scale),
  };
}
