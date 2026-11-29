// -- Test Imports --
import { describe, expect, it, vi } from "vitest";

// -- IPC Imports --
import { lyricsForTrack } from "../../lib/ipc";

// -- Unit Imports --
import { useLyrics } from "./useLyrics";
import type { LyricsLoad } from "./useLyrics";

// -- Type Imports --
import type { LyricsView } from "../../types";

interface Effect {
  deps: readonly unknown[];
  cleanup: (() => void) | undefined;
}

const h = vi.hoisted(() => ({
  states: [] as unknown[],
  stateAt: 0,
  effects: [] as (Effect | undefined)[],
  effectAt: 0,
  stream: false,
}));

// State and effects persist across renders by call order; an effect reruns in place when its dependencies
// change, after the cleanup of its last run, as it would after a commit.
vi.mock("react", async (orig) => ({
  ...(await orig<typeof import("react")>()),
  useState: (init: unknown) => {
    const at = h.stateAt++;
    if (!(at in h.states)) h.states[at] = init;
    return [h.states[at], (next: unknown) => (h.states[at] = next)];
  },
  useEffect: (fn: () => void | (() => void), deps: readonly unknown[]) => {
    const at = h.effectAt++;
    const prev = h.effects[at];
    if (prev && deps.every((d, i) => Object.is(d, prev.deps[i]))) return;
    prev?.cleanup?.();
    const cleanup = fn();
    h.effects[at] = { deps, cleanup: typeof cleanup === "function" ? cleanup : undefined };
  },
}));
vi.mock("./store", () => ({
  usePlayerStore: (select: (s: unknown) => unknown) =>
    select({ status: { start_seq: 3, queue_index: 0, stream: null }, queue: [] }),
  streamSelectors: { isStream: () => h.stream },
}));
vi.mock("../../lib/ipc", () => ({ lyricsForTrack: vi.fn() }));

const viewNamed = (name: string): LyricsView => ({
  doc: {
    lines: [],
    meta: { ar: null, ti: null, al: null, by: null, length: null, other: [] },
    offset_ms: 0,
    line_ending: "lf",
    final_newline: true,
    bom: false,
    encoding: "UTF-8",
    encoding_origin: "utf8",
    malformed: false,
    kind: "synced",
  },
  source: { kind: "sidecar", name, lyrics: "synced", lang: null },
  others: [],
  shared_stem: false,
  editable: true,
  sidecar_hash: null,
});

const render = (trackId: number): LyricsLoad => {
  h.stateAt = 0;
  h.effectAt = 0;
  return useLyrics(trackId);
};

describe("useLyrics", () => {
  it("never shows a track's lyrics that arrive after the switch to another track", async () => {
    const pending = new Map<number, (view: LyricsView) => void>();
    vi.mocked(lyricsForTrack).mockImplementation(
      (id) => new Promise((resolve) => pending.set(id, resolve)),
    );
    const shown: Array<string | null | undefined> = [];
    const look = (trackId: number) => shown.push(render(trackId).view?.source?.name);

    look(101);
    look(102);
    pending.get(102)!(viewNamed("B.lrc"));
    await Promise.resolve();
    await Promise.resolve();
    look(102);
    pending.get(101)!(viewNamed("A.lrc"));
    await Promise.resolve();
    await Promise.resolve();
    look(102);

    expect(shown).toEqual([undefined, undefined, "B.lrc", "B.lrc"]);
    expect(shown).not.toContain("A.lrc");
  });

  it("fetches an opened file's lyrics, and none for a stream item", async () => {
    vi.mocked(lyricsForTrack).mockResolvedValue({ ...viewNamed("Opened.lrc"), editable: false });
    render(-4);
    expect(vi.mocked(lyricsForTrack)).toHaveBeenLastCalledWith(-4);
    await Promise.resolve();
    await Promise.resolve();
    expect(render(-4).view?.source?.name).toBe("Opened.lrc");

    vi.mocked(lyricsForTrack).mockClear();
    h.stream = true;
    expect(render(-5).shape).toBe("none");
    expect(vi.mocked(lyricsForTrack)).not.toHaveBeenCalled();
    h.stream = false;
  });
});
