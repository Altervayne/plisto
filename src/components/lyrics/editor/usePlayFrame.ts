// -- Framework Imports --
import { useLayoutEffect, useRef } from "react";

/**
 * Runs `paint` with the play head now, once on every render and on each animation frame while `active`,
 * so a moving head is written straight onto the DOM and renders nothing in React.
 */
export function usePlayFrame(active: boolean, positionMs: () => number, paint: (posMs: number) => void): void {
  const latest = useRef(paint);
  latest.current = paint;

  useLayoutEffect(() => {
    latest.current(positionMs());
    if (!active) return;
    let frame = 0;
    const run = () => {
      latest.current(positionMs());
      frame = requestAnimationFrame(run);
    };
    frame = requestAnimationFrame(run);
    return () => cancelAnimationFrame(frame);
  });
}
