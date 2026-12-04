// -- Framework Imports --
import { useRef } from "react";

/**
 * Returns the last value this hook gave while `equal` holds it the same as `value`, so memos and
 * children keyed on it skip a rebuild that would produce the same thing.
 */
export function useStable<T>(value: T, equal: (a: T, b: T) => boolean): T {
  const kept = useRef(value);
  if (kept.current !== value && !equal(kept.current, value)) kept.current = value;
  return kept.current;
}

/** Two arrays are the same when they hold the same items in the same order. */
export function sameItems<T>(a: T[], b: T[]): boolean {
  return a.length === b.length && a.every((item, i) => item === b[i]);
}
