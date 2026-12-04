// -- Test Imports --
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// -- Unit Imports --
import { TimingList } from "./TimingList";
import { timingRows } from "../../../state/lyrics/timing";
import { draftOf, newDoc } from "../../../lib/lyrics/draftModel";

// -- Type Imports --
import type { LyricsLine } from "../../../types";

const lyric = (text: string, stamps: number[] = []): LyricsLine => ({
  raw: text,
  stamps,
  words: [],
  text,
  tag: null,
  edited: false,
  ending: null,
});

const rows = (offsetMs = 0) =>
  timingRows(
    draftOf({
      ...newDoc(),
      offset_ms: offsetMs,
      lines: [lyric("", [2_000]), lyric("Harbour lights", [18_200]), lyric("", [21_000]), lyric("one by one")],
    }),
  );

const render = (at: number, offsetMs = 0) =>
  renderToStaticMarkup(<TimingList rows={rows(offsetMs)} at={at} offsetMs={offsetMs} listRef={null} scrollRef={{ current: null }} onPick={() => {}} />);

describe("TimingList", () => {
  it("is a listbox in the timing scope with the highlighted line as its active option", () => {
    const html = render(1);
    const active = /aria-activedescendant="([^"]+)"/.exec(html)?.[1];
    expect(html).toContain('role="listbox"');
    expect(html).toContain("data-timing-scope");
    expect(active).toBeTruthy();
    expect(html).toMatch(new RegExp(`id="${active}"[^>]*role="option"[^>]*aria-selected="true"`));
    expect(html.match(/aria-selected="true"/g)).toHaveLength(1);
  });

  it("shows a stamp at its play time, a gap by name, and an untimed line as blank time", () => {
    const html = render(2, 200);
    expect(html).toContain("[00:18.00]");
    expect(html).toContain("Instrumental gap");
    expect(html).toContain("--:--.--");
  });

  it("shows a line end after its text, and never lists the gap it folds", () => {
    const html = render(1, 200);
    expect(html).toContain("ends 00:20.80");
    expect(html.match(/role="option"/g)).toHaveLength(3);
    expect(html.match(/Instrumental gap/g)).toHaveLength(1);
  });

  it("names no active option once every line is past", () => {
    expect(render(3)).not.toContain("aria-activedescendant");
  });
});
