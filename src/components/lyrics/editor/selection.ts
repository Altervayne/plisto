/*
 * The timing list's selection signal: a sequence that grows only when the highlight moves to another line,
 * and why it moved. Rows renumbered under an unmoved highlight (an end inserted or removed above it) leave
 * it alone, so whatever follows the highlight can tell a choice from a renumbering.
 */

/** Why the highlight moved: the user picked a line (click, arrows, Backspace, undo, redo), or a stamp advanced it. */
export type SelectionKind = "pick" | "advance";

export interface Selection {
  seq: number;
  kind: SelectionKind;
}

/** What follows the highlight does on a new signal: keep its line, follow an advance quietly, or move and say so. */
export type Rebind = "keep" | "follow" | "announce";

/** The selection once the highlight goes from list index `from` to `to`; unchanged when it did not move. */
export function moveSelection(sel: Selection, from: number, to: number, kind: SelectionKind): Selection {
  return from === to ? sel : { seq: sel.seq + 1, kind };
}

/** How a follower that last saw sequence `seenSeq` answers `now`. */
export function rebindOf(seenSeq: number, now: Selection): Rebind {
  if (now.seq === seenSeq) return "keep";
  return now.kind === "advance" ? "follow" : "announce";
}
