// -- Framework Imports --
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { PointerEvent } from "react";

// -- Utils Imports --
import { dragMs, panToKeep, tOf, xOf } from "./stripModel";

// -- Type Imports --
import type { StripWindow } from "./stripModel";
import type { StripWordDrag } from "./StripWordLane";
import type { StripEdge } from "./TunerStrip";

/** What a drag moves: a line edge, or the start of word `b` in the Words pass. */
export type StripGrip = StripEdge | number;

/** The running drag: what it moves, and the time it began at. */
export interface StripDrag {
  grip: StripGrip;
  fromMs: number;
}

interface Options {
  win: StripWindow;
  width: number;
  rtl: boolean;
  durationMs: number;
  startMs: number | null;
  endMs: number | null;
  words?: StripWordDrag;
  onWin: (win: StripWindow) => void;
  onDragStart: (edge: StripEdge) => void;
  onDrag: (edge: StripEdge, ms: number, fine: boolean) => void;
  onDragEnd: (edge: StripEdge) => void;
  onGhost: (edge: StripEdge) => void;
  onSeek: (ms: number) => void;
  onRefocus: () => void;
}

type Handler = (event: PointerEvent<HTMLDivElement>) => void;

/**
 * The strip's pointer gestures. A press on empty strip seeks and a drag scrubs; the release hands focus
 * back to the list. A handle owns its pointer while dragged and reports a raw running time, so the caller
 * clamps and snaps it and a drag back past a stop moves again at once; Shift drags at a fifth of the
 * speed. A handle dragged near a strip edge pans the window, reading where the caller held it, so a
 * handle held at a stop never pans on. A ghost handle acts on the press. A word boundary in the Words pass
 * drags the same way, reporting to the word lane instead of the line.
 */
export function useStripPointer(o: Options) {
  const { win, width, rtl, durationMs, startMs, endMs, onWin } = o;
  const [drag, setDrag] = useState<StripDrag | null>(null);
  const live = useRef<{ grip: StripGrip; acc: number; lastX: number } | null>(null);
  const scrubbing = useRef(false);

  const msAt = (event: PointerEvent<HTMLDivElement>): number => {
    const rect = event.currentTarget.getBoundingClientRect();
    const px = event.clientX - rect.left;
    const ms = tOf(rtl ? width - px : px, win, width);
    return Math.max(0, durationMs > 0 ? Math.min(durationMs, ms) : ms);
  };

  const dragStart = (g: StripGrip) => (typeof g === "number" ? o.words?.onDragStart(g) : o.onDragStart(g));
  const dragMove = (g: StripGrip, ms: number, fine: boolean) =>
    typeof g === "number" ? o.words?.onDrag(g, ms) : o.onDrag(g, ms, fine);
  const dragEnd = (g: StripGrip) => (typeof g === "number" ? o.words?.onDragEnd(g) : o.onDragEnd(g));

  const release = (event: PointerEvent<HTMLDivElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  // Ends a running drag through the one end path, keeping the last value. A lost capture or a window blur
  // (Alt+Tab mid-drag) lands here too, so nothing is left armed.
  const finish = () => {
    const d = live.current;
    if (!d) return;
    live.current = null;
    setDrag(null);
    dragEnd(d.grip);
    o.onRefocus();
  };
  const finishRef = useRef(finish);
  finishRef.current = finish;
  useEffect(() => {
    if (!drag) return;
    const onBlur = () => finishRef.current();
    window.addEventListener("blur", onBlur);
    return () => window.removeEventListener("blur", onBlur);
  }, [drag]);

  const strip: Record<
    "onPointerDown" | "onPointerMove" | "onPointerUp" | "onPointerCancel" | "onLostPointerCapture",
    Handler
  > = {
    onPointerDown: (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      scrubbing.current = true;
      event.currentTarget.setPointerCapture(event.pointerId);
      o.onSeek(msAt(event));
    },
    onPointerMove: (event) => {
      if (scrubbing.current && event.buttons !== 0) o.onSeek(msAt(event));
    },
    onPointerUp: (event) => {
      if (!scrubbing.current) return;
      scrubbing.current = false;
      release(event);
      o.onRefocus();
    },
    onPointerCancel: (event) => {
      if (!scrubbing.current) return;
      scrubbing.current = false;
      release(event);
    },
    onLostPointerCapture: () => {
      scrubbing.current = false;
    },
  };

  // A grip standing at `at` (null for none) drags from there.
  const grab = (grip: StripGrip, at: number | null) => ({
    onPointerDown: ((event) => {
      if (event.button !== 0) return;
      // Neither the strip's scrub nor the browser's focus: the list keeps the keys.
      event.preventDefault();
      event.stopPropagation();
      if (at == null) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      live.current = { grip, acc: at, lastX: event.clientX };
      setDrag({ grip, fromMs: at });
      dragStart(grip);
    }) as Handler,
    onPointerMove: ((event) => {
      const d = live.current;
      if (!d || d.grip !== grip || event.buttons === 0) return;
      const dx = event.clientX - d.lastX;
      d.lastX = event.clientX;
      d.acc = dragMs(d.acc, rtl ? -dx : dx, win, width, event.shiftKey);
      dragMove(grip, d.acc, event.shiftKey);
    }) as Handler,
    onPointerUp: ((event) => {
      if (live.current?.grip !== grip) return;
      event.stopPropagation();
      release(event);
      finish();
    }) as Handler,
    onLostPointerCapture: (() => {
      if (live.current?.grip === grip) finish();
    }) as Handler,
  });

  const handle = (edge: StripEdge, ghost: boolean) => {
    const handlers = grab(edge, ghost ? null : edge === "start" ? startMs : endMs);
    if (!ghost) return handlers;
    const onPointerDown: Handler = (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      // The list first, so a field that held focus lets go; the action may then place it (Add end).
      o.onRefocus();
      o.onGhost(edge);
    };
    return { ...handlers, onPointerDown };
  };

  // Edge pan follows the handle's held value, after the caller has clamped it.
  const heldMs =
    drag == null
      ? null
      : typeof drag.grip === "number"
        ? (o.words?.grips.find((g) => g.b === drag.grip)?.ms ?? null)
        : drag.grip === "start"
          ? startMs
          : endMs;
  useLayoutEffect(() => {
    if (heldMs == null) return;
    const next = panToKeep(win, xOf(heldMs, win, width), width, durationMs);
    if (next !== win) onWin(next);
  }, [heldMs, win, width, durationMs, onWin]);

  return { drag, strip, handle, word: (b: number, at: number) => grab(b, at) };
}
