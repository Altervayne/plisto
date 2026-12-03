/*
 * The bento grid's measures: the base column width the column count reads, the gap, the row height, and
 * the column fit for a content width. Pure, so the grid and the picker preview size a box from one source.
 */

// -- Unit Imports --
import { columnCount } from "../tracks/trackCardLayout";

/** The base column width: the column count is how many of these span the content width. */
export const BASE_COL = 230;

/** The gap between boxes, folded into the fit like a gutter. */
export const GAP = 22;

/** The row height, mirroring grid-auto-rows in Bento.module.css. */
export const ROW_H = 190;

/** The most columns the grid lays, so a wide monitor keeps the arrangement stable. */
const MAX_COLS = 6;

/** The column count and the flexible cell width a content width yields, the gaps taken out. */
export function gridColumns(width: number): { cols: number; cellWidth: number } {
  const cols = Math.min(MAX_COLS, columnCount(width, BASE_COL, GAP));
  return { cols, cellWidth: (width - (cols - 1) * GAP) / cols };
}
