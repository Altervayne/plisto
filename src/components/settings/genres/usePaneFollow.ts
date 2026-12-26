// -- Framework Imports --
import { useCallback, useEffect, useMemo, useRef } from "react";
import type { RefObject } from "react";

// -- Utils Imports --
import { nextPaneTop, revealDelta } from "./paneScroll";

/** The elements the page scrolls around, and the moves made on the one scroller. */
export interface PaneFollow {
  browseRef: RefObject<HTMLDivElement | null>;
  toolsRef: RefObject<HTMLDivElement | null>;
  paneRef: RefObject<HTMLDivElement | null>;
  /** Scrolls just enough to show an element. */
  reveal: (el: Element) => void;
  /** The same for a row of the index, with the open genre back at its top. */
  revealRow: (row: Element | null | undefined) => void;
  /** Brings an element right under the search row. */
  bringUp: (el: Element) => void;
  /** Goes back up to the first row, never down. */
  toListTop: () => void;
}

/** Clears the search row and the heading above a revealed row. */
const REVEAL_ABOVE = 80;

/** A heading this close under the search row already names the rows in view. */
const HEADING_SLACK = 12;

/** Marks the rail's step for the last heading above `line`, or the first heading. */
function markStep(browse: HTMLElement, line: number) {
  const headings = [...browse.querySelectorAll<HTMLElement>("[data-mark]")];
  const here = headings.filter((h) => h.getBoundingClientRect().top <= line + HEADING_SLACK).pop() ?? headings[0];
  browse.querySelectorAll<HTMLElement>("[data-step]").forEach((step) => {
    step.toggleAttribute("data-here", step.dataset.step === here?.dataset.mark);
  });
}

/**
 * Keeps the open genre beside the part of the index in view. Positions go straight to the elements: a
 * scroll tick must not render the index again.
 */
export function usePaneFollow(viewportRef: RefObject<HTMLDivElement | null>, openId: number): PaneFollow {
  const browseRef = useRef<HTMLDivElement | null>(null);
  const toolsRef = useRef<HTMLDivElement | null>(null);
  const paneRef = useRef<HTMLDivElement | null>(null);
  const place = useRef({ top: Infinity, scroll: 0 });

  const follow = useCallback(() => {
    const [view, browse, pane] = [viewportRef.current, browseRef.current, paneRef.current];
    if (!view || !browse || !pane) return;
    const tools = toolsRef.current?.offsetHeight ?? 0;
    const heights = { tools, view: view.clientHeight, pane: pane.offsetHeight };
    place.current = {
      top: nextPaneTop(place.current.top, view.scrollTop - place.current.scroll, heights),
      scroll: view.scrollTop,
    };
    pane.style.top = `${place.current.top}px`;
    browse.style.setProperty("--tools", `${tools}px`);
    browse.style.setProperty("--page", `${view.clientHeight}px`);
    const edge = view.getBoundingClientRect().top;
    toolsRef.current?.toggleAttribute("data-stuck", toolsRef.current.getBoundingClientRect().top <= edge + 1);
    markStep(browse, edge + tools);
  }, [viewportRef]);

  // What a render changed moves the pane's limits and the step in view.
  useEffect(follow);

  useEffect(() => {
    const view = viewportRef.current;
    if (!view) return;
    view.addEventListener("scroll", follow, { passive: true });
    const observer = new ResizeObserver(follow);
    observer.observe(view);
    if (paneRef.current) observer.observe(paneRef.current);
    return () => {
      view.removeEventListener("scroll", follow);
      observer.disconnect();
    };
  }, [viewportRef, follow, openId]);

  const toTop = useCallback(() => {
    place.current = { top: Infinity, scroll: viewportRef.current?.scrollTop ?? 0 };
    follow();
  }, [viewportRef, follow]);

  // A genre just opened shows from its top.
  useEffect(toTop, [openId, toTop]);

  return useMemo(() => {
    const reveal = (el: Element) => {
      const view = viewportRef.current;
      if (!view) return;
      view.scrollTop += revealDelta(el.getBoundingClientRect(), view.getBoundingClientRect(), REVEAL_ABOVE);
    };
    return {
      browseRef,
      toolsRef,
      paneRef,
      reveal,
      revealRow: (row) => {
        if (!row) return;
        reveal(row);
        toTop();
      },
      bringUp: (el) => {
        const view = viewportRef.current;
        if (!view) return;
        const head = view.getBoundingClientRect().top + (toolsRef.current?.offsetHeight ?? 0);
        view.scrollTop += el.getBoundingClientRect().top - head;
        toTop();
      },
      toListTop: () => {
        const [view, browse] = [viewportRef.current, browseRef.current];
        if (!view || !browse) return;
        const below = view.getBoundingClientRect().top - browse.getBoundingClientRect().top;
        if (below > 0) view.scrollTop -= below;
      },
    };
  }, [viewportRef, toTop]);
}
