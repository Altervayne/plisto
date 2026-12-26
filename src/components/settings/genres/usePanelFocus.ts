// -- Framework Imports --
import { useEffect, useRef } from "react";
import type { RefObject } from "react";

// -- Type Imports --
import type { GenrePanel } from "./genrePanel";

/** The button a panel opens from, by its `data-opens` name. A confirm opens from the picker's button. */
function openerOf(panel: GenrePanel): string {
  if (panel.kind === "near") return `near-${panel.otherId}`;
  return panel.kind === "remove" ? "remove" : "pick";
}

/** What a panel focuses as it opens. A merge confirm takes its own focus once it is counted. */
const FIRST: Record<GenrePanel["kind"], string | null> = {
  pick: "input[type=search]",
  merge: null,
  near: '[aria-checked="true"]',
  remove: "[data-cancel]",
};

/**
 * Moves the focus into a panel as it opens and back to the button that opened it as it closes, both of
 * which leave the page. `onOpen` gets the root of a panel just opened.
 */
export function usePanelFocus(
  root: RefObject<HTMLElement | null>,
  panel: GenrePanel | null,
  onOpen: (el: Element) => void,
) {
  const opener = panel ? openerOf(panel) : null;
  const kind = panel?.kind ?? null;
  const last = useRef<string | null>(null);
  const opened = useRef(onOpen);
  opened.current = onOpen;

  useEffect(() => {
    const find = (selector: string) => root.current?.querySelector<HTMLElement>(selector);
    if (kind !== null) {
      last.current = opener;
      const first = FIRST[kind];
      if (first) find(`[data-panel] ${first}`)?.focus({ preventScroll: true });
      const el = find("[data-panel]");
      if (el) opened.current(el);
    } else if (last.current !== null) {
      find(`[data-opens="${last.current}"]`)?.focus({ preventScroll: true });
      last.current = null;
    }
  }, [root, kind, opener]);
}
