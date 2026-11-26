/** The slice of an IntersectionObserverEntry the visibility check reads. */
export interface TriggerEntry {
  isIntersecting: boolean;
  boundingClientRect: { width: number; height: number };
}

/** True while the trigger can be seen: a `hidden` or display:none ancestor leaves it empty and non-intersecting. */
export function isTriggerShown(entry: TriggerEntry): boolean {
  const { width, height } = entry.boundingClientRect;
  return entry.isIntersecting && width > 0 && height > 0;
}

/** Elements that take keyboard focus on their own, so a text span inside one needs no tab stop. */
export const FOCUS_HOST_SELECTOR = 'a[href],button,[tabindex]:not([tabindex="-1"])';

/** The nearest focusable ancestor of a node, or null when it has none. */
export function findFocusHost<T>(node: { parentElement: { closest(selector: string): T | null } | null }): T | null {
  return node.parentElement?.closest(FOCUS_HOST_SELECTOR) ?? null;
}
