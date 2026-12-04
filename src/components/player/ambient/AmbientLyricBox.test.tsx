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

  it("keeps the karaoke box's rect in the stylesheet at every line", () => {
    h.karaoke = true;
    for (const row of [-1, 0, 1, 2]) {
      h.row = row;
      const html = render();
      expect(html).not.toMatch(/style=/);
      expect(html).toMatch(/^<div class="[^"]*karaoke[^"]*" aria-hidden="true">/);
    }
  });

  describe("karaoke box rows", () => {
    const FIVE = [line("one", [1000]), line("two", [2000]), line("three", [3000]), line("four", [4000]), line("five", [5000])];
    const roles = (html: string) => [...html.matchAll(/data-role="([^"]+)"/g)].map((m) => m[1]);

    it("shows the previous line, the current one and three next-up lines", () => {
      h.karaoke = true;
      h.load = load("synced", FIVE);
      h.row = 1;
      const html = render();
      for (const text of ["one", "three", "four", "five"]) expect(html).toContain(text);
      expect(roles(html)).toEqual(["prev", "current", "next1", "next2", "next3"]);
    });

    it("sweeps only the current line and shows the others as plain text", () => {
      h.karaoke = true;
      h.load = load("synced", FIVE);
      h.row = 1;
      const html = render();
      expect(html).toContain('data-role="prev" dir="auto">one</div>');
      expect(html).toContain('data-role="next1" dir="auto">three</div>');
      expect(html).toMatch(/data-role="current" dir="auto"><span/);
    });

    it("holds the unseen rows either side of the window", () => {
      h.karaoke = true;
      h.load = load("synced", [...FIVE, line("six", [6000]), line("seven", [7000])]);
      h.row = 2;
      expect(roles(render())).toEqual(["gone", "prev", "current", "next1", "next2", "next3", "coming"]);
    });

    it("lists the opening lines as next-up before the song reaches them", () => {
      h.karaoke = true;
      h.load = load("synced", FIVE);
      h.row = -1;
      expect(roles(render())).toEqual(["next1", "next2", "next3", "coming"]);
    });

    it("starts still, with no glide on its first line", () => {
      h.karaoke = true;
      expect(render()).toMatch(/^<div class="[^"]*still/);
    });

    it("keeps the non-karaoke box to the current and next line", () => {
      h.load = load("synced", FIVE);
      h.row = 1;
      const html = render();
      expect((html.match(/class="[^"]*next/g) ?? []).length).toBe(1);
      expect(html).not.toContain("data-role");
      expect(html).not.toContain("one");
    });
  });
});
