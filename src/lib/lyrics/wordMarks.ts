/*
 * Word stamps of one lyric line, framework-free. The file holds them as `<mm:ss.xx>` markers inside the
 * line, which the document carries as segments (`LyricsLine.words`, read as the file parser reads them):
 * each marker starts the segment after it. Here a marker is a mark, a time at a character offset of the
 * line's text, kept in file order with every one the file holds, so the segments come back exactly.
 *
 * The marks are the truth; the timing units are a view of them. A unit is a word spaces separate, a CJK
 * character, or a part a split or a mark cuts a word into. A mark starts the unit that holds the first
 * non-space character of its segment; a mark whose segment is only spaces, or empty, ends the unit before
 * it, as karaoke reads it. Editing a stamp sets, adds or removes one mark and touches no other.
 *
 * A text edit shifts every mark with the text around it. A mark never changes its role or its word: a
 * start is dropped when the edit changed its word, an end when its word changed or anything but spaces
 * now follows that word up to it. The edit is read as one change around the caret, so a tie between
 * repeated words goes to the copy at the caret.
 */

// -- Type Imports --
import type { LyricsLine, LyricsWord } from "../../types";

/** A word stamp: a file time in ms at a character offset of the line's text. */
export interface WordMark {
  at: number;
  ms: number;
}

/** A run of the text that times as one: a word, or one CJK character with the punctuation after it. */
interface Token {
  from: number;
  to: number;
}

/**
 * One timing unit of a line. `join` is set when no space comes before it (a CJK character, or a part
 * after a split); `split` when it begins inside a word. `endMs` is where it ends before a pause, or the
 * line's closing stamp on the last unit.
 */
export interface WordUnit {
  text: string;
  from: number;
  to: number;
  join: boolean;
  split: boolean;
  startMs: number | null;
  endMs: number | null;
}

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
const PUNCT = /\p{P}/u;
const SPACE = /\s/u;
const NON_SPACE = /\S/u;
// The first strong character of a right-to-left script decides the line's direction.
const STRONG = /[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]|\p{L}/u;
const RTL = /[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;

const isSpace = (text: string, at: number) => at >= 0 && at < text.length && SPACE.test(text[at]);

/** Whether a line reads right to left, by its first strong character. */
export function isRtl(text: string): boolean {
  const first = STRONG.exec(text);
  return first != null && RTL.test(first[0]);
}

/** The base runs of the text: words, and each CJK character holding the punctuation that follows it. */
function tokensOf(text: string): Token[] {
  const out: Token[] = [];
  let cur: (Token & { cjk: boolean }) | null = null;
  let at = 0;
  for (const ch of text) {
    const end = at + ch.length;
    if (SPACE.test(ch)) {
      cur = null;
    } else if (CJK.test(ch)) {
      cur = { from: at, to: end, cjk: true };
      out.push(cur);
    } else if (cur && (!cur.cjk || PUNCT.test(ch))) {
      cur.to = end;
    } else {
      cur = { from: at, to: end, cjk: false };
      out.push(cur);
    }
    at = end;
  }
  return out.map(({ from, to }) => ({ from, to }));
}

const tokenAt = (tokens: readonly Token[], at: number) => tokens.find((t) => at >= t.from && at < t.to);

/** The line's word stamps as marks, in file order; empty for a line without any. */
export function marksOf(line: LyricsLine): WordMark[] {
  const out: WordMark[] = [];
  let at = 0;
  for (const word of line.words) {
    if (word.time_ms != null) out.push({ at, ms: word.time_ms });
    at += word.text.length;
  }
  return out;
}

/**
 * The segments a line's text and marks save as: the untimed text before the first mark, then one segment
 * per mark, in order. Empty with no mark, so the line saves as plain text.
 */
export function wordsOf(text: string, marks: readonly WordMark[]): LyricsWord[] {
  if (marks.length === 0) return [];
  const out: LyricsWord[] = [];
  if (marks[0].at > 0) out.push({ time_ms: null, text: text.slice(0, marks[0].at) });
  marks.forEach((m, i) => {
    out.push({ time_ms: m.ms, text: text.slice(m.at, i + 1 < marks.length ? marks[i + 1].at : text.length) });
  });
  return out;
}

/** Whether the line carries any word stamp. */
export function hasWordStamps(line: LyricsLine): boolean {
  return line.words.some((w) => w.time_ms != null);
}

/** The first non-space offset of mark `i`'s segment, or null for a segment of spaces or nothing. */
function firstOf(text: string, marks: readonly WordMark[], i: number): number | null {
  const end = i + 1 < marks.length ? marks[i + 1].at : text.length;
  for (let q = marks[i].at; q < end; q++) if (NON_SPACE.test(text[q])) return q;
  return null;
}

/** The mark that starts the unit at `from`, if any. */
function startMark(text: string, marks: readonly WordMark[], from: number): number | null {
  for (let i = 0; i < marks.length; i++) if (firstOf(text, marks, i) === from) return i;
  return null;
}

/** The mark that ends the unit ending at `to`: the first mark of spaces or nothing before the next word. */
function endMark(text: string, marks: readonly WordMark[], to: number): number | null {
  let next = to;
  while (next < text.length && !NON_SPACE.test(text[next])) next++;
  const bound = next < text.length ? next : text.length + 1;
  for (let i = 0; i < marks.length; i++) {
    if (marks[i].at >= to && marks[i].at < bound && firstOf(text, marks, i) == null) return i;
  }
  return null;
}

/**
 * The timing units of a line. `splits` are extra cut points inside words, held by the editor until they
 * carry a stamp.
 */
export function unitsOf(line: LyricsLine, splits: readonly number[] = []): WordUnit[] {
  const { text } = line;
  const marks = marksOf(line);
  const firsts = marks.map((_, i) => firstOf(text, marks, i)).filter((q): q is number => q != null);
  const units: WordUnit[] = [];
  for (const token of tokensOf(text)) {
    const inner = [...splits, ...firsts].filter((c) => c > token.from && c < token.to);
    const bounds = [token.from, ...[...new Set(inner)].sort((a, b) => a - b), token.to];
    for (let i = 0; i + 1 < bounds.length; i++) {
      const prev = units[units.length - 1];
      units.push({
        text: text.slice(bounds[i], bounds[i + 1]),
        from: bounds[i],
        to: bounds[i + 1],
        join: prev != null && prev.to === bounds[i],
        split: i > 0,
        startMs: null,
        endMs: null,
      });
    }
  }
  units.forEach((u, i) => {
    const s = startMark(text, marks, u.from);
    u.startMs = s == null ? null : marks[s].ms;
    if (units[i + 1]?.join) return;
    const e = endMark(text, marks, u.to);
    u.endMs = e == null ? null : marks[e].ms;
  });
  return units;
}

// Inserts a mark after every mark at or before its offset, so it starts the segment from there.
function insert(marks: readonly WordMark[], mark: WordMark): WordMark[] {
  let i = 0;
  while (i < marks.length && marks[i].at <= mark.at) i++;
  return [...marks.slice(0, i), mark, ...marks.slice(i)];
}

/**
 * The segments of a line once the unit at `from` starts at `ms`, or has no stamp when `ms` is null. An
 * existing start mark takes the new time; a new one goes on the unit's first character, or on the space
 * before it when the line's other stamps sit there.
 */
export function withStart(line: LyricsLine, from: number, ms: number | null): LyricsWord[] {
  const { text } = line;
  const marks = marksOf(line);
  const own = startMark(text, marks, from);
  if (own != null) {
    const next = ms == null ? marks.filter((_, i) => i !== own) : marks.map((m, i) => (i === own ? { ...m, ms } : m));
    return wordsOf(text, next);
  }
  if (ms == null) return line.words;
  const spaced = marks.some((m, i) => {
    const q = firstOf(text, marks, i);
    return q != null && q > m.at;
  });
  if (spaced && isSpace(text, from - 1)) {
    const placed = insert(marks, { at: from - 1, ms });
    if (startMark(text, placed, from) === placed.findIndex((m) => m.at === from - 1 && m.ms === ms)) {
      return wordsOf(text, placed);
    }
  }
  return wordsOf(text, insert(marks, { at: from, ms }));
}

/**
 * The segments of a line once the unit ending at `to` ends at `ms`, or has no end when `ms` is null. Null
 * when the end cannot be written: a mark there would start the next word, which has no stamp of its own.
 */
export function withEnd(line: LyricsLine, to: number, ms: number | null): LyricsWord[] | null {
  const { text } = line;
  const marks = marksOf(line);
  const own = endMark(text, marks, to);
  if (own != null) {
    const next = ms == null ? marks.filter((_, i) => i !== own) : marks.map((m, i) => (i === own ? { ...m, ms } : m));
    return wordsOf(text, next);
  }
  if (ms == null) return line.words;
  // Before a mark at the same offset that starts the next word, so the end holds a blank segment.
  let i = 0;
  while (i < marks.length && (marks[i].at < to || (marks[i].at === to && firstOf(text, marks, i) == null))) i++;
  const placed = [...marks.slice(0, i), { at: to, ms }, ...marks.slice(i)];
  return endMark(text, placed, to) == null ? null : wordsOf(text, placed);
}

function commonPrefix(a: string, b: string): number {
  const n = Math.min(a.length, b.length);
  let i = 0;
  while (i < n && a[i] === b[i]) i++;
  return i;
}

function commonSuffix(a: string, b: string, limit: number): number {
  let i = 0;
  while (i < limit && a[a.length - 1 - i] === b[b.length - 1 - i]) i++;
  return i;
}

/**
 * The marks of `before` carried onto `after`, the same line after one text edit that left the caret at
 * `caret`. Every mark keeps its time and moves with the text around it; one that would no longer start
 * or end the same word is dropped.
 */
export function remapMarks(
  before: string,
  marks: readonly WordMark[],
  after: string,
  caret = after.length,
): WordMark[] {
  if (marks.length === 0) return [];
  if (before === after) return [...marks];
  const at = Math.max(0, Math.min(caret, after.length));
  const p = Math.min(commonPrefix(before, after), at);
  const s = commonSuffix(before, after, Math.min(after.length - at, before.length - p, after.length - p));
  const cut = before.length - s;
  const added = after.length - s;
  const shift = added - cut;

  // The old words that lost a character, and the new words that gained one.
  const hit = cut > p ? tokensOf(before).filter((o) => o.from < cut && o.to > p) : [];
  const newTokens = tokensOf(after);
  const touched = (t: Token) => {
    if (added > p && t.from < added && t.to > p) return true;
    const from = t.from < p ? t.from : t.from - shift;
    const to = t.to <= p ? t.to : t.to - shift;
    return hit.some((o) => o.from < to && o.to > from);
  };
  // A character kept by the edit, where it now stands; null for a deleted one.
  const mapChar = (q: number) => (q < p ? q : q >= cut ? q + shift : null);
  // A start mark inside the edit goes after the typed text, so that text joins the segment before; an
  // end mark there stays with the word before it.
  const mapStart = (a: number) => (a < p ? a : a >= cut ? a + shift : added);
  const mapEnd = (a: number) => (a < p ? a : a >= cut ? a + shift : p);
  // The token an old word is now, when the edit left it whole.
  const sameToken = (t: Token) => {
    const from = mapChar(t.from);
    const last = mapChar(t.to - 1);
    if (from == null || last == null) return undefined;
    const word = newTokens.find((n) => n.from === from);
    return word && word.to === last + 1 && !touched(word) ? word : undefined;
  };

  // Each kept mark with the character it starts, or for an end the word it ends.
  const oldTokens = tokensOf(before);
  const kept: Array<{ at: number; ms: number; first: number | null; ends: Token | undefined }> = [];
  marks.forEach((m, i) => {
    const q = firstOf(before, marks, i);
    if (q == null) {
      const word = oldTokens.filter((t) => t.to <= m.at).pop();
      const ends = word ? sameToken(word) : undefined;
      if (word && !ends) return;
      kept.push({ at: mapEnd(m.at), ms: m.ms, first: null, ends });
      return;
    }
    const nq = mapChar(q);
    const word = nq == null ? undefined : tokenAt(newTokens, nq);
    if (nq == null || !word || touched(word)) return;
    kept.push({ at: mapStart(m.at), ms: m.ms, first: nq, ends: undefined });
  });

  // A mark keeps its role and its word: a start still starts its character, an end still holds only
  // spaces right after the word it ended. One that no longer does is dropped, never moved past a word.
  // Marks settle from the last back, so each one's segment ends where the next one sits.
  const out: WordMark[] = [];
  for (let i = kept.length - 1; i >= 0; i--) {
    const k = kept[i];
    const limit = out.length > 0 ? out[0].at : after.length;
    let at = k.at;
    // Typed text between a start and its character goes to the segment before: the start moves up to the
    // spaces before its character.
    if (k.first != null) {
      let q = k.first - 1;
      while (q >= at && !NON_SPACE.test(after[q])) q--;
      if (q >= at) at = q + 1;
    }
    if (at > limit) continue;
    let q = at;
    while (q < limit && !NON_SPACE.test(after[q])) q++;
    if ((q < limit ? q : null) !== k.first) continue;
    if (k.first == null && newTokens.filter((t) => t.to <= at).pop() !== k.ends) continue;
    out.unshift({ at, ms: k.ms });
  }
  return out;
}

/** The segments of a line once its text becomes `text` with the caret at `caret`. */
export function remapWords(line: LyricsLine, text: string, caret?: number): LyricsWord[] {
  if (line.words.length === 0) return [];
  return wordsOf(text, remapMarks(line.text, marksOf(line), text, caret));
}

/** What a line's units are called: characters in a CJK line, parts once a word is split, else words. */
export function unitKind(units: readonly WordUnit[]): "chars" | "parts" | "words" {
  if (units.length > 0 && units.every((u) => CJK.test(u.text))) return "chars";
  return units.some((u) => u.split) ? "parts" : "words";
}

/**
 * The marks of `text` split at `at`, with `at`..`to` taken out: a mark before the cut stays on the line,
 * one at or after the selection goes to the new line, counted from its start. A mark before the cut
 * that starts a word after it goes with its word, to the new line's start.
 */
export function splitMarks(
  text: string,
  marks: readonly WordMark[],
  at: number,
  to = at,
): { upper: WordMark[]; lower: WordMark[] } {
  const below = marks.map((m, i) => m.at >= to || (m.at < at && (firstOf(text, marks, i) ?? -1) >= to));
  return {
    upper: marks.filter((m, i) => m.at < at && !below[i]),
    lower: marks.filter((_, i) => below[i]).map((m) => ({ at: Math.max(0, m.at - to), ms: m.ms })),
  };
}
