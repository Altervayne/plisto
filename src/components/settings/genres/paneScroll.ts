/*
 * The scroll math of the genre page, where the page is the only scroller: where the open genre sticks
 * beside the index, and how far to scroll to bring an element into view.
 */

export interface PaneHeights {
  /** The sticky search row above the pane. */
  tools: number;
  /** The scroller's visible height. */
  view: number;
  pane: number;
}

/** Space kept under a pane that has scrolled to its end. */
const PANE_FOOT = 20;

/**
 * The sticky top of the pane after a scroll of `delta`. A pane taller than the view moves with the page
 * until its end shows, in either direction, then holds; a shorter one stays under the search row.
 */
export function nextPaneTop(top: number, delta: number, { tools, view, pane }: PaneHeights): number {
  const least = Math.min(tools, view - pane - PANE_FOOT);
  return Math.max(least, Math.min(tools, top - delta));
}

export interface Span {
  top: number;
  bottom: number;
}

/** Space kept under a revealed element, enough for a notice at the foot of the window. */
const REVEAL_FOOT = 56;

/**
 * The scroll that shows an element whole, `above` pixels clear of the top edge. Zero when it already
 * shows; an element taller than the view shows from its top.
 */
export function revealDelta(el: Span, view: Span, above: number): number {
  const toTop = el.top - above - view.top;
  if (toTop < 0) return toTop;
  return Math.max(0, Math.min(el.bottom + REVEAL_FOOT - view.bottom, toTop));
}
