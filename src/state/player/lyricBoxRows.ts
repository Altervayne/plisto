/*
 * The rows the karaoke lyric box holds around the current line, each with its role: the previous line, the
 * current one and three next-up lines, plus the unseen rows a line change moves in or out of view. A row keeps
 * its index as it moves from role to role, so the box can glide it to its new place. Instrumental gaps never
 * show as a previous or next-up line; they only ever show as the current line.
 */

// -- Type Imports --
import type { LyricRow, LyricsTimeline } from "./lyricsTimeline";

const NEXT_ROLES = ["next1", "next2", "next3"] as const;

/**
 * Where a row sits in the box. `gone` is unseen above the previous line, `coming` unseen under the last
 * next-up line, and `idle` a gap next to the current row, unseen in the current line's place.
 */
export type SlotRole = "gone" | "prev" | "current" | "idle" | (typeof NEXT_ROLES)[number] | "coming";

export interface BoxSlot {
  row: number;
  role: SlotRole;
}

const lineBefore = (rows: LyricRow[], from: number): number => {
  for (let i = from; i >= 0; i--) if (!rows[i].gap) return i;
  return -1;
};

const lineAfter = (rows: LyricRow[], from: number): number => {
  for (let i = Math.max(from, 0); i < rows.length; i++) if (!rows[i].gap) return i;
  return -1;
};

/** The box's rows around `row`, top to bottom; -1 (before the first line) has no previous or current line. */
export function boxSlots(timeline: LyricsTimeline, row: number): BoxSlot[] {
  const { rows } = timeline;
  const slots: BoxSlot[] = [];
  const prev = lineBefore(rows, row - 1);
  if (prev >= 0) {
    const gone = lineBefore(rows, prev - 1);
    if (gone >= 0) slots.push({ row: gone, role: "gone" });
    slots.push({ row: prev, role: "prev" });
  }
  if (rows[row - 1]?.gap) slots.push({ row: row - 1, role: "idle" });
  if (rows[row]) slots.push({ row, role: "current" });
  if (rows[row + 1]?.gap) slots.push({ row: row + 1, role: "idle" });
  let at = row;
  for (const role of NEXT_ROLES) {
    at = lineAfter(rows, at + 1);
    if (at < 0) return slots;
    slots.push({ row: at, role });
  }
  const coming = lineAfter(rows, at + 1);
  if (coming >= 0) slots.push({ row: coming, role: "coming" });
  return slots;
}
