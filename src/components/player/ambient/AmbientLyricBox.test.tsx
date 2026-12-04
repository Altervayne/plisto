// -- Test Imports --
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// -- Unit Imports --
import { AmbientLyricBox } from "./AmbientLyricBox";
import { lyricsLoadOf } from "../../../state/player/useLyrics";

// -- Type Imports --
import type { LyricsLoad } from "../../../state/player/useLyrics";
import type { PlayerColumn } from "../../../state/preferences/store";
import type { LyricsKind, LyricsLine } from "../../../types";

const h = vi.hoisted(() => ({
  load: null as unknown as LyricsLoad,
  row: 0,
  column: "lyrics" as PlayerColumn,
  karaoke: false,
  sweep: true,
}));

vi.mock("../../../state/player/useLyrics", async (orig) => ({
  ...(await orig<typeof import("../../../state/player/useLyrics")>()),
  useLyrics: () => h.load,
}));
vi.mock("../../../state/player/useLyricsLine", () => ({ useLyricsLine: () => h.row }));
vi.mock("../../../state/preferences/store", () => ({
  usePlayerColumn: () => h.column,
  useAmbientKaraoke: () => h.karaoke,
  useAmbientKaraokeSweep: () => h.sweep,
}));

const line = (text: string, stamps: number[] = []): LyricsLine => ({
  raw: text,
  stamps,
  words: [],
  text,
  tag: null,
  edited: false,
  ending: null,
});

const SHORT = "Hold on";
const LONG = "Paper lanterns drifting where the harbour bends and the whole slow water carries them out";

const load = (kind: LyricsKind, lines: LyricsLine[]): LyricsLoad =>
  lyricsLoadOf({
    doc: {
      lines,
      meta: { ar: null, ti: null, al: null, by: null, length: null, other: [] },
      offset_ms: 0,
      line_ending: "lf",
      final_newline: true,
      bom: false,
      encoding: "UTF-8",
      encoding_origin: "utf8",
      malformed: false,
      kind,
    },
    source: { kind: "sidecar", name: "a.lrc", lyrics: kind === "plain" ? "plain" : "synced", lang: null },
    others: [],
    shared_stem: false,
    sidecar_hash: null,
    editable: true,
  });

const SYNCED = [line(SHORT, [1000]), line(LONG, [5000]), line("the end", [9000])];

const render = () => renderToStaticMarkup(<AmbientLyricBox trackId={7} boxRef={{ current: null }} />);

// The markup with the line text taken out, to compare the box's structure.
const shape = (html: string) => html.replace(/>[^<]+</g, "><");

beforeEach(() => {
  h.load = load("synced", SYNCED);
  h.row = 0;
  h.column = "lyrics";
  h.karaoke = false;
  h.sweep = true;
});

describe("AmbientLyricBox", () => {
  it("shows the current and the next line, hidden from assistive tech", () => {
    const html = render();
    expect(html).toContain(SHORT);
    expect(html).toContain(LONG);
    expect(html).toContain('aria-hidden="true"');
  });

  it("shows the first line as the next one before the song reaches it", () => {
    h.row = -1;
    const html = render();
    expect(html).toContain(SHORT);
    expect(html).not.toContain(LONG);
  });

  it("is absent with no lyrics, plain lyrics, or the switch on Up next", () => {
    h.load = load("none", []);
    expect(render()).toBe("");
    h.load = load("plain", [line("untimed")]);
    expect(render()).toBe("");
    h.load = load("synced", SYNCED);
    h.column = "next";
    expect(render()).toBe("");
  });

  it("is absent while the lyrics load", () => {
    h.load = { shape: "loading", view: null, doc: null };
    expect(render()).toBe("");
  });

  it("keeps the same structure across a short and a long line", () => {
    h.row = 0;
    const short = render();
    h.row = 1;
    const long = render();
    expect(shape(short)).toBe(shape(long));
    expect(short).not.toMatch(/style=/);
  });

  it("takes the karaoke box, with a word per span, when karaoke is on", () => {
    const plain = render();
    h.karaoke = true;
    const html = render();
    expect(html).not.toBe(plain);
    expect(html).toMatch(/class="[^"]*karaoke/);
    expect(html).toContain("<span");
    expect(html).toContain(LONG);
  });

  it("shows karaoke whichever column the Player is on, but only for synced lyrics", () => {
    h.karaoke = true;
    h.column = "next";
    expect(render()).toContain(">Hold <");
    h.load = load("plain", [line("untimed")]);
    expect(render()).toBe("");
  });

  it("keeps one structure across a short and a long line in karaoke", () => {
    h.karaoke = true;
    h.row = 0;
    const short = render();
    h.row = 1;
    const long = render();
    expect(short).not.toMatch(/style=/);
    // The word spans differ with the words; the box around them does not.
    const bare = (html: string) => shape(html.replace(/<\/?span[^>]*>/g, ""));
    expect(bare(short)).toBe(bare(long));
  });

  describe("karaoke box rows", () => {
    const FOUR = [line("one", [1000]), line("two", [2000]), line("three", [3000]), line("four", [4000]), line("five", [5000])];
    const count = (html: string, cls: string) => (html.match(new RegExp(`class="[^"]*${cls}`, "g")) ?? []).length;

    it("shows the previous line and three next-up lines", () => {
      h.karaoke = true;
      h.load = load("synced", FOUR);
      h.row = 1;
      const html = render();
      expect(html).toContain("one");
      for (const text of ["three", "four", "five"]) expect(html).toContain(text);
      expect(count(html, "next")).toBe(3);
      expect(count(html, "prev")).toBe(1);
    });

    it("keeps three next-up slots and one previous slot near the ends of the song", () => {
      h.karaoke = true;
      h.load = load("synced", FOUR);
      h.row = 4;
      const last = render();
      h.row = -1;
      const first = render();
      for (const html of [last, first]) {
        expect(count(html, "next")).toBe(3);
        expect(count(html, "prev")).toBe(1);
      }
    });

    it("keeps the non-karaoke box to the current and next line", () => {
      h.load = load("synced", FOUR);
      h.row = 1;
      const html = render();
      expect(count(html, "next")).toBe(1);
      expect(count(html, "prev")).toBe(0);
      expect(html).not.toContain("one");
    });
  });
});
