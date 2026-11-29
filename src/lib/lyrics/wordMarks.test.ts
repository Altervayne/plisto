// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { isRtl, marksOf, remapMarks, unitKind, unitsOf, withEnd, withStart, wordsOf } from "./wordMarks";

// -- Type Imports --
import type { LyricsLine, LyricsWord } from "../../types";

function line(words: LyricsWord[]): LyricsLine {
  const text = words.map((w) => w.text).join("");
  return { raw: "", stamps: [1000], words, text, tag: null, edited: false, ending: null };
}

function plain(text: string): LyricsLine {
  return { raw: text, stamps: [1000], words: [], text, tag: null, edited: false, ending: null };
}

// "We have stoped their" with every word stamped, as an enhanced file holds it.
const STOPED = () =>
  line([
    { time_ms: 1000, text: "We " },
    { time_ms: 1400, text: "have " },
    { time_ms: 1800, text: "stoped " },
    { time_ms: 2300, text: "their" },
  ]);

const starts = (l: LyricsLine) => unitsOf(l).map((u) => [u.text, u.startMs]);

describe("the units of a line", () => {
  it("are the words spaces separate, each with its stamp", () => {
    expect(starts(STOPED())).toEqual([
      ["We", 1000],
      ["have", 1400],
      ["stoped", 1800],
      ["their", 2300],
    ]);
  });

  it("read a word end before a space and a closing stamp at the line's end", () => {
    const l = line([
      { time_ms: 1000, text: "light" },
      { time_ms: 1600, text: " " },
      { time_ms: 2000, text: "home" },
      { time_ms: 2900, text: "" },
    ]);
    const units = unitsOf(l);
    expect(units.map((u) => [u.text, u.startMs, u.endMs])).toEqual([
      ["light", 1000, 1600],
      ["home", 2000, 2900],
    ]);
  });

  it("cut a word where a mark sits inside it, and where the editor holds a split", () => {
    const l = line([
      { time_ms: 1000, text: "Har" },
      { time_ms: 1200, text: "bour lights" },
    ]);
    expect(unitsOf(l).map((u) => [u.text, u.join, u.split])).toEqual([
      ["Har", false, false],
      ["bour", true, true],
      ["lights", false, false],
    ]);
    expect(unitsOf(plain("Harbour"), [3]).map((u) => u.text)).toEqual(["Har", "bour"]);
    expect(unitKind(unitsOf(l))).toBe("parts");
  });

  it("time CJK one character at a time, punctuation riding with the one before", () => {
    const units = unitsOf(plain("\u6E2F\u306E\u706F\u3001\u591C"));
    expect(units.map((u) => u.text)).toEqual(["\u6E2F", "\u306E", "\u706F\u3001", "\u591C"]);
    expect(units.slice(1).every((u) => u.join)).toBe(true);
    expect(unitKind(units)).toBe("chars");
  });

  it("keep a Latin word whole inside a CJK line", () => {
    expect(unitsOf(plain("\u6E2F OK\u706F")).map((u) => u.text)).toEqual(["\u6E2F", "OK", "\u706F"]);
  });

  it("save back as the same segments", () => {
    const l = line([
      { time_ms: null, text: "Oh " },
      { time_ms: 1200, text: "light" },
      { time_ms: 1600, text: " " },
      { time_ms: 2000, text: "home" },
      { time_ms: 2900, text: "" },
    ]);
    expect(wordsOf(l.text, marksOf(l))).toEqual(l.words);
    expect(withStart(l, 3, 1200)).toEqual(l.words);
  });

  it("save a line with no stamp as plain text", () => {
    expect(wordsOf("one two", [])).toEqual([]);
  });
});

describe("a text edit against word stamps", () => {
  const edit = (l: LyricsLine, text: string, caret: number) =>
    unitsOf({ ...l, text, words: wordsOf(text, remapMarks(l.text, marksOf(l), text, caret)) }).map((u) => [
      u.text,
      u.startMs,
    ]);

  it("drops the stamp of the word it fixes and keeps every other word's", () => {
    expect(edit(STOPED(), "We have stopped their", 13)).toEqual([
      ["We", 1000],
      ["have", 1400],
      ["stopped", null],
      ["their", 2300],
    ]);
  });

  it("gives an added word no stamp", () => {
    expect(edit(STOPED(), "We have not stoped their", 12)).toEqual([
      ["We", 1000],
      ["have", 1400],
      ["not", null],
      ["stoped", 1800],
      ["their", 2300],
    ]);
  });

  it("takes a deleted word's stamp with it", () => {
    expect(edit(STOPED(), "We stoped their", 3)).toEqual([
      ["We", 1000],
      ["stoped", 1800],
      ["their", 2300],
    ]);
  });

  it("drops the stamp of a word cut short at its end", () => {
    expect(edit(STOPED(), "We have stop their", 12)).toEqual([
      ["We", 1000],
      ["have", 1400],
      ["stop", null],
      ["their", 2300],
    ]);
  });

  it("keeps the stamp on the first part of a word split by a space", () => {
    const l = line([{ time_ms: 1000, text: "Harbour " }, { time_ms: 1800, text: "lights" }]);
    expect(edit(l, "Har bour lights", 4)).toEqual([
      ["Har", 1000],
      ["bour", null],
      ["lights", 1800],
    ]);
  });

  it("keeps both stamps when the space between two words goes, the second as a split", () => {
    const l = line([{ time_ms: 1000, text: "Har " }, { time_ms: 1300, text: "bour" }]);
    expect(edit(l, "Harbour", 3)).toEqual([
      ["Har", 1000],
      ["bour", 1300],
    ]);
  });

  it("gives a tie between repeated words to the copy at the caret", () => {
    const l = line([
      { time_ms: 1000, text: "oh " },
      { time_ms: 1500, text: "oh " },
      { time_ms: 2000, text: "oh" },
    ]);
    // The middle "oh " went, with the caret left where it stood.
    expect(edit(l, "oh oh", 3)).toEqual([
      ["oh", 1000],
      ["oh", 2000],
    ]);
    // The last one went.
    expect(edit(l, "oh oh", 5)).toEqual([
      ["oh", 1000],
      ["oh", 1500],
    ]);
  });

  it("drops a word end that would come to start a word, never moving it past one", () => {
    const l = line([
      { time_ms: 1000, text: "light" },
      { time_ms: 1600, text: " " },
      { time_ms: 2000, text: "hme" },
    ]);
    const text = "light home";
    const marks = remapMarks(l.text, marksOf(l), text, 8);
    expect(marks).toEqual([{ at: 0, ms: 1000 }]);
  });

  it("keeps a word end on the spaces after its word when a later word is edited", () => {
    const l = line([
      { time_ms: 1000, text: "light" },
      { time_ms: 1600, text: " " },
      { time_ms: 2000, text: "home " },
      { time_ms: 2400, text: "now" },
    ]);
    expect(remapMarks(l.text, marksOf(l), "light home nw", 12)).toEqual([
      { at: 0, ms: 1000 },
      { at: 5, ms: 1600 },
      { at: 6, ms: 2000 },
    ]);
  });

  it("drops only the edited character's stamp in a CJK line", () => {
    const l = line([
      { time_ms: 1000, text: "\u6E2F" },
      { time_ms: 1200, text: "\u306E" },
      { time_ms: 1400, text: "\u706F" },
    ]);
    expect(edit(l, "\u6E2F\u304C\u706F", 2)).toEqual([
      ["\u6E2F", 1000],
      ["\u304C", null],
      ["\u706F", 1400],
    ]);
  });
});

describe("a line's direction", () => {
  it("follows its first strong character", () => {
    expect(isRtl("\u05D0\u05D5\u05E8\u05D5\u05EA \u05D4\u05E0\u05DE\u05DC")).toBe(true);
    expect(isRtl("(1) \u05D0\u05D5\u05E8")).toBe(true);
    expect(isRtl("Harbour \u05D0\u05D5\u05E8")).toBe(false);
  });
});

// "[00:12.00] <00:12.04> When <00:12.16> the <00:12.82> truth": each marker on the space before its word.
const SPACED = () =>
  line([
    { time_ms: null, text: " " },
    { time_ms: 12_040, text: " When " },
    { time_ms: 12_160, text: " the " },
    { time_ms: 12_820, text: " truth" },
  ]);

describe("a line with its markers on the spaces", () => {
  it("reads every marker as the stamp of the word after it, as karaoke does", () => {
    expect(starts(SPACED())).toEqual([
      ["When", 12_040],
      ["the", 12_160],
      ["truth", 12_820],
    ]);
    expect(unitsOf(SPACED()).every((u) => u.endMs == null)).toBe(true);
  });

  it("reads a space marker as a word end only when another marker follows it there", () => {
    const l = line([
      { time_ms: 1000, text: "one" },
      { time_ms: 1400, text: " " },
      { time_ms: 1500, text: "two" },
    ]);
    expect(unitsOf(l).map((u) => [u.text, u.startMs, u.endMs])).toEqual([
      ["one", 1000, 1400],
      ["two", 1500, null],
    ]);
  });

  it("restamps a word in place, touching no other marker", () => {
    const l = SPACED();
    expect(withStart(l, l.text.indexOf("the"), 12_300)).toEqual([
      { time_ms: null, text: " " },
      { time_ms: 12_040, text: " When " },
      { time_ms: 12_300, text: " the " },
      { time_ms: 12_820, text: " truth" },
    ]);
  });

  it("refuses a word end that would start an unstamped word, and writes a closing stamp", () => {
    const l = line([{ time_ms: 1000, text: "one two" }]);
    expect(withEnd(l, 3, 1500)).toBeNull();
    expect(withEnd(l, 7, 2000)).toEqual([
      { time_ms: 1000, text: "one two" },
      { time_ms: 2000, text: "" },
    ]);
  });

  it("puts a new stamp on the space before its word, as the line's others are", () => {
    const l = line([
      { time_ms: null, text: " " },
      { time_ms: 12_040, text: " When  the " },
      { time_ms: 12_820, text: " truth" },
    ]);
    expect(withStart(l, l.text.indexOf("the"), 12_160)).toEqual(SPACED().words);
  });

  it("keeps the other words' stamps, in place, through a typo fix", () => {
    const l = SPACED();
    const text = "  Whem  the  truth";
    expect(wordsOf(text, remapMarks(l.text, marksOf(l), text, 6))).toEqual([
      { time_ms: null, text: "  Whem " },
      { time_ms: 12_160, text: " the " },
      { time_ms: 12_820, text: " truth" },
    ]);
  });
});
