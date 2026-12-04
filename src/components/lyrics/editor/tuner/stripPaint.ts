/*
 * Paints the tuner strip's waveform onto its canvas: one bar per few pixels from the window's per-column
 * peaks, nearer ink inside the line's span and farther ink outside it. Canvas cannot read theme tokens,
 * so the caller resolves both inks from the strip's computed style and repaints when the theme flips.
 */

// -- Utils Imports --
import { columns } from "./stripModel";

// -- Type Imports --
import type { StripPeaks, StripWindow } from "./stripModel";

/** The pixel pitch of the bars and the width of each. */
const BAR_PITCH = 3;
const BAR_WIDTH = 2;

/** The share of the half height a full-scale peak reaches, so the loudest bar never touches the edge. */
const HEADROOM = 0.92;

/** The two peak inks, resolved to concrete colors. */
export interface WaveInks {
  near: string;
  far: string;
}

/**
 * Paints `peaks` across the canvas for `win`, or a flat hairline when there are none. `span` (play-time
 * ms) takes the near ink; `rtl` runs time right to left.
 */
export function paintWave(
  canvas: HTMLCanvasElement,
  peaks: StripPeaks | null,
  win: StripWindow,
  span: { from: number; to: number } | null,
  rtl: boolean,
  inks: WaveInks,
): void {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext("2d");
  if (!ctx || w === 0 || h === 0) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  if (!peaks) {
    ctx.fillStyle = inks.far;
    ctx.globalAlpha = 0.5;
    ctx.fillRect(0, h / 2 - 0.5, w, 1);
    ctx.globalAlpha = 1;
    return;
  }

  const cols = Math.floor(w / BAR_PITCH);
  const { min, max } = columns(peaks, win, cols);
  const mid = h / 2;
  for (let c = 0; c < cols; c++) {
    const t = win.startMs + ((c + 0.5) / cols) * win.lenMs;
    const inside = span != null && t >= span.from && t <= span.to;
    const top = mid - max[c] * mid * HEADROOM;
    const bottom = mid - min[c] * mid * HEADROOM;
    // A floor height keeps a silent column visible as a dot rather than nothing.
    const barH = Math.max(1.5, bottom - top);
    const x = rtl ? w - c * BAR_PITCH - BAR_WIDTH : c * BAR_PITCH;
    ctx.fillStyle = inside ? inks.near : inks.far;
    ctx.globalAlpha = inside ? 0.95 : 0.7;
    ctx.fillRect(x, (top + bottom - barH) / 2, BAR_WIDTH, barH);
  }
  ctx.globalAlpha = 1;
}
