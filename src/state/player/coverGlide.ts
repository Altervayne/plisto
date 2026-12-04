/*
 * The frame glide of a cover-position move. The frame the visualizers center on is the cover tile when
 * centered and an invisible anchor in the corner, so a move hands the frame to another element at once.
 * The tile itself starts its move from where it was, which would drag the frame through the corner; the
 * glide instead carries the frame straight from its old resting rect to its new one, over the move's own
 * duration and easing. Glides are kept per frame ref, and a finished one reads as none, so at rest the
 * frame is the measured rect exactly.
 */

// -- Type Imports --
import type { VisRect } from "../../visRuntime/protocol";

/** One glide, with rects in viewport px and times on the `performance.now()` clock. */
export interface CoverGlide {
  from: VisRect;
  to: VisRect;
  start: number;
  duration: number;
  ease: (t: number) => number;
}

// The CSS easing keywords, as their cubic-bezier control points.
const KEYWORDS: Record<string, [number, number, number, number]> = {
  linear: [0, 0, 1, 1],
  ease: [0.25, 0.1, 0.25, 1],
  "ease-in": [0.42, 0, 1, 1],
  "ease-out": [0, 0, 0.58, 1],
  "ease-in-out": [0.42, 0, 0.58, 1],
};

/** The CSS `cubic-bezier(x1, y1, x2, y2)` curve as a function of progress in 0..1. */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): (t: number) => number {
  const at = (p1: number, p2: number, s: number) => 3 * p1 * s * (1 - s) ** 2 + 3 * p2 * s * s * (1 - s) + s ** 3;
  return (t) => {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    // x is monotonic in s on 0..1, so bisection always finds the parameter for this progress.
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      if (at(x1, x2, mid) < t) lo = mid;
      else hi = mid;
    }
    return at(y1, y2, (lo + hi) / 2);
  };
}

/** A CSS easing value as a curve: a cubic-bezier or a keyword, else the fallback string's curve. */
export function easeOf(css: string, fallback: string): (t: number) => number {
  const parse = (value: string) => {
    const v = value.trim();
    if (KEYWORDS[v]) return KEYWORDS[v];
    const m = v.match(/^cubic-bezier\(([^)]*)\)$/);
    if (!m) return null;
    const n = m[1].split(",").map(Number);
    return n.length === 4 && n.every(Number.isFinite) ? (n as [number, number, number, number]) : null;
  };
  const points = parse(css) ?? parse(fallback) ?? KEYWORDS.linear;
  return cubicBezier(...points);
}

/** The glide's rect at `now`, or null once it has ended. */
export function glideRect(glide: CoverGlide, now: number): VisRect | null {
  const t = glide.duration > 0 ? (now - glide.start) / glide.duration : 1;
  if (t >= 1) return null;
  const k = glide.ease(Math.max(0, t));
  return glide.from.map((v, i) => v + (glide.to[i] - v) * k) as VisRect;
}

const glides = new WeakMap<object, CoverGlide>();

/** Starts a glide of the frame held by `frame`; a glide that goes nowhere clears it instead. */
export function startCoverGlide(frame: object, glide: CoverGlide): void {
  if (glide.from.every((v, i) => v === glide.to[i])) glides.delete(frame);
  else glides.set(frame, glide);
}

/** Where the frame held by `frame` is drawn at `now` while it glides, in viewport px; null at rest. */
export function coverGlideAt(frame: object, now: number): VisRect | null {
  const glide = glides.get(frame);
  if (!glide) return null;
  const rect = glideRect(glide, now);
  if (!rect) glides.delete(frame);
  return rect;
}
