// -- Test Imports --
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// -- Unit Imports --
import { WordTiming } from "./WordTiming";
import { draftOf, newDoc } from "../../../lib/lyrics/draftModel";
import { isRtl, unitsOf } from "../../../lib/lyrics/wordMarks";
import { loopOf, wordRows } from "../../../state/lyrics/wordTiming";

// -- Type Imports --
import type { LyricsLine, LyricsWord } from "../../../types";
import type { LyricsTransport } from "./useLyricsTransport";
import type { WordSession } from "./useWordSession";

const lyric = (text: string, stamps: number[], words: LyricsWord[] = []): LyricsLine => ({
  raw: text,
  stamps,
  words,
  text,
  tag: null,
  edited: false,
  ending: null,
});

const transport: LyricsTransport = {
  source: "preview",
  sounding: false,
  shownSecs: 0,
  durationSecs: 60,
  positionMs: () => 17_500,
  toggle: () => {},
  stopPreview: () => false,
  moveTo: () => {},
  seekTo: () => {},
  playRange: () => 0,
  cancelRange: () => {},
  halt: () => {},
  isSounding: () => false,
  seekMark: () => "0",
};

// A session open on line `at` with the highlight on unit `cur`, built the way the hook builds it.
function session(lines: LyricsLine[], at: number, cur: number): WordSession {
  const rows = wordRows(draftOf({ ...newDoc(), lines }));
  const row = rows[at];
  const units = unitsOf(row.line);
  return {
    rows,
    at,
    row,
    units,
    cur,
    seeds: units.map(() => null),
    stale: new Set(),
    flash: null,
    sweep: false,
    pass: 1,
    looping: false,
    rtl: isRtl(row.line.text),
    pendingEnd: null,
    splitAt: null,
    status: null,
    loop: loopOf(row, units),
    onKey: () => false,
    pickLine: () => {},
    pickUnit: () => {},
    toggleSplit: () => {},
    toggleLoop: () => {},
    previewLine: () => {},
    keep: () => {},
    open: () => {},
  };
}

const LINES = [
  lyric("Harbour lights are on", [18_200], [
    { time_ms: 18_300, text: "Harbour " },
    { time_ms: 18_900, text: "lights " },
    { time_ms: 19_500, text: "are " },
    { time_ms: 20_000, text: "on" },
  ]),
  lyric("one by one", [23_500], [{ time_ms: 23_600, text: "one by one" }]),
  lyric("\u05D0\u05D5\u05E8\u05D5\u05EA \u05D4\u05E0\u05DE\u05DC", [28_800]),
];

const render = (at: number, cur: number) =>
  renderToStaticMarkup(
    <WordTiming session={session(LINES, at, cur)} transport={transport} offsetMs={0} listRef={null} scrollRef={{ current: null }} onRefocus={() => {}} />,
  );

describe("WordTiming", () => {
  it("is a listbox in the timing scope with the open line as its active option", () => {
    const html = render(1, 1);
    const active = /aria-activedescendant="([^"]+)"/.exec(html)?.[1];
    expect(html).toContain('role="listbox"');
    expect(html).toContain("data-timing-scope");
    expect(html).toMatch(new RegExp(`id="${active}"[^>]*role="option"[^>]*aria-selected="true"`));
    expect(html.match(/aria-selected="true"/g)).toHaveLength(1);
  });

  it("marks the highlighted word as current and shows every word's stamp", () => {
    const html = render(1, 1);
    expect(html.match(/aria-current="true"/g)).toHaveLength(1);
    expect(html).toMatch(/aria-current="true"[^>]*><span data-word-text="">by<\/span>/);
    expect(html).toContain("00:23.60");
    expect(html).toContain("--:--.--");
    expect(html).toContain("1 of 3 words");
  });

  it("counts a closed line's words, whole or in part", () => {
    const html = render(1, 0);
    expect(html).toContain("4 words");
  });

  it("runs a right-to-left line's words right to left", () => {
    const html = render(2, 0);
    expect(html).toContain('dir="rtl"');
    expect(html).toMatch(/right:\s*0/);
  });

  it("says where the line loops, from a second before its stamp", () => {
    expect(render(0, 0)).toContain("Loop 00:17.20 - 00:23.50");
  });
});
