/*
 * Keeps a timing list's active option on screen by scrolling the list's own viewport. `scrollIntoView`
 * would also scroll every ancestor up to the document, pushing the whole window out of place.
 */

/** The viewport's scrollTop that shows the item, moving as little as possible; unchanged when it shows. */
export function nearestScrollTop(scrollTop: number, viewHeight: number, itemTop: number, itemHeight: number): number {
  if (itemTop < scrollTop) return itemTop;
  if (itemTop + itemHeight > scrollTop + viewHeight) return Math.min(itemTop, itemTop + itemHeight - viewHeight);
  return scrollTop;
}

/** Scrolls `viewport` so `item`, one of its descendants, shows. */
export function keepInView(viewport: HTMLElement | null, item: HTMLElement | null): void {
  if (!viewport || !item) return;
  const view = viewport.getBoundingClientRect();
  const box = item.getBoundingClientRect();
  const top = box.top - view.top + viewport.scrollTop;
  const next = nearestScrollTop(viewport.scrollTop, viewport.clientHeight, top, box.height);
  if (next !== viewport.scrollTop) viewport.scrollTop = next;
}
