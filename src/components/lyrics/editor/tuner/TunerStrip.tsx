// -- Framework Imports --
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";

// -- Component Imports --
import { StripHandle } from "./StripHandle";
import { StripMarks } from "./StripMarks";

// -- Hook Imports --
import { usePlayFrame } from "../usePlayFrame";
import { useStripPointer } from "./useStripPointer";

// -- Utils Imports --
import { subscribeTheme } from "../../../../theme";
import { paintWave } from "./stripPaint";
import { rulerTicks, xOf, zoomFactor, zoomWindow } from "./stripModel";

// -- i18n Imports --
import { useT } from "../../../../i18n";

// -- Type Imports --
import type { Bound, LineSpan } from "../../../../state/lyrics/lineTune";
import type { StripWindow } from "./stripModel";
import type { LinePeaksState } from "./useLinePeaks";

// -- Style Imports --
import styles from "./TunerStrip.module.css";

/** The line edge a handle moves. */
export type StripEdge = "start" | "end";

/** A word block over the waveform, in play-time ms. */
export interface StripWord {
  text: string;
  startMs: number;
  endMs: number;
  seed: boolean;
}

/** The pause after the line before a loop wraps, drawn as the breath band. */
const BREATH_MS = 300;

/** A breath narrower than this many pixels is not drawn. */
const BREATH_MIN_PX = 3;

/** A band narrower than this many pixels drops its label. */
const BAND_LABEL_PX = 44;

/** Every time is play time (the stamp minus the offset), so the waveform and the play head line up. */
export interface TunerStripProps {
  win: StripWindow;
  onWin: (win: StripWindow) => void;
  peaks: LinePeaksState;
  /** The song's length from the transport, used while the peaks carry none (reading, or no waveform). */
  durationMs?: number;
  /** The line's start, null while unstamped. */
  startMs: number | null;
  /** The line's own end, null with none. */
  endMs: number | null;
  /** Where the line stops sounding without an end: the next stamp or the song end. */
  runEndMs: number | null;
  openRun: boolean;
  /** Draw a dashed start handle on the play head: a press stamps there. */
  ghostStart: boolean;
  /** Draw a dashed end handle at the run end: a press adds an end. */
  ghostEnd: boolean;
  /** Every other stamp, drawn as faint ticks where in view. */
  marks: readonly number[];
  bounds: Pick<LineSpan, "prev" | "nextMs">;
  stop: Bound | null;
  /** The lead-in drawn before the start, 0 for none. */
  leadMs: number;
  /** Draw the breath after the line (the loop is on). */
  breath: boolean;
  /** The line's start before a restamp, drawn as a dashed ghost. */
  wasMs: number | null;
  words?: readonly StripWord[];
  rtl: boolean;
  positionMs: () => number;
  sounding: boolean;
  onDragStart: (edge: StripEdge) => void;
  /** A raw, unsnapped running time; `fine` while Shift slows the drag. */
  onDrag: (edge: StripEdge, ms: number, fine: boolean) => void;
  onDragEnd: (edge: StripEdge) => void;
  onGhost: (edge: StripEdge) => void;
  onSeek: (ms: number) => void;
  onHandleKey: (edge: StripEdge, event: KeyboardEvent<HTMLElement>) => void;
  onRefocus: () => void;
}

/**
 * The tuner's waveform strip around the bound line: a ruler, the peaks on a canvas, the line's span with
 * its lead-in and breath, the stamps around it, the two handles and the play head. The play head and a
 * ghost start handle riding it are painted each frame outside React, so playback renders nothing. The
 * wheel zooms at the cursor. A right-to-left line runs time right to left; the ruler's labels still read
 * left to right.
 */
export function TunerStrip(p: TunerStripProps) {
  const t = useT();
  const { win, rtl, startMs, endMs, peaks } = p;
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const headRef = useRef<HTMLDivElement>(null);
  const ghostRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const ready = peaks.status === "ready" ? peaks.peaks : null;
  const durationMs = ready && ready.durationMs > 0 ? ready.durationMs : (p.durationMs ?? 0);

  const x = (ms: number) => (rtl ? width - xOf(ms, win, width) : xOf(ms, win, width));
  const clampX = (ms: number) => Math.min(width, Math.max(0, x(ms)));
  const inView = (ms: number) => ms >= win.startMs && ms <= win.startMs + win.lenMs;
  const spanEnd = endMs ?? p.runEndMs;

  const pointer = useStripPointer({ ...p, width, durationMs });

  const paint = useCallback(() => {
    const root = rootRef.current;
    const canvas = canvasRef.current;
    if (!root || !canvas) return;
    const style = getComputedStyle(root);
    const span = startMs != null && spanEnd != null ? { from: startMs, to: spanEnd } : null;
    paintWave(canvas, ready, win, span, rtl, { near: style.getPropertyValue("--ink-2").trim(), far: style.color });
  }, [ready, win, startMs, spanEnd, rtl]);

  const paintRef = useRef(paint);
  paintRef.current = paint;
  useLayoutEffect(() => paint(), [paint, width]);
  useEffect(() => subscribeTheme(paint), [paint]);

  // A move to a screen of another pixel density keeps the size but needs a sharper backing store.
  useEffect(() => {
    let media: MediaQueryList | null = null;
    const watch = () => {
      media?.removeEventListener("change", onChange);
      media = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
      media.addEventListener("change", onChange);
    };
    const onChange = () => {
      paintRef.current();
      watch();
    };
    watch();
    return () => media?.removeEventListener("change", onChange);
  }, []);

  // A height change (the compact strip) resizes the canvas without a new width, so the observer repaints too.
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    setWidth(root.clientWidth);
    const observer = new ResizeObserver(() => {
      setWidth(root.clientWidth);
      paintRef.current();
    });
    observer.observe(root);
    return () => observer.disconnect();
  }, []);

  // The wheel listener is native and non-passive so it can hold the pane still while it zooms.
  const wheel = useRef({ win, width, rtl, durationMs, onWin: p.onWin });
  wheel.current = { win, width, rtl, durationMs, onWin: p.onWin };
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const onWheel = (event: WheelEvent) => {
      const w = wheel.current;
      if (event.deltaY === 0 || w.width <= 0) return;
      event.preventDefault();
      const px = event.clientX - root.getBoundingClientRect().left;
      const anchor = w.win.startMs + ((w.rtl ? w.width - px : px) / w.width) * w.win.lenMs;
      w.onWin(zoomWindow(w.win, zoomFactor(event.deltaY < 0 ? 1 : -1), anchor, w.durationMs));
    };
    root.addEventListener("wheel", onWheel, { passive: false });
    return () => root.removeEventListener("wheel", onWheel);
  }, []);

  usePlayFrame(p.sounding, p.positionMs, (pos) => {
    for (const el of [headRef.current, p.ghostStart ? ghostRef.current : null]) {
      if (!el) continue;
      el.style.display = inView(pos) && width > 0 ? "" : "none";
      el.style.left = `${x(pos)}px`;
    }
  });

  const lead = startMs != null && p.leadMs > 0 ? { from: clampX(startMs - p.leadMs), to: clampX(startMs) } : null;
  const post = spanEnd != null && p.breath ? { from: clampX(spanEnd), to: clampX(spanEnd + BREATH_MS) } : null;
  const band = (b: { from: number; to: number }) => ({ left: Math.min(b.from, b.to), width: Math.abs(b.to - b.from) });

  const handleFor = (edge: StripEdge) => {
    const ghost = edge === "start" ? p.ghostStart : p.ghostEnd && endMs == null;
    const onHead = ghost && edge === "start";
    const ms = edge === "start" ? startMs : ghost ? p.runEndMs : endMs;
    const dragged = pointer.drag?.edge === edge;
    // A dragged handle stays mounted out of view, so its pointer capture survives a zoom mid-drag.
    if (!onHead && (ms == null || (!inView(ms) && !dragged))) return null;
    const handlers = pointer.handle(edge, ghost);
    const songEnd = durationMs > 0 ? durationMs : win.startMs + win.lenMs;
    const range =
      edge === "start"
        ? { min: p.bounds.prev?.at ?? 0, max: endMs ?? p.bounds.nextMs ?? songEnd }
        : { min: startMs ?? 0, max: p.bounds.nextMs ?? songEnd };
    return (
      <StripHandle
        key={`${edge}-${ghost ? "ghost" : "live"}`}
        edge={edge}
        ms={ghost ? null : ms}
        x={onHead || ms == null ? null : x(ms)}
        ghost={ghost}
        dragFromMs={dragged && pointer.drag ? pointer.drag.fromMs : null}
        stopped={p.stop != null}
        range={range}
        handleRef={onHead ? ghostRef : undefined}
        onKeyDown={(event) => p.onHandleKey(edge, event)}
        {...handlers}
      />
    );
  };

  const overlay =
    peaks.status === "loading"
      ? t((d) => d.lyricsEditor.tuneReading)
      : peaks.status === "none"
        ? t((d) => d.lyricsEditor.tuneNoWave)
        : startMs == null
          ? t((d) => d.lyricsEditor.tunePressEnter)
          : null;

  return (
    <div
      ref={rootRef}
      className={styles.strip}
      data-words={p.words ? "" : undefined}
      data-rtl={rtl ? "" : undefined}
      role="group"
      aria-label={t((d) => d.lyricsEditor.tuneStripLabel)}
      {...pointer.strip}
    >
      <div className={styles.ruler} aria-hidden="true">
        {width > 0
          ? rulerTicks(win).map((tick) => (
              <span key={tick.ms}>
                <i className={styles.tick} data-major={tick.major ? "" : undefined} style={{ left: x(tick.ms) }} />
                {tick.label ? (
                  <span className={styles.tickLabel} style={{ left: x(tick.ms) }}>
                    {tick.label}
                  </span>
                ) : null}
              </span>
            ))
          : null}
      </div>
      <div className={styles.lay}>
        {p.words && startMs != null ? (
          <div className={styles.wordLane} aria-hidden="true">
            {p.words.map((w) => {
              const b = band({ from: x(w.startMs), to: x(w.endMs) });
              return (
                <span
                  key={`${w.startMs}-${w.text}`}
                  className={styles.wordBlock}
                  dir="auto"
                  data-seed={w.seed ? "" : undefined}
                  style={{ left: b.left + 1, width: Math.max(2, b.width - 2) }}
                >
                  {w.text}
                </span>
              );
            })}
          </div>
        ) : null}
        <div className={styles.wave}>
          <canvas className={styles.canvas} ref={canvasRef} />
        </div>
        {width > 0 && startMs != null && spanEnd != null ? (
          <div
            className={styles.reg}
            data-open={p.openRun ? "" : undefined}
            style={band({ from: clampX(startMs), to: clampX(spanEnd) })}
            aria-hidden="true"
          />
        ) : null}
        {width > 0 && lead && lead.from !== lead.to ? (
          <div className={styles.pre} style={band(lead)} aria-hidden="true">
            {band(lead).width > BAND_LABEL_PX ? (
              <b className={styles.bandLabel}>{t((d) => d.lyricsEditor.tuneLeadIn)}</b>
            ) : null}
          </div>
        ) : null}
        {width > 0 && post && band(post).width > BREATH_MIN_PX ? (
          <div className={styles.post} style={band(post)} aria-hidden="true">
            {band(post).width > BAND_LABEL_PX ? (
              <b className={styles.bandLabel}>{t((d) => d.lyricsEditor.tuneBreath)}</b>
            ) : null}
          </div>
        ) : null}
        {width > 0 ? (
          <StripMarks win={win} width={width} rtl={rtl} x={x} marks={p.marks} bounds={p.bounds} stop={p.stop} wasMs={p.wasMs} />
        ) : null}
        {width > 0 ? handleFor("start") : null}
        {width > 0 ? handleFor("end") : null}
        <div ref={headRef} className={styles.head} aria-hidden="true" />
        {overlay ? (
          <div className={styles.overlay}>
            <span className={styles.overlayText}>{overlay}</span>
          </div>
        ) : null}
      </div>
    </div>
  );
}
