// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { fitSpanOf, tunerView } from "./tunerView";
import { draftOf, newDoc } from "../../../../lib/lyrics/draftModel";

// -- Type Imports --
import type { LyricsLine } from "../../../../types";

function lyric(text: string, stamps: number[] = []): LyricsLine {
  return { raw: `raw:${text}`, stamps, words: [], text, tag: null, edited: false, ending: null };
}

const SONG_MS = 10000;

// a at 1 s ended at 2 s; b at 4 s; c at 6 s; d unstamped.
const draft = (offsetMs = 0) =>
  draftOf({
    ...newDoc(),
    kind: "synced",
    offset_ms: offsetMs,
    lines: [lyric("a", [1000]), lyric("", [2000]), lyric("b", [4000]), lyric("c", [6000]), lyric("d")],
  });

describe("tunerView", () => {
  it("reads a line with an end, its neighbours and the other stamps", () => {
    const v = tunerView(draft(), 0, SONG_MS);
    expect(v).toMatchObject({
      startMs: 1000,
      endMs: 2000,
      runEndMs: null,
      openRun: false,
      canEnd: true,
      gap: false,
      prev: null,
      nextMs: 4000,
    });
    expect(v.marks).toEqual([4000, 6000]);
  });

  it("reads an open run to the next stamp, with the previous line's end as its bound", () => {
    const v = tunerView(draft(), 2, SONG_MS);
    expect(v).toMatchObject({ startMs: 4000, endMs: null, runEndMs: 6000, openRun: true, canEnd: true });
    expect(v.prev).toEqual({ at: 2000, why: "prevEnd" });
    expect(v.marks).toEqual([1000, 2000, 6000]);
  });

  it("runs the last stamped line to the song end", () => {
    expect(tunerView(draft(), 3, SONG_MS)).toMatchObject({ runEndMs: SONG_MS, nextMs: null });
  });

  it("has no span for an unstamped line", () => {
    const v = tunerView(draft(), 4, SONG_MS);
    expect(v).toMatchObject({ startMs: null, endMs: null, runEndMs: null, openRun: false, prev: null });
    expect(fitSpanOf(v)).toBeNull();
  });

  it("shows play time: the stamps minus the offset", () => {
    const v = tunerView(draft(500), 0, SONG_MS);
    expect(v).toMatchObject({ startMs: 500, endMs: 1500, nextMs: 3500 });
    expect(v.marks).toEqual([3500, 5500]);
  });

  it("flags a gap row", () => {
    const m = draftOf({ ...newDoc(), kind: "synced", lines: [lyric("", [500]), lyric("a", [1000])] });
    expect(tunerView(m, 0, SONG_MS)).toMatchObject({ gap: true, canEnd: false });
  });
});

describe("fitSpanOf", () => {
  it("frames the line to its end, or 3.5 s of an open run at most", () => {
    expect(fitSpanOf(tunerView(draft(), 0, SONG_MS))).toEqual({ startMs: 1000, endMs: 2000 });
    expect(fitSpanOf(tunerView(draft(), 2, SONG_MS))).toEqual({ startMs: 4000, endMs: 6000 });
    expect(fitSpanOf(tunerView(draft(), 3, SONG_MS))).toEqual({ startMs: 6000, endMs: 9500 });
  });
});
