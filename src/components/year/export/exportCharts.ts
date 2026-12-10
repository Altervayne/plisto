/*
 * The year charts placed on the image: the story's own chart geometry, at twice the size the story draws
 * it on screen, set in a box in image pixels. The painter draws in chart units through the placement, so
 * the image carries the same marks as the story at rest.
 */

// -- Utils Imports --
import { HBAR_ROW, clockSegments, hbars, libraryGrid, monthBars } from "../charts/chartGeometry";

// -- Type Imports --
import type { ClockLayout, HBarMark, LibraryGridLayout, MonthBarsLayout } from "../charts/chartGeometry";

/** A box on the image. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Where a chart sits on the image: an image pixel is `x + unit * scale`, and likewise for `y`. */
export interface Placement {
  x: number;
  y: number;
  scale: number;
}

/** Image pixels per chart unit. */
export const IMAGE_SCALE = 2;

/** The decade labels' column, in chart units, as the story sets it. */
export const DECADE_LABEL_W = 72;

/** A `w` by `h` chart at `scale`, centred in `box`. */
function centred(box: Box, w: number, h: number, scale: number): Placement {
  return { x: box.x + (box.w - w * scale) / 2, y: box.y + (box.h - h * scale) / 2, scale };
}

/** The month bars filling `box`. */
export function placeMonths(plays: readonly number[], box: Box): { layout: MonthBarsLayout; at: Placement } {
  return { layout: monthBars(plays, box.w / IMAGE_SCALE, box.h / IMAGE_SCALE), at: { x: box.x, y: box.y, scale: IMAGE_SCALE } };
}

/** The hour clock, as large as the box's short side, centred. */
export function placeClock(hours: readonly number[], box: Box): { layout: ClockLayout; at: Placement } {
  const size = Math.min(box.w, box.h) / IMAGE_SCALE;
  return { layout: clockSegments(hours, size), at: centred(box, size, size, IMAGE_SCALE) };
}

/** The decade bars across `box`, centred down it; rows that would overflow it are drawn smaller. */
export function placeDecades(values: readonly number[], box: Box): { marks: HBarMark[]; at: Placement } {
  const height = Math.max(1, values.length) * HBAR_ROW;
  const scale = Math.min(IMAGE_SCALE, box.h / height);
  const width = box.w / scale;
  return { marks: hbars(values, width, DECADE_LABEL_W), at: centred(box, width, height, scale) };
}

/** The library grid fitted to `box`, centred. */
export function placeLibrary(total: number, played: number, box: Box): { layout: LibraryGridLayout; at: Placement } {
  const layout = libraryGrid(total, played, box.w / IMAGE_SCALE, box.h / IMAGE_SCALE);
  return { layout, at: centred(box, layout.width, layout.height, IMAGE_SCALE) };
}
