/*
 * The lyrics editor's text model, framework-free. The draft is the document's lines in file order, each
 * beside the line it came from, so a line the user never touched, or edited back to what it was, is the
 * original object again and the serializer writes it byte for byte. Only lyric lines are rows; tag lines
 * (`[ti:]`, `[offset:]`) ride along untouched between them. The offset is the draft's own value, written
 * back as the file's `[offset:]` line.
 *
 * Stamps belong to lines: typing inside a line keeps its stamps, a split keeps them on the first part,
 * a join keeps the first line's, and a removed line takes its own with it. Word stamps belong to words:
 * a text edit keeps those of the words it leaves alone and drops those of the words it changes. Pasted
 * LRC text brings its own stamps instead of staying literal. Every structural edit is one undo step; a
 * run of typing in one row is one step too, and so is each word timing edit.
 *
 * A gap (a stamped empty line) right after a line with one stamp is that line's end. It stays its own
 * entry, so the file keeps it as the blank timed line it is; only the views fold it into the line.
 */

// -- Utils Imports --
import { readPaste } from "./pasteLrc";
import { marksOf, remapWords, splitMarks, wordsOf } from "./wordMarks";
import type { PastedLine } from "./pasteLrc";

// -- Type Imports --
import type { LyricsDoc, LyricsLine, LyricsWord } from "../../types";

/** Where the caret stands: a row and a character offset in it. */
export interface Caret {
  row: number;
  at: number;
}

/** One line of the draft. `origin` is the document line it came from, null for a line the user added. */
export interface DraftEntry {
  line: LyricsLine;
  origin: LyricsLine | null;
}

interface Snapshot {
  entries: DraftEntry[];
  offsetMs: number;
  caret: Caret;
}

/**
 * The draft: the document it began from, its lines and offset now, and the undo and redo stacks. `caret`
 * is where an edit left the caret; `caretSeq` grows whenever the view must put it there (a split, a join,
 * an undo).
 */
export interface DraftModel {
  base: LyricsDoc;
  entries: DraftEntry[];
  offsetMs: number;
  past: Snapshot[];
  future: Snapshot[];
  // The row a run of typing is in, so the run is one undo step; null after any other edit.
  typing: number | null;
  caret: Caret | null;
  caretSeq: number;
}

const UNDO_DEPTH = 200;

/** One undo step, as an edit pushed it: the token a gesture names to fold its later edits into it. */
export type UndoStep = Snapshot;

/** The undo step an edit from `before` to `after` pushed, or null when it pushed none. */
export function pushedStep(before: DraftModel, after: DraftModel): UndoStep | null {
  const top = after.past[after.past.length - 1];
  return top != null && !before.past.includes(top) ? top : null;
}

// Whether an edit may fold into the step `merge`: only while that step is still the last one, so a
// gesture never joins a step another edit pushed, and an undo or any other edit ends the gesture.
const joins = (model: DraftModel, merge: UndoStep | null) =>
  merge != null && model.past[model.past.length - 1] === merge;

/**
 * Takes back `step` while it is still the last one, restoring the draft from before it with nothing to
 * redo, so a gesture that ended where it began leaves no step. Otherwise the draft is unchanged.
 */
export function dropStep(model: DraftModel, step: UndoStep | null): DraftModel {
  if (step == null || !joins(model, step)) return model;
  return { ...model, entries: step.entries, offsetMs: step.offsetMs, past: model.past.slice(0, -1), typing: null };
}

/** An empty document for a lyrics file that does not exist yet: UTF-8, LF, no BOM. */
export function newDoc(): LyricsDoc {
  return {
    lines: [],
    meta: { ar: null, ti: null, al: null, by: null, length: null, other: [] },
    offset_ms: 0,
    line_ending: "lf",
    final_newline: true,
    bom: false,
    encoding: "UTF-8",
    encoding_origin: "utf8",
    malformed: false,
    kind: "none",
  };
}

/** A clean draft of `doc`: every line its own origin, nothing to undo. */
export function draftOf(doc: LyricsDoc): DraftModel {
  return {
    base: doc,
    entries: doc.lines.map((line) => ({ line, origin: line })),
    offsetMs: doc.offset_ms,
    past: [],
    future: [],
    typing: null,
    caret: null,
    caretSeq: 0,
  };
}

/** A line the user added: rendered from its text, ending like the file. */
function addedLine(text: string, stamps: number[] = []): LyricsLine {
  return { raw: text, stamps, words: [], text, tag: null, edited: true, ending: null };
}

function addedEntry(pasted: PastedLine): DraftEntry {
  return { line: addedLine(pasted.text, pasted.stamps), origin: null };
}

function sameStamps(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((ms, i) => ms === b[i]);
}

function sameWords(a: readonly LyricsWord[], b: readonly LyricsWord[]): boolean {
  return a.length === b.length && a.every((w, i) => w.time_ms === b[i].time_ms && w.text === b[i].text);
}

// A line back to its origin's text, stamps and word stamps is the origin again, so it stays byte for byte.
function settle(entry: DraftEntry): DraftEntry {
  const { line, origin } = entry;
  if (
    origin &&
    line.text === origin.text &&
    sameStamps(line.stamps, origin.stamps) &&
    sameWords(line.words, origin.words)
  ) {
    return { line: origin, origin };
  }
  return entry;
}

// Text typed back to the origin's brings back the word stamps the typing took, unless word timing has
// since stamped something the origin does not hold.
function textWords(entry: DraftEntry, text: string, caret?: number): LyricsWord[] {
  const { line, origin } = entry;
  const words = remapWords(line, text, caret);
  if (origin && text === origin.text) {
    const had = marksOf(origin);
    const kept = marksOf({ ...line, words });
    if (kept.every((m) => had.some((o) => o.at === m.at && o.ms === m.ms))) return origin.words;
  }
  return words;
}

// An added line has no text as read, so its raw is its text. The caret, where the edit ended, decides
// which of two repeated words the edit changed.
function withLine(
  entry: DraftEntry,
  text: string,
  stamps = entry.line.stamps,
  caret?: number,
  words = textWords(entry, text, caret),
): DraftEntry {
  const raw = entry.origin ? entry.line.raw : text;
  return settle({ line: { ...entry.line, raw, text, stamps, words, edited: true }, origin: entry.origin });
}

/** The entry indices of the lyric lines, in order: row `i` is `entries[lyricRows(m)[i]]`. */
export function lyricRows(model: DraftModel): number[] {
  const rows: number[] = [];
  model.entries.forEach((e, i) => {
    if (e.line.tag == null) rows.push(i);
  });
  return rows;
}

/** The lyric lines as the editor shows them, one per row. */
export function rowLines(model: DraftModel): LyricsLine[] {
  return model.entries.filter((e) => e.line.tag == null).map((e) => e.line);
}

// Records the state before an edit, so undo returns to it with the caret where it was.
function remember(model: DraftModel, caret: Caret): Pick<DraftModel, "past" | "future"> {
  const past = [...model.past, { entries: model.entries, offsetMs: model.offsetMs, caret }];
  return { past: past.length > UNDO_DEPTH ? past.slice(-UNDO_DEPTH) : past, future: [] };
}

// A structural edit: one undo step, and the caret moves where the edit puts it.
function commit(
  model: DraftModel,
  entries: DraftEntry[],
  before: Caret,
  after: Caret,
  offsetMs = model.offsetMs,
): DraftModel {
  return {
    ...model,
    ...remember(model, before),
    entries,
    offsetMs,
    typing: null,
    caret: after,
    caretSeq: model.caretSeq + 1,
  };
}

// The rows with a blank one appended when the draft has none, so an empty file can be typed into.
function withRow(model: DraftModel, row: number): { entries: DraftEntry[]; rows: number[] } {
  const rows = lyricRows(model);
  if (row < rows.length) return { entries: model.entries, rows };
  const entries = [...model.entries, { line: addedLine(""), origin: null }];
  return { entries, rows: [...rows, entries.length - 1] };
}

/** The row's text is now `text`, typed with the caret ending at `at`. A run of typing is one undo step. */
export function editText(model: DraftModel, row: number, text: string, at: number): DraftModel {
  const rows = lyricRows(model);
  if (row >= rows.length && text === "") return model;
  const { entries: grown, rows: all } = withRow(model, row);
  const index = all[row];
  if (grown[index].line.text === text) return model;
  const entries = [...grown];
  entries[index] = withLine(entries[index], text, undefined, at);
  const run = model.typing === row;
  return {
    ...model,
    ...(run ? {} : remember(model, { row, at })),
    entries,
    typing: row,
    caret: { row, at },
  };
}

/**
 * Enter at `at` in a row: the text before the caret stays with the row and its stamps, the text after
 * becomes a new line with no line stamp, its words keeping theirs. `to` past `at` replaces a selection
 * first.
 */
export function splitRow(model: DraftModel, row: number, at: number, to = at): DraftModel {
  const { entries: grown, rows } = withRow(model, row);
  const index = rows[row];
  const text = grown[index].line.text;
  const entries = [...grown];
  const { upper, lower } = splitMarks(text, marksOf(grown[index].line), at, to);
  const head = text.slice(0, at);
  const tail = text.slice(to);
  entries[index] = withLine(entries[index], head, undefined, at, wordsOf(head, upper));
  entries.splice(index + 1, 0, { line: { ...addedLine(tail), words: wordsOf(tail, lower) }, origin: null });
  return commit(model, entries, { row, at }, { row: row + 1, at: 0 });
}

/**
 * Joins a row onto the one above it (Backspace at its start, Delete at the end of the upper row): the
 * upper row keeps its stamps and the lower row's go with it. An empty upper row is deleted instead, so
 * the lower row keeps its own time: removing a blank line or a gap never moves the next line's stamp.
 */
export function joinUp(model: DraftModel, row: number): DraftModel {
  const rows = lyricRows(model);
  if (row <= 0 || row >= rows.length) return model;
  const upper = rows[row - 1];
  const lower = rows[row];
  const upperText = model.entries[upper].line.text;
  const entries = [...model.entries];
  if (upperText === "") {
    entries.splice(upper, 1);
  } else {
    // The lower line's words keep the times they were sung at.
    const below = entries[lower].line;
    const marks = [
      ...marksOf(entries[upper].line),
      ...marksOf(below).map((m) => ({ at: m.at + upperText.length, ms: m.ms })),
    ];
    const text = upperText + below.text;
    // A split put back together with the same stamps reads as the file did, whatever spaces the split
    // moved a mark across.
    const { origin } = entries[upper];
    const had = origin ? marksOf(origin) : [];
    const same = had.length === marks.length && had.every((m, i) => m.ms === marks[i].ms);
    const words = origin && text === origin.text && same ? origin.words : wordsOf(text, marks);
    entries[upper] = withLine(entries[upper], text, undefined, undefined, words);
    entries.splice(lower, 1);
  }
  return commit(model, entries, { row, at: 0 }, { row: row - 1, at: upperText.length });
}

/**
 * Pastes text over the selection `from`..`to` of a row. The first pasted line joins the text before the
 * selection and the last the text after it; the lines between are new. Pasted LRC stamps are read, never
 * kept as text: a first line pasted at the row's start brings its stamps in place of the row's, anywhere
 * else the row keeps its own.
 */
export function pasteText(model: DraftModel, row: number, from: number, to: number, text: string): DraftModel {
  const pasted = readPaste(text, model.offsetMs);
  if (pasted.length === 0) return model;
  const { entries: grown, rows } = withRow(model, row);
  const index = rows[row];
  const current = grown[index].line;
  const before = current.text.slice(0, from);
  const after = current.text.slice(to);
  const first = pasted[0];
  const stamps = first.stamps.length > 0 && before === "" ? first.stamps : current.stamps;
  const entries = [...grown];
  if (pasted.length === 1) {
    entries[index] = withLine(entries[index], before + first.text + after, stamps, from + first.text.length);
    return commit(model, entries, { row, at: from }, { row, at: from + first.text.length });
  }
  const last = pasted[pasted.length - 1];
  entries[index] = withLine(entries[index], before + first.text, stamps, from + first.text.length);
  entries.splice(
    index + 1,
    0,
    ...pasted.slice(1, -1).map(addedEntry),
    addedEntry({ text: last.text + after, stamps: last.stamps }),
  );
  return commit(model, entries, { row, at: from }, { row: row + pasted.length - 1, at: last.text.length });
}

// The entries with rows `from`..`to` taken out, and where they stood.
function withoutRows(model: DraftModel, from: number, to: number): { entries: DraftEntry[]; at: number } {
  const rows = lyricRows(model);
  const lo = Math.max(0, Math.min(from, to));
  const hi = Math.min(rows.length - 1, Math.max(from, to));
  const gone = new Set(rows.slice(lo, hi + 1));
  return { entries: model.entries.filter((_, i) => !gone.has(i)), at: rows[lo] ?? model.entries.length };
}

/** Removes rows `from`..`to` and their stamps in one step. The file's tag lines stay. */
export function deleteRows(model: DraftModel, from: number, to: number): DraftModel {
  const lo = Math.min(from, to);
  const { entries } = withoutRows(model, from, to);
  const left = entries.filter((e) => e.line.tag == null).length;
  const row = Math.max(0, Math.min(lo, left - 1));
  return commit(model, entries, { row: lo, at: 0 }, { row, at: 0 });
}

/**
 * Replaces rows `from`..`to` with `text`, typed or pasted, as new lines: untimed unless the text is LRC
 * with its own stamps. Rows outside the range keep theirs, and the file's tag lines stay.
 */
export function replaceRows(model: DraftModel, from: number, to: number, text: string): DraftModel {
  const lo = Math.min(from, to);
  const pasted = readPaste(text, model.offsetMs);
  const { entries, at } = withoutRows(model, from, to);
  const placed = [...entries];
  placed.splice(at, 0, ...pasted.map(addedEntry));
  const last = pasted[pasted.length - 1];
  const after = { row: lo + Math.max(0, pasted.length - 1), at: last ? last.text.length : 0 };
  return commit(model, placed, { row: lo, at: 0 }, after);
}

/**
 * Replaces every row with the lyric lines of `doc`, as added lines keeping their stamps and word stamps.
 * A timed seed takes its offset, so it shows at the same times; an untimed one keeps the draft's.
 */
export function seedLines(model: DraftModel, doc: LyricsDoc): DraftModel {
  const tags = model.entries.filter((e) => e.line.tag != null);
  const seeded = doc.lines
    .filter((l) => l.tag == null)
    .map((l) => ({
      line: { ...addedLine(l.text, [...l.stamps]), words: l.words.map((w) => ({ ...w })) },
      origin: null,
    }));
  const timed = seeded.some((e) => e.line.stamps.length > 0);
  const offsetMs = timed ? doc.offset_ms : model.offsetMs;
  return commit(model, [...tags, ...seeded], { row: 0, at: 0 }, { row: 0, at: 0 }, offsetMs);
}

// A line moved in time takes its word stamps with it, so they stay on their words.
function withStamps(entry: DraftEntry, stamps: number[], shiftMs: number): DraftEntry {
  const words =
    shiftMs === 0
      ? entry.line.words
      : entry.line.words.map((w) => ({ ...w, time_ms: w.time_ms == null ? null : Math.max(0, w.time_ms + shiftMs) }));
  return settle({ line: { ...entry.line, stamps, words, edited: true }, origin: entry.origin });
}

/**
 * Sets a row's first stamp to `ms` in one step, and moves the caret to row `next`. A line with several
 * stamps keeps the others. An unchanged stamp is no step, only the caret move. A start at or past the
 * row's end drops the end in the same step. With `merge`, a step the same gesture pushed (see
 * `pushedStep`), the edit folds into it while it is still the last step, so a drag or a burst of nudges
 * undoes as one; otherwise it takes its own.
 */
export function stampRow(
  model: DraftModel,
  row: number,
  ms: number,
  next: number,
  merge: UndoStep | null = null,
): DraftModel {
  const rows = lyricRows(model);
  if (row < 0 || row >= rows.length) return model;
  const index = rows[row];
  const { stamps } = model.entries[index].line;
  if (stamps[0] === ms) {
    if (next === row) return model;
    return { ...model, typing: null, caret: { row: next, at: 0 }, caretSeq: model.caretSeq + 1 };
  }
  const end = endOf(model, row);
  const entries = [...model.entries];
  const shift = stamps.length > 0 ? ms - stamps[0] : 0;
  entries[index] = withStamps(entries[index], [ms, ...stamps.slice(1)], shift);
  let caretRow = next;
  if (end != null && ms >= entries[end].line.stamps[0]) {
    entries.splice(end, 1);
    // The end was row + 1, so the rows after it move up one.
    caretRow = shiftedRow(next, row + 1, -1);
  }
  if (joins(model, merge)) {
    return { ...model, entries, future: [], typing: null, caret: { row: caretRow, at: 0 }, caretSeq: model.caretSeq + 1 };
  }
  return commit(model, entries, { row, at: 0 }, { row: caretRow, at: 0 });
}

/** Whether a line is an instrumental gap: stamped, with no text. */
export function isGapLine(line: LyricsLine): boolean {
  return line.stamps.length > 0 && line.text.trim() === "";
}

/**
 * The entry index of a row's end, or null: the next lyric line when it is a gap with one stamp, after the
 * row's one stamp. Any other gap stands on its own, a gap with several stamps included.
 */
export function endOf(model: DraftModel, row: number): number | null {
  const rows = lyricRows(model);
  if (row < 0 || row + 1 >= rows.length) return null;
  const { line } = model.entries[rows[row]];
  if (line.stamps.length !== 1 || isGapLine(line)) return null;
  const end = model.entries[rows[row + 1]].line;
  return isGapLine(end) && end.stamps.length === 1 && end.stamps[0] > line.stamps[0] ? rows[row + 1] : null;
}

/**
 * Where a row's end may go, both bounds excluded: after its start and before the next stamp in the song,
 * null past the last one. Null for a row that cannot take an end: a gap, or a line with no stamp or several.
 */
export function endRange(model: DraftModel, row: number): { from: number; to: number | null } | null {
  const rows = lyricRows(model);
  if (row < 0 || row >= rows.length) return null;
  const { line } = model.entries[rows[row]];
  if (line.stamps.length !== 1 || isGapLine(line)) return null;
  const from = line.stamps[0];
  const own = endOf(model, row);
  let to: number | null = null;
  for (const i of rows) {
    if (i === rows[row] || i === own) continue;
    for (const ms of model.entries[i].line.stamps) {
      if (ms > from && (to == null || ms < to)) to = ms;
    }
  }
  return { from, to };
}

// A row after `row` moves one down when an entry is inserted right after it, one up when one is removed.
function shiftedRow(caretRow: number, row: number, by: 1 | -1): number {
  return caretRow > row ? caretRow + by : caretRow;
}

/**
 * Ends a row at `ms`: moves its end, else inserts a gap right after it. Refused outside `endRange`. The
 * caret stays on the highlighted row `caretRow`. With `merge`, a step the same gesture pushed, the edit
 * folds into it while it is still the last step (as in `stampRow`), so the stamp that started the line
 * and its end, or a whole drag, undo together.
 */
export function stampEnd(
  model: DraftModel,
  row: number,
  ms: number,
  caretRow = row,
  merge: UndoStep | null = null,
): DraftModel {
  const range = endRange(model, row);
  if (!range || ms <= range.from || (range.to != null && ms >= range.to)) return model;
  const rows = lyricRows(model);
  const end = endOf(model, row);
  const entries = [...model.entries];
  let after = caretRow;
  if (end != null) {
    if (entries[end].line.stamps[0] === ms) return model;
    entries[end] = withStamps(entries[end], [ms], 0);
  } else {
    entries.splice(rows[row] + 1, 0, { line: addedLine("", [ms]), origin: null });
    after = shiftedRow(caretRow, row, 1);
  }
  if (joins(model, merge)) {
    return { ...model, entries, future: [], typing: null, caret: { row: after, at: 0 }, caretSeq: model.caretSeq + 1 };
  }
  return commit(model, entries, { row: caretRow, at: 0 }, { row: after, at: 0 });
}

/**
 * Removes a row's end in one step; on a gap row with one stamp, the gap itself. A gap with several stamps
 * holds other breaks, so it stays. The caret stays on `row`.
 */
export function clearEnd(model: DraftModel, row: number): DraftModel {
  const rows = lyricRows(model);
  if (row < 0 || row >= rows.length) return model;
  const { line } = model.entries[rows[row]];
  if (isGapLine(line) && line.stamps.length > 1) return model;
  const gone = isGapLine(line) ? rows[row] : endOf(model, row);
  if (gone == null) return model;
  const entries = model.entries.filter((_, i) => i !== gone);
  const left = entries.filter((e) => e.line.tag == null).length;
  return commit(model, entries, { row, at: 0 }, { row: Math.min(row, Math.max(0, left - 1)), at: 0 });
}

// The timed lyric entry with the greatest first stamp at or before `ms` (a tie goes to the later line), and
// the first timed entry; -1 when there is none.
function timedAround(model: DraftModel, ms: number): { after: number; firstTimed: number } {
  let after = -1;
  let afterStamp = Number.NEGATIVE_INFINITY;
  let firstTimed = -1;
  model.entries.forEach((e, i) => {
    if (e.line.tag != null || e.line.stamps.length === 0) return;
    if (firstTimed < 0) firstTimed = i;
    const stamp = e.line.stamps[0];
    if (stamp <= ms && stamp >= afterStamp) {
      after = i;
      afterStamp = stamp;
    }
  });
  return { after, firstTimed };
}

/**
 * The entry index a line stamped `ms` goes before: directly after the lyric line with the greatest first
 * stamp at or before `ms` (a tie goes to the later line), else before the first timed line. With no timed
 * line at all it is the highlighted row `row`, the first pass over an untimed file.
 */
export function timedSlot(model: DraftModel, ms: number, row: number): number {
  const { after, firstTimed } = timedAround(model, ms);
  if (after >= 0) return after + 1;
  if (firstTimed >= 0) return firstTimed;
  const rows = lyricRows(model);
  return row < rows.length ? rows[row] : model.entries.length;
}

/**
 * The row sounding at `ms` that an end stamped there would close, or null: the line `timedSlot` places
 * `ms` after, read through its end when that is the entry found, and only when `ms` fits its `endRange`.
 */
export function endTarget(model: DraftModel, ms: number): number | null {
  const { after } = timedAround(model, ms);
  if (after < 0) return null;
  const rows = lyricRows(model);
  let row = rows.indexOf(after);
  if (row > 0 && endOf(model, row - 1) === after) row -= 1;
  const range = endRange(model, row);
  if (!range || ms <= range.from || (range.to != null && ms >= range.to)) return null;
  return row;
}

/**
 * Inserts an empty line stamped at `ms`, an instrumental gap, at its time (see `timedSlot`). `row` is the
 * highlighted row: the caret stays on it, one further down when the gap lands above it.
 */
export function insertGap(model: DraftModel, row: number, ms: number): DraftModel {
  const rows = lyricRows(model);
  const highlighted = row < rows.length ? rows[row] : model.entries.length;
  const slot = timedSlot(model, ms, row);
  const entries = [...model.entries];
  entries.splice(slot, 0, { line: addedLine("", [ms]), origin: null });
  return commit(model, entries, { row, at: 0 }, { row: slot <= highlighted ? row + 1 : row, at: 0 });
}

/**
 * Sets a row's word stamps in one step, leaving the caret on the row. Word timing writes through here; the
 * text and the line stamps stay. Unchanged words are no step. With `merge`, the edit folds into that step
 * while it is still the last one, as in `stampRow`.
 */
export function setRowWords(
  model: DraftModel,
  row: number,
  words: LyricsWord[],
  merge: UndoStep | null = null,
): DraftModel {
  const rows = lyricRows(model);
  if (row < 0 || row >= rows.length) return model;
  const index = rows[row];
  const entry = model.entries[index];
  if (sameWords(entry.line.words, words)) return model;
  const entries = [...model.entries];
  entries[index] = settle({ line: { ...entry.line, words, edited: true }, origin: entry.origin });
  if (joins(model, merge)) {
    return { ...model, entries, future: [], typing: null, caret: { row, at: 0 }, caretSeq: model.caretSeq + 1 };
  }
  return commit(model, entries, { row, at: 0 }, { row, at: 0 });
}

/** Sets the draft's offset in one step, leaving the caret on `row`. */
export function setOffset(model: DraftModel, offsetMs: number, row: number): DraftModel {
  if (offsetMs === model.offsetMs) return model;
  return commit(model, model.entries, { row, at: 0 }, { row, at: 0 }, offsetMs);
}

/** Steps back one edit, text and stamps together. */
export function undo(model: DraftModel): DraftModel {
  const last = model.past[model.past.length - 1];
  if (!last) return model;
  const caret = model.caret ?? last.caret;
  return {
    ...model,
    entries: last.entries,
    offsetMs: last.offsetMs,
    past: model.past.slice(0, -1),
    future: [...model.future, { entries: model.entries, offsetMs: model.offsetMs, caret }],
    typing: null,
    caret: last.caret,
    caretSeq: model.caretSeq + 1,
  };
}

/** Steps forward again after an undo. */
export function redo(model: DraftModel): DraftModel {
  const next = model.future[model.future.length - 1];
  if (!next) return model;
  const caret = model.caret ?? next.caret;
  return {
    ...model,
    entries: next.entries,
    offsetMs: next.offsetMs,
    past: [...model.past, { entries: model.entries, offsetMs: model.offsetMs, caret }],
    future: model.future.slice(0, -1),
    typing: null,
    caret: next.caret,
    caretSeq: model.caretSeq + 1,
  };
}

/** Whether the draft differs from the document it began from. */
export function isDirty(model: DraftModel): boolean {
  const { entries, base } = model;
  if (model.offsetMs !== base.offset_ms || entries.length !== base.lines.length) return true;
  return entries.some((e, i) => e.line !== base.lines[i]);
}

/** The document to save: the base with the draft's lines and offset; only changed lines carry `edited`. */
export function toDoc(model: DraftModel): LyricsDoc {
  return { ...model.base, lines: model.entries.map((e) => e.line), offset_ms: model.offsetMs };
}

/** Whether any row carries a stamp, so the editor shows the stamp gutter. */
export function isSynced(model: DraftModel): boolean {
  return rowLines(model).some((l) => l.stamps.length > 0);
}

/** The rows with text and no stamp in a synced draft. They save as they are. */
export function unstampedCount(model: DraftModel): number {
  if (!isSynced(model)) return 0;
  return rowLines(model).filter((l) => l.stamps.length === 0 && l.text.trim() !== "").length;
}

/** A stamp as the gutter shows it, `mm:ss.xx`, rounded to the hundredth like the file writes it. */
export function stampLabel(ms: number): string {
  const cs = Math.floor((Math.max(ms, 0) + 5) / 10);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${two(Math.floor(cs / 6000))}:${two(Math.floor(cs / 100) % 60)}.${two(cs % 100)}`;
}
