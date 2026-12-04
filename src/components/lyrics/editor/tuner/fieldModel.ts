/*
 * The tuner's fields, framework-free: how a field shows and reads a time, which key does what in a field
 * or on a handle, and the step sizes. Fields show play time (the file's stamp minus the offset) in the
 * stamp face the list uses, and take what stampInput reads.
 */

// -- Utils Imports --
import { stampLabel } from "../../../../lib/lyrics/draftModel";
import { parseStamp } from "../../../../lib/lyrics/stampInput";

/** The two edges of a line the tuner moves. */
export type Edge = "start" | "end";

/** The nudge buttons beside a field, in ms: two earlier, two later. */
export const NUDGE_STEPS = [-100, -10, 10, 100] as const;

const STEP_MS = 10;
const FINE_MS = 100;
const COARSE_MS = 1000;

/** What a key does in a field. `leave` hands focus back to the list. */
export type FieldAction = "apply" | "revert" | "leave";

/** A field's text read as a time: empty, not a time, or a play time in ms. */
export type Typed = { kind: "blank" } | { kind: "bad" } | { kind: "time"; playMs: number };

/**
 * The signed ms an arrow key moves a time: 10 ms, Shift 100 ms, Ctrl 1 s. Up and Right are later, Down and
 * Left earlier. Null for any other key, for the other axis, or with Alt held.
 */
export function arrowStep(
  e: { key: string; shiftKey: boolean; ctrlKey: boolean; metaKey: boolean; altKey: boolean },
  axis: "vertical" | "horizontal",
): number | null {
  if (e.altKey) return null;
  const later = axis === "vertical" ? "ArrowUp" : "ArrowRight";
  const earlier = axis === "vertical" ? "ArrowDown" : "ArrowLeft";
  if (e.key !== later && e.key !== earlier) return null;
  const size = e.ctrlKey || e.metaKey ? COARSE_MS : e.shiftKey ? FINE_MS : STEP_MS;
  return e.key === later ? size : -size;
}

/** The text a field shows for a stamp, in play time; empty with no stamp. */
export function fieldText(stampMs: number | null, offsetMs: number): string {
  return stampMs == null ? "" : stampLabel(stampMs - offsetMs);
}

/** Reads the text a person typed into a field. */
export function readTyped(text: string): Typed {
  if (text.trim() === "") return { kind: "blank" };
  const playMs = parseStamp(text);
  return playMs == null ? { kind: "bad" } : { kind: "time", playMs };
}

/** What a key does in a field, or null to leave it to the field. Tab leaves from the last field only. */
export function fieldKeyAction(key: string, shift: boolean, last: boolean): FieldAction | null {
  if (key === "Enter") return "apply";
  if (key === "Escape") return "revert";
  return key === "Tab" && !shift && last ? "leave" : null;
}

/** A move in seconds with its sign, as the message row words it: `+0.01 s`, `-0,10 s`. */
export function signedSeconds(ms: number, locale: string): string {
  const seconds = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    signDisplay: "always",
  }).format(ms / 1000);
  return `${seconds} s`;
}
