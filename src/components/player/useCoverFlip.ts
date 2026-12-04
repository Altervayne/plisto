// -- Framework Imports --
import { useCallback, useLayoutEffect, useRef } from "react";

// -- State Imports --
import { coverGlideAt, easeOf, startCoverGlide } from "../../state/player/coverGlide";

// -- Hook Imports --
import { usePrefersReducedMotion } from "../../hooks/usePrefersReducedMotion";

// -- Local Imports --
import { flipFrom } from "./coverFlip";

// -- Type Imports --
import type { RefObject } from "react";
import type { VisRect } from "../../visRuntime/protocol";

const FALLBACK_MS = 280;
const FALLBACK_EASE = "cubic-bezier(0.2, 0.7, 0.3, 1)";

interface Captured {
  el: Element;
  box: DOMRect;
  scale: boolean;
}

const rectOf = (box: DOMRect): VisRect => [box.left, box.top, box.width, box.height];

/** A CSS time token ("0.28s" or "280ms") in milliseconds, or the fallback when it does not parse. */
function tokenMs(raw: string): number {
  const value = raw.trim();
  const n = parseFloat(value);
  if (!Number.isFinite(n)) return FALLBACK_MS;
  return value.endsWith("ms") ? n : n * 1000;
}

/**
 * The cover-position move: `capture()` records where the cover tile and the `parts` beside it sit (text
 * travels, only the tile scales), and the next `corner` change plays each from that box to its new one.
 * Without a capture (a first mount, a change made from Settings) the layout just switches; under reduced
 * motion capture is a no-op. The tile ref hands the tile to `coverRef` only while centered, so the frame
 * consumers follow the anchor in the corner while `coverRef` keeps one identity. `stageTileRef` always
 * holds the tile, in both layouts, so the visualizers know where the visible cover sits. The frame itself
 * glides from its old resting rect to its new one rather than following the tile from where it was.
 */
export function useCoverFlip(
  corner: boolean,
  parts: readonly (RefObject<Element | null> | undefined)[],
  coverRef?: RefObject<HTMLSpanElement | null>,
  stageTileRef?: RefObject<HTMLSpanElement | null>,
) {
  const reduced = usePrefersReducedMotion();
  const tile = useRef<HTMLSpanElement | null>(null);
  const partsRef = useRef(parts);
  useLayoutEffect(() => {
    partsRef.current = parts;
  });
  const pending = useRef<Captured[] | null>(null);
  const frameFrom = useRef<VisRect | null>(null);
  const running = useRef(new WeakMap<Element, Animation>());

  const tileRef = useCallback(
    (el: HTMLSpanElement | null) => {
      tile.current = el;
      if (stageTileRef) stageTileRef.current = el;
      if (!corner && coverRef) coverRef.current = el;
    },
    [corner, coverRef, stageTileRef],
  );

  const capture = useCallback(() => {
    if (reduced) return;
    const all: [Element | null, boolean][] = [
      [tile.current, true],
      ...partsRef.current.map((ref): [Element | null, boolean] => [ref?.current ?? null, false]),
    ];
    // A frame mid-glide starts the next glide where it is drawn.
    const frame = coverRef?.current;
    frameFrom.current =
      coverRef && frame ? (coverGlideAt(coverRef, performance.now()) ?? rectOf(frame.getBoundingClientRect())) : null;
    // Boxes mid-move are read as drawn, so a second press reverses from where the parts are.
    pending.current = all.flatMap(([el, scale]) => (el ? [{ el, box: el.getBoundingClientRect(), scale }] : []));
  }, [reduced, coverRef]);

  useLayoutEffect(() => {
    const captured = pending.current;
    const from = frameFrom.current;
    pending.current = null;
    frameFrom.current = null;
    if (!captured || captured.length === 0) return;
    const live = captured.filter((part) => part.el.isConnected);
    // Stop any move still running first, so the new boxes are the settled layout.
    for (const { el } of live) running.current.get(el)?.cancel();
    const lasts = live.map(({ el }) => el.getBoundingClientRect());
    const style = getComputedStyle(live[0]?.el ?? document.documentElement);
    const duration = tokenMs(style.getPropertyValue("--dur-slow")) || FALLBACK_MS;
    const easing = style.getPropertyValue("--ease-cover").trim() || FALLBACK_EASE;
    // Read before the moves start, so a tile taking the frame reports its resting rect.
    const frame = coverRef?.current;
    if (coverRef && from && frame?.isConnected) {
      const to = rectOf(frame.getBoundingClientRect());
      startCoverGlide(coverRef, {
        from,
        to,
        start: performance.now(),
        duration,
        ease: easeOf(easing, FALLBACK_EASE),
      });
    }
    live.forEach(({ el, box, scale }, i) => {
      const delta = flipFrom(box, lasts[i], { scale });
      if (!delta) return;
      const from = `translate(${delta.dx}px, ${delta.dy}px) scale(${delta.s})`;
      const animation = el.animate(
        [
          { transform: from, transformOrigin: "0 0" },
          { transform: "none", transformOrigin: "0 0" },
        ],
        { duration, easing },
      );
      running.current.set(el, animation);
    });
  }, [corner, coverRef]);

  return { capture, tileRef };
}
