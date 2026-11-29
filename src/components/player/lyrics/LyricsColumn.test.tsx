// -- Test Imports --
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";

// -- Unit Imports --
import { LyricsColumn } from "./LyricsColumn";
import { lyricsLoadOf } from "../../../state/player/useLyrics";

// -- Type Imports --
import type { LyricsLoad } from "../../../state/player/useLyrics";
import type { LyricsKind, LyricsLine, LyricsSourceInfo, LyricsView } from "../../../types";

const h = vi.hoisted(() => ({
  load: null as unknown as LyricsLoad,
  row: 1,
}));

vi.mock("../../../state/player/useLyrics", async (orig) => ({
  ...(await orig<typeof import("../../../state/player/useLyrics")>()),
  useLyrics: () => h.load,
}));
vi.mock("../../../state/player/useLyricsLine", () => ({ useLyricsLine: () => h.row }));
vi.mock("../../../state/player/store", () => ({ usePlayerActions: () => ({ seek: vi.fn() }) }));
vi.mock("../QueueColumnHeader", () => ({
  QueueColumnHeader: ({ actions }: { actions?: ReactNode }) => <header>{actions}</header>,
}));
vi.mock("./LyricsEditButton", () => ({ LyricsEditButton: () => <button data-pencil="" /> }));
vi.mock("../../common/ScrollArea/ScrollArea", () => ({
  ScrollArea: ({ children }: { children: ReactNode }) => <div>{children}</div>,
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

const SIDECAR: LyricsSourceInfo = { kind: "sidecar", name: "Paper Lanterns.lrc", lyrics: "synced", lang: null };
const TAGS: LyricsSourceInfo = { kind: "tags", name: null, lyrics: "plain", lang: "eng" };

const view = (kind: LyricsKind, lines: LyricsLine[], source: LyricsSourceInfo, others: LyricsSourceInfo[] = []): LyricsView => ({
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
  source,
  others,
  shared_stem: false,
  sidecar_hash: null,
  editable: true,
});

const SYNCED = [
  line("Paper lanterns on the water", [12400]),
  line("drifting where the harbour bends", [17850]),
  line("", [23100]),
  line("an untimed line"),
];

const render = (trackId = 7) => renderToStaticMarkup(<LyricsColumn trackId={trackId} />);

beforeEach(() => {
  h.row = 1;
  h.load = lyricsLoadOf(view("synced", SYNCED, SIDECAR));
});

describe("LyricsColumn", () => {
  it("lists synced lines with the current one marked, each line direction-neutral", () => {
    const html = render();
    expect(html).toContain('<ol class="');
    expect(html).toContain('aria-label="Lyrics"');
    expect(html.match(/aria-current="true"/g)).toHaveLength(1);
    expect(html).toMatch(/aria-current="true" tabindex="0">drifting where the harbour bends/);
    expect(html.match(/<li[^>]*dir="auto"/g)).toHaveLength(4);
    expect(html).not.toContain("aria-live");
  });

  it("gives the list one tab stop and no stop or seek on an untimed line", () => {
    const html = render();
    expect(html.match(/tabindex="0"/g)).toHaveLength(1);
    expect(html).toMatch(/<li class="[^"]*" dir="auto">an untimed line<\/li>/);
  });

  it("reads a gap as instrumental", () => {
    expect(render()).toContain('aria-label="Instrumental"');
  });

  it("names the sidecar in the foot, and shows the resume pill only once the follow pauses", () => {
    const html = render();
    expect(html).toContain("From Paper Lanterns.lrc");
    expect(html).not.toContain("Back to the current line");
    expect(html).not.toContain("aria-haspopup");
  });

  it("names the tags for synced lyrics from the file's tags", () => {
    h.load = lyricsLoadOf(view("synced", SYNCED, { ...SIDECAR, kind: "tags", name: null }));
    expect(render()).toContain("From the file&#x27;s tags");
  });

  it("offers the other sources when there is more than one", () => {
    h.load = lyricsLoadOf(view("synced", SYNCED, SIDECAR, [TAGS]));
    const html = render();
    expect(html).toContain("1 other source");
    expect(html).toContain('aria-haspopup="menu"');
  });

  it("shows plain lyrics as static stanzas with no list", () => {
    h.load = lyricsLoadOf(
      view("plain", [line("Harbour lights are coming on"), line("one by one along the wall"), line(""), line("Every boat")], TAGS),
    );
    const html = render();
    expect(html).not.toContain("<ol");
    expect(html.match(/<p class/g)).toHaveLength(2);
    expect(html).toContain('dir="auto">one by one along the wall');
    expect(html).toContain("From the file&#x27;s tags");
  });

  it("says where Plisto looks when the track has none, with no foot", () => {
    h.load = lyricsLoadOf(null);
    const html = render();
    expect(html).toContain("No lyrics for this track");
    expect(html).toContain("Plisto reads a .lrc file next to the music file, or lyrics in its tags.");
    expect(html).not.toContain("From ");
  });

  it("shows the pencil for plain and synced lyrics only, never while loading or with none", () => {
    expect(render()).toContain("data-pencil");
    h.load = lyricsLoadOf(view("plain", [line("Harbour lights")], TAGS));
    expect(render()).toContain("data-pencil");
    h.load = { shape: "loading", view: null, doc: null };
    expect(render()).not.toContain("data-pencil");
    h.load = lyricsLoadOf(null);
    expect(render()).not.toContain("data-pencil");
  });

  it("shows an opened file's lyrics with no door to edit them", () => {
    h.load = lyricsLoadOf({ ...view("synced", SYNCED, { ...SIDECAR, kind: "tags", name: null }), editable: false });
    const html = render(-3);
    expect(html).toContain("drifting where the harbour bends");
    expect(html).toContain("From the file&#x27;s tags");
    expect(html).not.toContain("data-pencil");
  });

  it("says an opened file with no lyrics is read-only, with no Add lyrics door", () => {
    h.load = lyricsLoadOf(null);
    const html = render(-3);
    expect(html).toContain("No lyrics for this track");
    expect(html).toContain("Files opened from outside the library are read-only.");
    expect(html).not.toContain("Add lyrics");
    expect(html).not.toContain("<button");
    expect(render()).toContain("Add lyrics");
  });

  it("keeps the plate empty while the lyrics load", () => {
    h.load = { shape: "loading", view: null, doc: null };
    const html = render();
    expect(html).not.toContain("No lyrics for this track");
    expect(html).not.toContain("<ol");
  });
});
