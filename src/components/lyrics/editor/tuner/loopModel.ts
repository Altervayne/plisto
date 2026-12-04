/*
 * The Lines pass loop's timing, in play time: the span it plays (the line's start less the lead-in, to its
 * end or the next line's start), the breath before it wraps, and what each frame does with the play head.
 * The span is read again every frame, so an edge moved while the loop runs takes effect at the next turn.
 */

/** The pause after the line before the loop wraps. */
export const BREATH_MS = 300;

/** The lead-in choices, in ms; 0 is Off. */
export const LEAD_CHOICES = [0, 1000, 2000] as const;
export type LeadMs = (typeof LEAD_CHOICES)[number];

/**
 * The loop turns this far before the reported song end: a missed frame or a length read longer than the
 * file still turns it before the audio runs out, and the main player never reaches the end of the track.
 */
export const SONG_EDGE_MS = 500;

/** A loop shorter than this from its lead-in to its turn is no loop: Play line waits. */
const MIN_LOOP_MS = 200;

/** The play head must stand this far before the turn for the next pass at it to count. */
const REARM_MS = 100;

/** How long a start may take to sound before silence counts as the user stopping it. */
const START_GRACE_MS = 1500;

/** What the loop plays: from the lead-in, through the line's end, and the point it wraps at. */
export interface LoopSpan {
  fromMs: number;
  endMs: number;
  wrapMs: number;
}

/** What a frame does: play on, go back to the lead-in, or stop at the end. */
export type LoopStep = "play" | "wrap" | "halt";

/**
 * The loop over a line from `startMs` to `endMs`; null while either is missing, or when the line sits so
 * close to or past the song end that the loop would have nothing to play. `durationMs` 0 is unknown.
 */
export function loopSpan(
  startMs: number | null,
  endMs: number | null,
  leadMs: number,
  durationMs: number,
): LoopSpan | null {
  if (startMs == null || endMs == null) return null;
  const fromMs = Math.max(0, startMs - leadMs);
  const wrap = endMs + BREATH_MS;
  const wrapMs = durationMs > 0 ? Math.min(wrap, durationMs - SONG_EDGE_MS) : wrap;
  if (endMs <= fromMs || startMs >= wrapMs || wrapMs - fromMs < MIN_LOOP_MS) return null;
  return { fromMs, endMs, wrapMs };
}

// Where the play head turns: the wrap with the loop on, the line's end with it off.
function turnOf(span: LoopSpan, loop: boolean): number {
  return loop ? span.wrapMs : Math.min(span.endMs, span.wrapMs);
}

/**
 * Whether the play head stands far enough before the turn to arm it. A clock that still reads the last
 * pass right after a wrap therefore cannot wrap twice.
 */
export function arms(posMs: number, span: LoopSpan, loop: boolean): boolean {
  return posMs < Math.max(span.fromMs + 1, turnOf(span, loop) - REARM_MS);
}

/** What the frame at `posMs` does, once the turn is armed. */
export function loopStep(posMs: number, span: LoopSpan, loop: boolean, armed: boolean): LoopStep {
  if (!armed || posMs < turnOf(span, loop)) return "play";
  return loop ? "wrap" : "halt";
}

/**
 * Whether the loop lets go of silent audio: once it was heard after its last start, or once the start
 * took longer than the grace to sound.
 */
export function letsGo(sounding: boolean, heard: boolean, sinceStartMs: number): boolean {
  return !sounding && (heard || sinceStartMs > START_GRACE_MS);
}
