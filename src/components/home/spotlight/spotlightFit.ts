/*
 * How a Spotlight lays itself out in its cell: small with the cover filling one row, medium with a fixed
 * cover over the tracks, or large with the cover filling two rows beside them. Read off the measured
 * body, so a box the grid folds onto fewer columns draws the shape it actually has room for. Pure.
 */

// -- Unit Imports --
import { SIZE_SPAN } from "../boxCatalog";
import { BASE_COL, GAP, ROW_H } from "../bentoGrid";

// -- Type Imports --
import type { BoxSize } from "../boxCatalog";

/** The three ways a Spotlight lays out. */
export type SpotlightShape = "small" | "medium" | "large";

/** The medium shape's cover edge. */
export const MEDIUM_COVER = 150;

// A body shorter than one grid row is a one-row box. The large shape needs the width of three base
// columns less the card's padding, which a box folded onto fewer columns never measures.
const LARGE_MIN_WIDTH = 3 * BASE_COL + 2 * GAP - 32;

/** A track row's height in each shape. */
const ROW_HEIGHT: Record<SpotlightShape, number> = { small: 26, medium: 30, large: 30 };

/** The small shape shows two rows under its name, whatever the height. */
const SMALL_ROWS = 2;

/** The shape for a footprint and its measured body. Before the first measure it reads off the footprint. */
export function spotlightShape(size: BoxSize, body: { width: number; height: number }): SpotlightShape {
  const span = SIZE_SPAN[size];
  if (body.height === 0) return span.rows === 1 ? "small" : span.cols >= 3 ? "large" : "medium";
  if (span.rows === 1 || body.height < ROW_H) return "small";
  return span.cols >= 3 && body.width >= LARGE_MIN_WIDTH ? "large" : "medium";
}

/** How many whole track rows a measured list area holds. */
export function rowsThatFit(shape: SpotlightShape, height: number): number {
  const fit = Math.max(0, Math.floor(height / ROW_HEIGHT[shape]));
  return shape === "small" ? Math.min(SMALL_ROWS, fit) : fit;
}
