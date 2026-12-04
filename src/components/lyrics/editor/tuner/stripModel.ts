/*
 * The tuner strip geometry, framework-free so it stays testable. The strip shows a window of the song
 * (start and length in play-time ms) across a pixel width; every mapping, zoom, ruler tick, edge pan, drag
 * delta and per-column peak lives here as a pure function the strip component calls.
 */

// -- Utils Imports --
import { ZOOM_STEP } from "../../../splice/zoomModel";

/** The narrowest and widest window the zoom reaches, in ms. */
export const MIN_WINDOW_MS = 1500;
export const MAX_WINDOW_MS = 24000;

/** The window a fit starts from, and the room it adds around a line longer than that. */
export const FIT_WINDOW_MS = 6000;
export const FIT_PAD_MS = 2000;

/** A drag within this many pixels of a strip edge pans the window. */
export const EDGE_PAN_PX = 20;

/** A fine drag moves the value by this fraction of the cursor travel. */
export const FINE_DRAG = 0.2;

/** The visible slice of the song: its left edge and its length, both in ms. */
export interface StripWindow {
  startMs: number;
  lenMs: number;
}

/** Min and max sample per bucket (signed 8-bit), evenly spaced across the song. */
export interface StripPeaks {
  min: ArrayLike<number>;
  max: ArrayLike<number>;
  durationMs: number;
}

/** One ruler tick; `label` is set on major ticks only. */
export interface RulerTick {
  ms: number;
  major: boolean;
  label: string | null;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** The left edge for a window of `lenMs`, kept inside the song. A song shorter than the window pins to 0. */
function clampStart(startMs: number, lenMs: number, durationMs: number): number {
  const max = durationMs > 0 ? Math.max(0, durationMs - lenMs) : Infinity;
  return clamp(startMs, 0, max);
}

/**
 * The window that frames a line: 6 s centred on the span, widened to span + 2 s when longer, never past the
 * zoom ceiling. A null span (an unstamped line) centres on the play head.
 */
export function fitWindow(
  span: { startMs: number; endMs: number } | null,
  headMs: number,
  durationMs: number,
): StripWindow {
  if (!span) {
    return { startMs: clampStart(headMs - FIT_WINDOW_MS / 2, FIT_WINDOW_MS, durationMs), lenMs: FIT_WINDOW_MS };
  }
  const lenMs = clamp(Math.max(FIT_WINDOW_MS, span.endMs - span.startMs + FIT_PAD_MS), MIN_WINDOW_MS, MAX_WINDOW_MS);
  const centre = (span.startMs + span.endMs) / 2;
  return { startMs: clampStart(centre - lenMs / 2, lenMs, durationMs), lenMs };
}

/** The factor one zoom step scales the window length by: below 1 zooms in, above 1 zooms out. */
export function zoomFactor(dir: 1 | -1): number {
  return dir > 0 ? 1 / ZOOM_STEP : ZOOM_STEP;
}

/** Scales the window length by `factor`, holding `anchorMs` at the same fraction of the strip. */
export function zoomWindow(win: StripWindow, factor: number, anchorMs: number, durationMs: number): StripWindow {
  const lenMs = clamp(win.lenMs * factor, MIN_WINDOW_MS, MAX_WINDOW_MS);
  const ratio = win.lenMs > 0 ? (anchorMs - win.startMs) / win.lenMs : 0.5;
  return { startMs: clampStart(anchorMs - ratio * lenMs, lenMs, durationMs), lenMs };
}

/** The pixel column of a time. A zero-width strip maps everything to 0. */
export function xOf(ms: number, win: StripWindow, widthPx: number): number {
  if (widthPx <= 0 || win.lenMs <= 0) return 0;
  return ((ms - win.startMs) / win.lenMs) * widthPx;
}

/** The time under a pixel column. A zero-width strip reads as the window start. */
export function tOf(px: number, win: StripWindow, widthPx: number): number {
  if (widthPx <= 0) return win.startMs;
  return win.startMs + (px / widthPx) * win.lenMs;
}

/** Whole-ms to "m:ss", with ".5" on a half second. */
function tickLabel(ms: number): string {
  const secs = Math.floor(ms / 1000);
  const half = ms % 1000 === 500 ? ".5" : "";
  return `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}${half}`;
}

/**
 * Ruler ticks for the window: the step is 0.25 / 0.5 / 1 / 2 s and majors (labelled) fall every
 * 0.5 / 1 / 2 / 4 s, by window length. Integer ms throughout, so ticks never drift.
 */
export function rulerTicks(win: StripWindow): RulerTick[] {
  const len = win.lenMs;
  const step = len <= 3000 ? 250 : len <= 8000 ? 500 : len <= 16000 ? 1000 : 2000;
  const major = step * 2;
  const end = win.startMs + len;
  const ticks: RulerTick[] = [];
  for (let k = Math.ceil(win.startMs / step); k * step <= end; k++) {
    const ms = k * step;
    const isMajor = ms % major === 0;
    ticks.push({ ms, major: isMajor, label: isMajor ? tickLabel(ms) : null });
  }
  return ticks;
}

/**
 * Pans the window so a dragged handle at `xPx` stays clear of the strip edges (EDGE_PAN_PX). The window
 * moves by exactly the overshoot, clamped to the song; a zero-width strip never pans.
 */
export function panToKeep(win: StripWindow, xPx: number, widthPx: number, durationMs: number): StripWindow {
  if (widthPx <= 0) return win;
  const msPerPx = win.lenMs / widthPx;
  let shiftPx = 0;
  if (xPx > widthPx - EDGE_PAN_PX) shiftPx = xPx - (widthPx - EDGE_PAN_PX);
  else if (xPx < EDGE_PAN_PX) shiftPx = xPx - EDGE_PAN_PX;
  if (shiftPx === 0) return win;
  const startMs = clampStart(win.startMs + shiftPx * msPerPx, win.lenMs, durationMs);
  return startMs === win.startMs ? win : { startMs, lenMs: win.lenMs };
}

/**
 * The raw (unsnapped) value of a dragged edge after `dxPx` more cursor travel. Fine (Shift) moves a fifth
 * as far. The caller keeps the running value so sub-pixel travel is never lost.
 */
export function dragMs(accMs: number, dxPx: number, win: StripWindow, widthPx: number, fine: boolean): number {
  if (widthPx <= 0) return accMs;
  return accMs + (dxPx / widthPx) * win.lenMs * (fine ? FINE_DRAG : 1);
}

/**
 * The min / max per pixel column for the window, scaled to -1..1. A column spanning several buckets takes
 * their extremes; one narrower than a bucket reads the bucket at its left edge. Outside the song is 0.
 */
export function columns(
  peaks: StripPeaks,
  win: StripWindow,
  cols: number,
): { min: Float32Array; max: Float32Array } {
  const n = Math.max(0, Math.floor(cols));
  const min = new Float32Array(n);
  const max = new Float32Array(n);
  const count = Math.min(peaks.min.length, peaks.max.length);
  if (n === 0 || count === 0 || peaks.durationMs <= 0) return { min, max };
  const perMs = count / peaks.durationMs;
  for (let c = 0; c < n; c++) {
    const t0 = win.startMs + (c / n) * win.lenMs;
    const t1 = win.startMs + ((c + 1) / n) * win.lenMs;
    if (t1 <= 0 || t0 >= peaks.durationMs) continue;
    const lo = clamp(Math.floor(t0 * perMs), 0, count - 1);
    const hi = clamp(Math.max(lo + 1, Math.ceil(t1 * perMs)), lo + 1, count);
    let lowest = 127;
    let highest = -127;
    for (let b = lo; b < hi; b++) {
      if (peaks.min[b] < lowest) lowest = peaks.min[b];
      if (peaks.max[b] > highest) highest = peaks.max[b];
    }
    min[c] = Math.max(-1, lowest / 127);
    max[c] = Math.min(1, highest / 127);
  }
  return { min, max };
}
