/*
 * The album wall's windowing math: which card-rows mount, and where the scroll lands so a card keeps its
 * place on screen when the column count changes.
 */

/** Card width and gutters. The width matches `.card`; the track card wall uses the same grid. */
export const TILE_WIDTH = 168;
export const COL_GAP = 20;
export const ROW_GAP = 26;

/** The seed height of a card-row with its gutter, corrected once the row is measured. */
export const ROW_HEIGHT = 247;

/** The windowed rows plus the active card's row, ascending, so the focused card never unmounts. */
export function withActiveRow(rows: number[], activeRow: number): number[] {
  if (rows.includes(activeRow)) return rows;
  return [...rows, activeRow].sort((a, b) => a - b);
}

/** A card-row's place on the wall: its first pixel and the one after its last. */
export interface RowSpan {
  index: number;
  start: number;
  end: number;
}

/**
 * The card to hold in place through a reflow: the active card while its row is in view, else the first
 * card of the first row in view. Null when nothing is in view.
 */
export function anchorCard(
  rows: RowSpan[],
  viewTop: number,
  viewBottom: number,
  active: number,
  cols: number,
): { index: number; offset: number } | null {
  const inView = rows.filter((row) => row.end > viewTop && row.start < viewBottom);
  if (inView.length === 0) return null;
  const activeRow = Math.floor(active / cols);
  const held = inView.find((row) => row.index === activeRow);
  if (held) return { index: active, offset: held.start - viewTop };
  return { index: inView[0].index * cols, offset: inView[0].start - viewTop };
}
