// -- Test Imports --
import { beforeEach, describe, expect, it, vi } from "vitest";

// -- IPC Imports --
import { lyricsForTrack } from "../../lib/ipc";

// -- Unit Imports --
import { fetchLyrics, forgetLyrics, lyricsLoadOf } from "./useLyrics";

// -- Type Imports --
import type { LyricsKind, LyricsView } from "../../types";

vi.mock("../../lib/ipc", () => ({ lyricsForTrack: vi.fn() }));

const view = (kind: LyricsKind | null): LyricsView => ({
  doc:
    kind == null
      ? null
      : {
          lines: [],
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
  source: kind == null ? null : { kind: "sidecar", name: "Song.lrc", lyrics: kind, lang: null },
  others: [],
  shared_stem: false,
  editable: true,
  sidecar_hash: null,
});

beforeEach(() => {
  vi.mocked(lyricsForTrack).mockReset();
  vi.mocked(lyricsForTrack).mockResolvedValue(view("synced"));
  for (const id of [1, 2, 3, 4]) forgetLyrics(id);
});

describe("fetchLyrics", () => {
  it("serves a track fetched ahead at the previous start without a second read", async () => {
    await fetchLyrics(1, 5);
    await fetchLyrics(1, 6);
    expect(lyricsForTrack).toHaveBeenCalledTimes(1);
  });

  it("reads again once the entry is older than the previous start", async () => {
    await fetchLyrics(2, 5);
    await fetchLyrics(2, 7);
    expect(lyricsForTrack).toHaveBeenCalledTimes(2);
  });

  it("shares one read between surfaces asking at the same start", async () => {
    const [a, b] = await Promise.all([fetchLyrics(3, 9), fetchLyrics(3, 9)]);
    expect(a).toBe(b);
    expect(lyricsForTrack).toHaveBeenCalledTimes(1);
  });

  it("reads a failure as none and does not keep it", async () => {
    vi.mocked(lyricsForTrack).mockRejectedValueOnce(new Error("offline"));
    expect(await fetchLyrics(4, 1)).toBeNull();
    expect(await fetchLyrics(4, 1)).not.toBeNull();
    expect(lyricsForTrack).toHaveBeenCalledTimes(2);
  });
});

describe("lyricsLoadOf", () => {
  it("shapes a view by its kind; word stamps read as synced", () => {
    expect(lyricsLoadOf(null).shape).toBe("none");
    expect(lyricsLoadOf(view(null)).shape).toBe("none");
    expect(lyricsLoadOf(view("none")).shape).toBe("none");
    expect(lyricsLoadOf(view("plain")).shape).toBe("plain");
    expect(lyricsLoadOf(view("synced")).shape).toBe("synced");
    expect(lyricsLoadOf(view("words")).shape).toBe("synced");
  });
});
