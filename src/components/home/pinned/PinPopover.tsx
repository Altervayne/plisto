// -- Framework Imports --
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";

// -- Hook Imports --
import { useMountTransition } from "../../../hooks/useMountTransition";
import { schemeStamp, usePanelScheme } from "../../../theme/scheme";

// -- Utils Imports --
import { placeMenu } from "../../common/ContextMenu/menuGeometry";

// -- Style Imports --
import styles from "./PinPopover.module.css";

/** Least clearance kept from every viewport edge. */
const MARGIN = 8;
/** The exit before unmount, matching --dur-fast on the exit keyframe. */
const EXIT_MS = 120;

/**
 * A panel hung from a trigger, portalled to the body so the box's clipped card never cuts it. It opens
 * below the trigger, its right edge on the trigger's, and flips and clamps into the viewport. A press
 * outside it, a scroll outside it, or Escape closes it; Escape and the panel's own close hand focus
 * back to the trigger.
 */
export function PinPopover({
  anchor,
  fallback,
  ariaLabel,
  width,
  onClose,
  children,
}: {
  anchor: HTMLElement;
  /** A control to focus and hang from when the anchor has left the page (an empty box's own Add). */
  fallback?: () => HTMLElement | null;
  ariaLabel: string;
  width: number;
  onClose: () => void;
  children: (close: () => void) => ReactNode;
}) {
  const scheme = usePanelScheme();
  const ref = useRef<HTMLDivElement | null>(null);
  const [coords, setCoords] = useState<{ left: number; top: number } | null>(null);
  const [open, setOpen] = useState(true);
  const panel = useMountTransition(open, EXIT_MS);

  const hide = useCallback(() => setOpen(false), []);
  // Closing by a choice or Escape hands focus back to the trigger; a press elsewhere leaves it there.
  const close = useCallback(() => {
    hide();
    (anchor.isConnected ? anchor : fallback?.())?.focus();
  }, [hide, anchor, fallback]);
  useEffect(() => {
    if (!panel.mounted) onClose();
  }, [panel.mounted, onClose]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const place = () => {
      // A detached anchor reads as a zero rect; hang from its stand-in, or keep the last good spot.
      const hung = anchor.isConnected ? anchor : fallback?.();
      if (!hung) return;
      const rect = hung.getBoundingClientRect();
      const size = { width: el.offsetWidth, height: el.offsetHeight };
      const view = { width: window.innerWidth, height: window.innerHeight };
      const placed = placeMenu({ x: rect.right + 6, y: rect.bottom + 6 }, size, view, MARGIN, { x: true });
      setCoords({ left: placed.left, top: placed.top });
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(el);
    return () => observer.disconnect();
  }, [anchor, fallback, panel.mounted]);

  useEffect(() => {
    const outside = (event: Event) => {
      const target = event.target as Node;
      return !ref.current?.contains(target) && !anchor.contains(target);
    };
    const onPointerDown = (event: PointerEvent) => {
      if (outside(event)) hide();
    };
    const onScroll = (event: Event) => {
      if (outside(event)) hide();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      close();
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [anchor, hide, close]);

  if (!panel.mounted) return null;

  return createPortal(
    <div
      ref={ref}
      className={styles.panel}
      style={{ width, left: coords?.left ?? 0, top: coords?.top ?? 0 }}
      data-state={panel.state}
      data-ready={coords ? "" : undefined}
      role="dialog"
      aria-label={ariaLabel}
      {...schemeStamp(scheme)}
    >
      {children(close)}
    </div>,
    document.body,
  );
}
