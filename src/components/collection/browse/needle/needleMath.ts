/*
 * The needle drop's geometry, pure. Lengths are in record diameters with the origin at the record's
 * centre at full pull, y down, so one set of numbers serves a 12-inch and a 7-inch. The pull runs from 0,
 * the record where the linger slides it, to 1, fully clear of the sleeve. The arm's needle sits at a
 * radius: the outermost groove is 0:00 and the innermost the track's end.
 */

// -- Unit Imports --
import { LINGER } from "../linger/lingerTiming";

// -- Type Imports --
import type { AlbumTrackRow } from "../../../../types";

/** Past this share of the pull the tonearm starts to show. */
export const ARM_SHOW = 0.6;

/** Let go at or past this share and the record rests fully out; before it, it slides back. */
export const PULL_REST = 0.8;

/** The tonearm: its pivot from the record's centre and its length. */
export const ARM = { px: 0.6206, py: -0.4255, length: 0.6738 } as const;

/** The groove band and the radius the arm rests at, off the record. */
export const GROOVES = { outer: 0.4858, inner: 0.1738, rest: 0.6241 } as const;

/**
 * How far the full pull moves the record past its linger slide, in record widths. A 12-inch ends just
 * clear of its sleeve; a 7-inch sits deeper in its sleeve and travels a little further.
 */
export function pullSpan(single: boolean): number {
  return single ? 0.6528 : 0.64;
}

const clamp = (v: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, v));

/** The pull after the pointer moved `dx` pixels from where it took the record at `from`. */
export function pullAt(from: number, dx: number, spanPx: number): number {
  if (spanPx <= 0) return from;
  return clamp(from + dx / spanPx, 0, 1);
}

/** Where the record goes when let go: fully out, or back to the linger slide. */
export const settlePull = (pull: number): 0 | 1 => (pull >= PULL_REST ? 1 : 0);

/** Whether the rim shows its arc: while the record moves between the slide and the rest. */
export const rimHintOn = (pull: number): boolean => pull > 0.04 && pull < 0.9;

/** The tonearm's opacity for a pull: hidden until ARM_SHOW, full at the end. */
export const armOpacity = (pull: number): number =>
  clamp((pull - ARM_SHOW) / (1 - ARM_SHOW), 0, 1);

/** The radius a dragged arm takes: never inside the label, never further out than its rest. */
export const armRadius = (r: number): number =>
  clamp(r, GROOVES.inner, GROOVES.rest);

/** Whether the needle at radius `r` sits on the grooves, where a drop plays. */
export const onGrooves = (r: number): boolean =>
  r >= GROOVES.inner && r <= GROOVES.outer;

/** The needle's tip and the arm's angle for a radius; the arm swings about its pivot. */
export function needleAt(r: number): { x: number; y: number; angle: number } {
  const pl = Math.hypot(ARM.px, ARM.py);
  const toPivot = Math.atan2(ARM.py, ARM.px);
  const q = clamp(
    (r * r - pl * pl - ARM.length * ARM.length) / (2 * ARM.length * pl),
    -1,
    1,
  );
  const angle = toPivot + Math.acos(q);
  return {
    x: ARM.px + ARM.length * Math.cos(angle),
    y: ARM.py + ARM.length * Math.sin(angle),
    angle,
  };
}

/** The track time under radius `r`. An unknown or empty length reads 0. */
export function secsAt(r: number, durationSecs: number | null): number {
  if (durationSecs == null || durationSecs <= 0) return 0;
  const share = (GROOVES.outer - r) / (GROOVES.outer - GROOVES.inner);
  return clamp(share, 0, 1) * durationSecs;
}

/** The radius that plays from `secs`, the inverse of `secsAt`. */
export function radiusAt(secs: number, durationSecs: number | null): number {
  if (durationSecs == null || durationSecs <= 0) return GROOVES.outer;
  return (
    GROOVES.outer -
    clamp(secs / durationSecs, 0, 1) * (GROOVES.outer - GROOVES.inner)
  );
}

export type NeedleTrack = Pick<
  AlbumTrackRow,
  "track_id" | "source_path" | "duration_secs" | "missing_at"
>;

const playable = (t: NeedleTrack) =>
  t.missing_at == null && t.source_path !== "";

/**
 * The track the grooves span: the snippet's track when it is one of the album's playable tracks, else
 * the album's first playable track. Null when none can play.
 */
export function needleTrack<T extends NeedleTrack>(
  tracks: readonly T[],
  snippetTrackId: number | null,
): T | null {
  const heard = tracks.find(
    (t) => t.track_id === snippetTrackId && playable(t),
  );
  return heard ?? tracks.find(playable) ?? null;
}

/**
 * The snippet a drop at `startSecs` plays: today's length, 12 to 15 seconds, never past the end, and at
 * least a second of sound however late the drop. `rand` returns [0, 1).
 */
export function needleSpan(
  startSecs: number,
  durationSecs: number | null,
  rand: () => number,
): { startSecs: number; lengthSecs: number } {
  const span =
    LINGER.snippetMinSecs +
    rand() * (LINGER.snippetMaxSecs - LINGER.snippetMinSecs);
  if (durationSecs == null || durationSecs <= 0)
    return { startSecs: Math.max(0, startSecs), lengthSecs: span };
  const start = clamp(startSecs, 0, Math.max(0, durationSecs - 1));
  return { startSecs: start, lengthSecs: Math.min(span, durationSecs - start) };
}
