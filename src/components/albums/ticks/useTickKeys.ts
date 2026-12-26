// -- Framework Imports --
import { useEffect, useRef, type RefObject } from "react";

// -- State Imports --
import { useGenreTickStore } from "../../../state/organize/genreTickStore";

// -- Unit Imports --
import { openTab, setTicks, shownRows } from "../../../state/organize/genreTicks";

// -- Utils Imports --
import { inTextEntry, menuOpen, modalOpen } from "../../../lib/keyScope";

// -- Type Imports --
import type { AlbumTrackRow } from "../../../types";

/**
 * The tick view's keys: Up and Down move, Left and Right change genre, Ctrl+A ticks all, Ctrl+S or
 * Ctrl+Enter saves, Escape leaves; Space ticks as on any button. Only Escape is taken from outside the
 * view, ahead of the drawer and the shell. A chord the view has no use for passes through.
 */
export function useTickKeys(rootRef: RefObject<HTMLElement | null>, tracks: AlbumTrackRow[]): void {
  const tracksRef = useRef(tracks);
  tracksRef.current = tracks;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const root = rootRef.current;
      const { draft, asking, patch, cancel, stay, save } = useGenreTickStore.getState();
      if (!root || !draft || e.altKey || inTextEntry(document.activeElement) || modalOpen() || menuOpen()) {
        return;
      }
      const take = () => {
        e.preventDefault();
        e.stopPropagation();
      };
      if (e.key === "Escape") {
        take();
        (asking ? stay : cancel)();
        return;
      }
      const target = e.target as Node;
      if (!root.contains(target) && target !== document.body) return;

      if (e.ctrlKey || e.metaKey) {
        const key = e.key.toLowerCase();
        if (key === "s" || key === "enter") {
          take();
          void save();
        } else if (key === "a" && !e.shiftKey) {
          take();
          patch((d) => setTicks(d, tracksRef.current, shownRows(d, tracksRef.current).map((r) => r.track_id), true));
        }
        return;
      }
      if (e.shiftKey) return;

      const tab = () => root.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        take();
        const step = e.key === "ArrowRight" ? 1 : -1;
        const { tabs, open } = draft;
        const next = tabs[(tabs.indexOf(open) + step + tabs.length) % tabs.length];
        const onTab = (e.target as Element).getAttribute("role") === "tab";
        patch((d) => openTab(d, next));
        // A focused row keeps focus; a focused tab hands it to the new one once it renders.
        if (onTab) requestAnimationFrame(() => tab()?.focus());
      } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        take();
        const items = [...root.querySelectorAll<HTMLElement>("[data-tick-item]")];
        const here = items.indexOf(document.activeElement as HTMLElement);
        const to = items[here < 0 ? 0 : here + (e.key === "ArrowDown" ? 1 : -1)];
        if (to) {
          to.focus({ preventScroll: true });
          to.scrollIntoView({ block: "nearest" });
        } else if (e.key === "ArrowUp") tab()?.focus();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [rootRef]);
}
