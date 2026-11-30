// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { marksOf, remapMarks, remapWords, unitsOf, withStart, wordsOf } from "./wordMarks";
import { draftOf, editText, joinUp, newDoc, rowLines, splitRow, toDoc } from "./draftModel";
import { buildSweep } from "../../state/player/karaokeSweep";

// -- Type Imports --
import type { WordMark } from "./wordMarks";
import type { LyricsLine, LyricsWord } from "../../types";

// The file parser's reading of a body, as `lrc.rs` `parse_words` does it: each marker starts the segment
// after it, with one to three fraction digits after "." or ":".
function parseWords(body: string): LyricsWord[] {
  const out: LyricsWord[] = [];
  let cur: LyricsWord = { time_ms: null, text: "" };
  let found = false;
  let rest = body;
  while (rest.length > 0) {
    const m = /^<(\d{1,9}):(\d{1,2})(?:[.:](\d{1,3}))?>/.exec(rest);
    if (m) {
      if (cur.time_ms != null || cur.text !== "") out.push(cur);
      const frac = m[3] ? Number(m[3]) * 10 ** (3 - m[3].length) : 0;
      cur = { time_ms: Number(m[1]) * 60_000 + Number(m[2]) * 1000 + frac, text: "" };
      rest = rest.slice(m[0].length);
      found = true;
      continue;
    }
    const first = [...rest][0].length;
    const next = rest.indexOf("<", first);
    const k = next < 0 ? rest.length : next;
    cur.text += rest.slice(0, k);
    rest = rest.slice(k);
  }
  if (!found) return [];
  if (cur.time_ms != null || cur.text !== "") out.push(cur);
  return out;
}

const two = (n: number) => String(n).padStart(2, "0");
const lrcTime = (ms: number) => {
  const cs = Math.floor((Math.max(ms, 0) + 5) / 10);
  return `${two(Math.floor(cs / 6000))}:${two(Math.floor(cs / 100) % 60)}.${two(cs % 100)}`;
};
const render = (words: readonly LyricsWord[]) =>
  words.map((w) => (w.time_ms == null ? "" : `<${lrcTime(w.time_ms)}>`) + w.text).join("");

function lineOf(body: string, stamp = 12_000): LyricsLine {
  const words = parseWords(body);
  const text = words.map((w) => w.text).join("");
  return { raw: `[${lrcTime(stamp)}]${body}`, stamps: [stamp], words, text, tag: null, edited: false, ending: null };
}

const starts = (l: LyricsLine) => unitsOf(l).map((u) => [u.text, u.startMs]);
const edited = (l: LyricsLine, text: string, caret: number): LyricsLine => ({
  ...l,
  text,
  words: remapWords(l, text, caret),
});
const docOf = (l: LyricsLine) => ({ ...newDoc(), lines: [l], kind: "words" as const });

// The layouts the probes read: spaced markers, tabs, closing markers, several markers in one gap, CJK.
const CASES: Record<string, string> = {
  wiki: " <00:12.04> When <00:12.16> the <00:12.82> truth",
  multiSpaceTab: "\t<00:12.04>   When \t <00:12.16>\t\tthe   <00:12.82>  truth  ",
  trailing: "<00:12.04>When <00:12.16>the <00:12.82>truth <00:13.50>",
  trailingSpaced: " <00:12.04> When <00:12.16> the <00:13.50> ",
  beforeFirst: "<00:11.90>   When <00:12.16>the",
  twoInGap: "<00:12.04>When <00:12.10> <00:12.16>the",
  twoInGapSpaced: " <00:12.04> When <00:12.10>   <00:12.16> the",
  threeInGap: "<00:12.04>When <00:12.08> <00:12.10> <00:12.16>the",
  twoBeforeFirst: "<00:11.50> <00:11.90>When <00:12.16>the",
  cjkSpaced: " <00:12.04> \u591C <00:12.16> \u7A7A <00:12.30> \u306B",
  cjkSpacedPunct: "<00:12.04>\u591C\u3001 <00:12.16>\u7A7A",
};

describe("the probe layouts", () => {
  for (const [name, body] of Object.entries(CASES)) {
    it(`${name}: reads every word stamp karaoke sweeps`, () => {
      const l = lineOf(body);
      const sweep = buildSweep(l, 12_000, 15_000, 0).filter((w) => w.text.trim() !== "");
      for (const u of unitsOf(l).filter((x) => x.startMs != null)) {
        expect(sweep.some((w) => w.text.trim().startsWith(u.text) && w.from === u.startMs)).toBe(true);
      }
      expect(render(l.words)).toBe(body);
    });

    it(`${name}: restamping a word with its own time changes no byte`, () => {
      const l = lineOf(body);
      for (const u of unitsOf(l)) {
        if (u.startMs != null) expect(render(withStart(l, u.from, u.startMs))).toBe(body);
      }
    });

    it(`${name}: a split at any offset and the join back give the line as read`, () => {
      const l = lineOf(body);
      // A split at the very start leaves an empty first line, which the join removes, keeping its own.
      for (let at = 1; at <= l.text.length; at++) {
        const joined = joinUp(splitRow(draftOf(docOf(l)), 0, at), 1);
        expect(toDoc(joined).lines[0]).toBe(l);
      }
    });
  }
});

describe("the probe edits", () => {
  it("a typo in the first spaced word drops only its stamp, the others in place", () => {
    expect(render(remapWords(lineOf(CASES.wiki), "  Whem  the  truth", 6))).toBe("  Whem <00:12.16> the <00:12.82> truth");
  });

  it("R1: a word typed in a gap drops the gap's end marker, which would no longer end its word", () => {
    expect(render(remapWords(lineOf(CASES.twoInGap), "When x the", 6))).toBe("<00:12.04>When x <00:12.16>the");
  });

  it("R1: a retyped word loses its stamp, and the gap marker before it, now ending nothing, goes too", () => {
    const l = edited(lineOf(CASES.twoInGap), "When  thx", 9);
    expect(starts(l)).toEqual([
      ["When", 12_040],
      ["thx", null],
    ]);
    expect(marksOf(l).map((m) => m.ms)).toEqual([12_040]);
  });

  it("R2: the end markers of a retyped word go with its stamp, and one before the first word stays", () => {
    const three = edited(lineOf(CASES.threeInGap), "Whem   the", 4);
    expect(marksOf(three).map((m) => m.ms)).toEqual([12_160]);
    const before = edited(lineOf(CASES.twoBeforeFirst), " When thx", 9);
    expect(marksOf(before).map((m) => m.ms)).toEqual([11_500, 11_900]);
    expect(starts(before)[0]).toEqual(["When", 11_900]);
  });

  it("R3: a split before a word sends its spaced marker down with it, and the join is byte for byte", () => {
    const l = lineOf(CASES.twoInGapSpaced);
    const split = splitRow(draftOf(docOf(l)), 0, l.text.indexOf("the"));
    expect(marksOf(rowLines(split)[0]).map((m) => m.ms)).toEqual([12_040, 12_100]);
    expect(render(rowLines(split)[1].words)).toBe("<00:12.16>the");
    expect(toDoc(joinUp(split, 1)).lines[0]).toBe(l);
  });

  it("an edit in a CJK line drops only the edited character's stamp", () => {
    expect(starts(edited(lineOf(CASES.cjkSpaced), "  \u591C  \u96F2  \u306B", 6))).toEqual([
      ["\u591C", 12_040],
      ["\u96F2", null],
      ["\u306B", 12_300],
    ]);
  });

  it("a typo through the draft model marks the word untimed and keeps the others", () => {
    const m = editText(draftOf(docOf(lineOf(CASES.wiki))), 0, "  When  teh  truth", 11);
    expect(starts(rowLines(m)[0])).toEqual([
      ["When", 12_040],
      ["teh", null],
      ["truth", 12_820],
    ]);
  });
});

// -- Property: random layouts, one random edit --

// A small deterministic generator, so a failing case replays from its seed.
function random(seed: number): () => number {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) / 4_294_967_296;
  };
}

const LATIN = ["When", "the", "truth", "oh", "la", "lights", "a"];
const HAN = ["\u591C", "\u7A7A", "\u6E2F", "\u306B"];
const GAPS = [" ", "  ", "\t", " \t "];

interface Tok {
  from: number;
  to: number;
  cjk: boolean;
}

interface Built {
  text: string;
  marks: WordMark[];
  tokens: Tok[];
}

// A line of latin words and CJK characters with markers anywhere: several per gap, before the first
// word, after the last, and right on a word.
function build(next: () => number): Built {
  const pick = <T,>(items: readonly T[]) => items[Math.floor(next() * items.length)];
  let text = "";
  const marks: WordMark[] = [];
  const tokens: Tok[] = [];
  let ms = 10_000;
  const marksIn = (max: number, from: number, to: number) => {
    const count = Math.floor(next() * (max + 1));
    const at = Array.from({ length: count }, () => from + Math.floor(next() * (to - from + 1))).sort((a, b) => a - b);
    for (const a of at) marks.push({ at: a, ms: (ms += 10 * (1 + Math.floor(next() * 30))) });
  };
  if (next() < 0.5) {
    text += pick(GAPS);
    marksIn(2, 0, text.length);
  }
  const n = 1 + Math.floor(next() * 6);
  for (let i = 0; i < n; i++) {
    const cjk = next() < 0.3;
    const word = cjk ? pick(HAN) : pick(LATIN);
    const prev = tokens[tokens.length - 1];
    if (prev) {
      // Latin words always have space between them; a CJK neighbour may sit right against a word.
      const gap = (prev.cjk || cjk) && next() < 0.4 ? "" : pick(GAPS);
      const from = text.length;
      text += gap;
      marksIn(3, from, text.length);
    } else {
      marksIn(1, text.length, text.length);
    }
    tokens.push({ from: text.length, to: text.length + word.length, cjk });
    text += word;
  }
  const from = text.length;
  if (next() < 0.5) text += pick(GAPS);
  marksIn(2, from, text.length);
  marks.sort((a, b) => a.at - b.at);
  return { text, marks, tokens };
}

// The token each mark starts, by the first non-space character of its segment; null for none.
function startedTokens(text: string, marks: readonly WordMark[], tokens: readonly Tok[]): Array<number | null> {
  return marks.map((m, i) => {
    const end = i + 1 < marks.length ? marks[i + 1].at : text.length;
    for (let q = m.at; q < end; q++) {
      if (/\S/u.test(text[q])) return tokens.findIndex((t) => q >= t.from && q < t.to);
    }
    return null;
  });
}

const CASES_RUN = 3000;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

describe("a random line under one random edit", () => {
  it(`keeps every marker of every untouched word, and no marker changes its word, ${CASES_RUN} cases`, () => {
    // Failures are gathered and asserted once: an expect per check is too slow for the whole run under load.
    const fails: string[] = [];
    const check = (ok: boolean, msg: string) => {
      if (!ok) fails.push(msg);
    };
    for (let seed = 1; seed <= CASES_RUN; seed++) {
      const next = random(seed);
      const { text, marks, tokens } = build(next);
      const words = wordsOf(text, marks);
      check(same(parseWords(render(words)), words), `seed ${seed}: words round trip`);

      let kind = Math.floor(next() * 3);
      const k = Math.floor(next() * tokens.length);
      const tk = tokens[k];
      // Deleting a word that touches a word on each side would make the two one word.
      if (kind === 2 && /\S/u.test(text[tk.from - 1] ?? " ") && /\S/u.test(text[tk.to] ?? " ")) kind = 0;
      let after: string;
      let caret: number;
      let newTokens: Tok[];
      let map: (t: number) => number | null;
      if (kind === 0) {
        // A character of word k replaced.
        const ch = tk.cjk ? (text[tk.from] === "\u96F2" ? "\u5C71" : "\u96F2") : text[tk.from] === "q" ? "z" : "q";
        after = text.slice(0, tk.from) + ch + text.slice(tk.from + 1);
        caret = tk.from + 1;
        newTokens = tokens;
        map = (t) => (t === k ? null : t);
      } else if (kind === 1) {
        // A new word typed after word k, with a space on each side it needs one.
        const typed = /\S/u.test(text[tk.to] ?? " ") ? " zz " : " zz";
        after = text.slice(0, tk.to) + typed + text.slice(tk.to);
        caret = tk.to + typed.length;
        const shifted = tokens.map((t, i) => (i > k ? { ...t, from: t.from + typed.length, to: t.to + typed.length } : t));
        newTokens = [...shifted.slice(0, k + 1), { from: tk.to + 1, to: tk.to + 3, cjk: false }, ...shifted.slice(k + 1)];
        map = (t) => (t > k ? t + 1 : t);
      } else {
        // Word k deleted, its spaces left.
        const len = tk.to - tk.from;
        after = text.slice(0, tk.from) + text.slice(tk.to);
        caret = tk.from;
        newTokens = tokens.filter((_, i) => i !== k).map((t) => (t.from > tk.from ? { ...t, from: t.from - len, to: t.to - len } : t));
        map = (t) => (t === k ? null : t > k ? t - 1 : t);
      }
      const moved = remapMarks(text, marks, after, caret);
      const before = startedTokens(text, marks, tokens);
      const now = startedTokens(after, moved, newTokens);
      marks.forEach((m, i) => {
        const was = before[i];
        const j = moved.findIndex((x) => x.ms === m.ms);
        if (was == null) {
          // An end marker that stays still ends the same word, or nothing when it ended nothing.
          if (j < 0) return;
          check(now[j] === null, `seed ${seed}: end marker ${m.ms} starts nothing`);
          const ended = tokens.filter((t) => t.to <= m.at).length - 1;
          const endsNow = newTokens.filter((t) => t.to <= moved[j].at).length - 1;
          check(endsNow === (ended < 0 ? -1 : map(ended)), `seed ${seed}: end marker ${m.ms} ends its word`);
          return;
        }
        const target = map(was);
        if (target == null) {
          check(j === -1, `seed ${seed}: edited word's marker ${m.ms} dropped`);
          return;
        }
        check(j >= 0, `seed ${seed}: marker ${m.ms} kept`);
        check(now[j] === target, `seed ${seed}: marker ${m.ms} still starts its word`);
      });
      const out = wordsOf(after, moved);
      // With no mark left the line saves as plain text.
      check(out.map((w) => w.text).join("") === (moved.length > 0 ? after : ""), `seed ${seed}: saved text`);
      check(same(parseWords(render(out)), out), `seed ${seed}: saved round trip`);
    }
    expect(fails.slice(0, 5)).toEqual([]);
  });
});

// -- Property: any span of any line replaced --

// Any characters, marks at any code point, any span replaced by up to three characters, the caret after
// the typed text. The edit is checked as `remapMarks` reads it: the common prefix up to the caret.
const FUZZ_CHARS = ["a", "b", "o", "x", "\u00E9", "\u591C", "\u7A7A", "\u05E9", "\u05DC", "\uD840\uDC0B", " ", " ", "\t", "-", "\u3001"];
const FUZZ_RUNS = 30_000;

function codePointOffsets(text: string): number[] {
  const out = [0];
  let at = 0;
  for (const ch of text) out.push((at += ch.length));
  return out;
}

function tokensOfText(text: string): Tok[] {
  const out: Tok[] = [];
  let cur: Tok | null = null;
  let at = 0;
  for (const ch of text) {
    const end = at + ch.length;
    const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(ch);
    if (/\s/u.test(ch)) cur = null;
    else if (cjk) out.push((cur = { from: at, to: end, cjk: true }));
    else if (cur && (!cur.cjk || /\p{P}/u.test(ch))) cur.to = end;
    else out.push((cur = { from: at, to: end, cjk: false }));
    at = end;
  }
  return out;
}

function firstNonSpace(text: string, marks: readonly WordMark[], i: number): number | null {
  const end = i + 1 < marks.length ? marks[i + 1].at : text.length;
  for (let q = marks[i].at; q < end; q++) if (/\S/u.test(text[q])) return q;
  return null;
}

describe("any span of a random line replaced", () => {
  it(`keeps every marker's role and word, ${FUZZ_RUNS} draws`, () => {
    let seed = 7;
    const next = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    const pick = <T,>(items: readonly T[]) => items[Math.floor(next() * items.length)];
    const fails: string[] = [];
    let edits = 0;
    for (let c = 0; c < FUZZ_RUNS; c++) {
      let text = "";
      const length = 1 + Math.floor(next() * 14);
      for (let i = 0; i < length; i++) text += pick(FUZZ_CHARS);
      const offsets = codePointOffsets(text);
      const marks: WordMark[] = [];
      let ms = 1000;
      const count = Math.floor(next() * 5);
      const at = Array.from({ length: count }, () => pick(offsets)).sort((a, b) => a - b);
      for (const a of at) marks.push({ at: a, ms: (ms += 10 * (1 + Math.floor(next() * 20))) });
      const a = pick(offsets);
      const b = pick(offsets.filter((x) => x >= a));
      let typed = "";
      const typedLength = Math.floor(next() * 4);
      for (let i = 0; i < typedLength; i++) typed += pick(FUZZ_CHARS);
      const after = text.slice(0, a) + typed + text.slice(b);
      if (after === text) continue;
      edits++;
      const caret = a + typed.length;
      const out = remapMarks(text, marks, after, caret);
      const tag = `${JSON.stringify(text)} ${JSON.stringify(marks)} -> ${JSON.stringify(after)} @${caret}`;

      let p = 0;
      while (p < Math.min(text.length, after.length) && text[p] === after[p]) p++;
      p = Math.min(p, caret);
      let s = 0;
      const limit = Math.min(after.length - caret, text.length - p, after.length - p);
      while (s < limit && text[text.length - 1 - s] === after[after.length - 1 - s]) s++;
      const cut = text.length - s;
      const shift = after.length - s - cut;
      const mapChar = (q: number) => (q < p ? q : q >= cut ? q + shift : null);
      const oldTokens = tokensOfText(text);
      const newTokens = tokensOfText(after);
      // The new token an old one is, when the edit left it whole.
      const same = (t: Tok | undefined) => {
        if (!t) return undefined;
        const from = mapChar(t.from);
        const last = mapChar(t.to - 1);
        const n = newTokens.find((x) => x.from === from);
        return from != null && last != null && n && n.to === last + 1 && after.slice(n.from, n.to) === text.slice(t.from, t.to)
          ? n
          : undefined;
      };
      const before = (tokens: Tok[], at: number) => tokens.filter((t) => t.to <= at).pop();

      for (let i = 1; i < out.length; i++) if (out[i].at < out[i - 1].at) fails.push(`unsorted ${tag}`);
      if (out.some((m) => m.at > 0 && m.at < after.length && /[\uDC00-\uDFFF]/.test(after[m.at]))) {
        fails.push(`inside a surrogate pair ${tag}`);
      }
      const saved = wordsOf(after, out);
      if (JSON.stringify(parseWords(render(saved))) !== JSON.stringify(saved)) fails.push(`round trip ${tag}`);
      marks.forEach((m, i) => {
        const q = firstNonSpace(text, marks, i);
        if (q == null || !same(oldTokens.find((t) => q >= t.from && q < t.to))) return;
        if (!out.some((o) => o.ms === m.ms)) fails.push(`untouched word's stamp dropped ${tag}`);
      });
      let order = 0;
      out.forEach((o, oi) => {
        while (order < marks.length && marks[order].ms !== o.ms) order++;
        if (order++ >= marks.length) fails.push(`reordered ${tag}`);
        const i = marks.findIndex((m) => m.ms === o.ms);
        const q = firstNonSpace(text, marks, i);
        const nq = firstNonSpace(after, out, oi);
        if (q != null) {
          if (nq !== mapChar(q)) fails.push(`start moved off its character ${tag}`);
          return;
        }
        if (nq != null) {
          fails.push(`end became a start ${tag}`);
          return;
        }
        const ended = before(oldTokens, marks[i].at);
        const endsNow = before(newTokens, o.at);
        if (ended ? !same(ended) || same(ended) !== endsNow : endsNow) fails.push(`end changed its word ${tag}`);
      });
    }
    expect(edits).toBeGreaterThan(FUZZ_RUNS * 0.9);
    expect(fails.slice(0, 5)).toEqual([]);
  });
});

describe("the earlier probe lines", () => {
  const LA = () => lineOf("<00:01.00>la <00:01.20>la <00:01.40>la");

  it("deletes the repeated word at the caret, with its own stamp", () => {
    expect(render(remapWords(LA(), "la la", 3))).toBe("<00:01.00>la <00:01.40>la");
    expect(render(remapWords(LA(), "la la", 5))).toBe("<00:01.00>la <00:01.20>la");
  });

  it("keeps the stamp of a word split by a space, and of both words joined by deleting one", () => {
    expect(starts(edited(LA(), "la l a la", 4))).toEqual([
      ["la", 1000],
      ["l", 1200],
      ["a", null],
      ["la", 1400],
    ]);
    expect(starts(edited(LA(), "lala la", 2))).toEqual([
      ["la", 1000],
      ["la", 1200],
      ["la", 1400],
    ]);
  });

  it("times a character outside the basic plane as one unit", () => {
    const l = lineOf("<00:01.00>\uD840\uDC0B<00:01.20>\u7A7A");
    expect(unitsOf(l).map((u) => [u.text, u.from, u.to, u.startMs])).toEqual([
      ["\uD840\uDC0B", 0, 2, 1000],
      ["\u7A7A", 2, 3, 1200],
    ]);
  });

  it("reads a word end and the next word's stamp in one gap, and drops the end with a retyped word's stamp", () => {
    const l = lineOf("<00:01.00>one<00:01.40> <00:01.50>two");
    expect(unitsOf(l).map((u) => [u.text, u.startMs, u.endMs])).toEqual([
      ["one", 1000, 1400],
      ["two", 1500, null],
    ]);
    expect(render(remapWords(l, "one too", 7))).toBe("<00:01.00>one too");
    const longer = lineOf("<00:01.00>one<00:01.40> <00:01.50>two three four");
    expect(render(remapWords(longer, "one too three four", 7))).toBe("<00:01.00>one too three four");
  });
});
