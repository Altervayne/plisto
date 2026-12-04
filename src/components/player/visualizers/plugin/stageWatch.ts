/*
 * What tells a visualizer surface that the cover tile may be moving: a resize of the stage, of the tile or of
 * an element laid out beside it, and an animation running on the tile or on an element that holds it. The built-in WebGL surface and the
 * plugin frame loop both open their follow window on these.
 */

/** Whether an animation is running on `tile` or on an element that holds it, such as a cover move. */
export function tileMoving(tile: Element | null): boolean {
  if (!tile) return false;
  return document.getAnimations().some((animation) => {
    if (animation.playState !== "running") return false;
    const target = animation.effect instanceof KeyframeEffect ? animation.effect.target : null;
    return target != null && target.contains(tile);
  });
}

export interface StageWatch {
  // Re-targets the observer when the tile element changed; cheap when it did not.
  retarget: () => void;
  disconnect: () => void;
}

/**
 * The tile and the elements laid out beside it. A sibling that changes size, such as the words beside the
 * cover taking a longer title, moves the tile without resizing it.
 */
export function tileNeighbourhood(tile: Element | null): Element[] {
  if (!tile) return [];
  const parent = tile.parentElement;
  return parent ? Array.from(parent.children) : [tile];
}

/** Calls `onResize` when `stage`, the tile element `tile` reads, or an element beside the tile changes size. */
export function watchStage(stage: Element, tile: () => Element | null, onResize: () => void): StageWatch {
  const ro = new ResizeObserver(onResize);
  ro.observe(stage);
  let watched: Element[] = [];
  const retarget = () => {
    const now = tileNeighbourhood(tile());
    if (now.length === watched.length && now.every((el, i) => el === watched[i])) return;
    for (const el of watched) ro.unobserve(el);
    watched = now;
    for (const el of now) ro.observe(el);
  };
  retarget();
  return { retarget, disconnect: () => ro.disconnect() };
}
