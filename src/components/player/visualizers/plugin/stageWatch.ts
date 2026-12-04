/*
 * What tells a visualizer surface that the cover tile may be moving: a resize of the stage or of the tile,
 * and an animation running on the tile or on an element that holds it. The built-in WebGL surface and the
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

/** Calls `onResize` when `stage` or the tile element `tile` reads changes size. */
export function watchStage(stage: Element, tile: () => Element | null, onResize: () => void): StageWatch {
  const ro = new ResizeObserver(onResize);
  ro.observe(stage);
  let watched: Element | null = null;
  const retarget = () => {
    const now = tile();
    if (now === watched) return;
    if (watched) ro.unobserve(watched);
    watched = now;
    if (now) ro.observe(now);
  };
  retarget();
  return { retarget, disconnect: () => ro.disconnect() };
}
