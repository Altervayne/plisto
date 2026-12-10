// -- Framework Imports --
import { useEffect, useState } from "react";

/** How long a count takes to reach its figure. */
const COUNT_MS = 1100;

/** The eased share of a count at time `k` from 0 to 1: fast at first, settling onto the figure. */
export function countEase(k: number): number {
  const clamped = Math.min(1, Math.max(0, k));
  return 1 - Math.pow(1 - clamped, 3);
}

/**
 * A number that counts up from zero to `to` while `active`, and rests on `to` otherwise. Under reduced
 * motion it is always `to`. Going inactive resets the count, so the next arrival counts again.
 */
export function useCountUp(to: number, active: boolean, reduced: boolean): number {
  const [value, setValue] = useState(reduced ? to : 0);

  useEffect(() => {
    if (reduced) {
      setValue(to);
      return;
    }
    if (!active) {
      setValue(0);
      return;
    }
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const k = (now - start) / COUNT_MS;
      setValue(Math.round(to * countEase(k)));
      if (k < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [to, active, reduced]);

  return value;
}
