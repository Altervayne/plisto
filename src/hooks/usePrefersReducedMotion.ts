// -- Framework Imports --
import { useSyncExternalStore } from "react";

const QUERY = "(prefers-reduced-motion: reduce)";

function subscribe(onChange: () => void): () => void {
  const media = window.matchMedia(QUERY);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

const snapshot = (): boolean => window.matchMedia(QUERY).matches;

// A render with no window reads motion as allowed.
const serverSnapshot = (): boolean => false;

/** Whether the system asks for reduced motion, kept current when the setting changes. */
export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, snapshot, serverSnapshot);
}
