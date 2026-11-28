// -- Test Imports --
import { beforeEach, describe, expect, it, vi } from "vitest";

// -- IPC Imports --
import { lyricsForTrack } from "../../lib/ipc";

// -- Unit Imports --
import { chooseLyricsSource, fetchLyrics, forgetLyrics, useLyrics } from "./useLyrics";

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
  current: 1 as number | null,
  shift: false,
}));

// State and effects persist across renders by call order, as in the late-arrival test.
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
    select({ status: { start_seq: 3, queue_index: 0, stream: null }, queue: [h.current] }),
  streamSelectors: { isStream: () => false },
}));
vi.mock("../../lib/ipc", () => ({ lyricsForTrack: vi.fn() }));

const viewFor = (index: number): LyricsView => ({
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
  source: { kind: index === 0 ? "sidecar" : "tags", name: `s${index}`, lyrics: "synced", lang: null },
  source_index: index,
  others: [],
  shared_stem: false,
  editable: true,
  sidecar_hash: null,
});

const render = (trackId: number) => {
  h.stateAt = 0;
  h.effectAt = 0;
  return useLyrics(trackId);
};
const settle = async () => {
  for (let i = 0; i < 4; i++) await Promise.resolve();
};

beforeEach(() => {
  h.states = [];
  h.effects = [];
  h.current = 1;
  h.shift = false;
  vi.mocked(lyricsForTrack).mockReset();
  vi.mocked(lyricsForTrack).mockImplementation(async (_id, _enc, source) => viewFor(h.shift ? 0 : (source ?? 0)));
  chooseLyricsSource(1, 0);
  for (const id of [1, 2]) forgetLyrics(id);
});

describe("lyrics source pick", () => {
  it("reads the picked source and shows it", async () => {
    render(1);
    await settle();
    expect(render(1).view?.source?.name).toBe("s0");
    chooseLyricsSource(1, 1);
    render(1);
    await settle();
    expect(lyricsForTrack).toHaveBeenLastCalledWith(1, undefined, 1);
    expect(render(1).view?.source?.name).toBe("s1");
  });

  it("drops the pick when the track changes, and keeps it off on return", async () => {
    chooseLyricsSource(1, 1);
    render(1);
    await settle();
    h.current = 2;
    render(2);
    await settle();
    expect(vi.mocked(lyricsForTrack).mock.calls.slice(-1)[0]).toEqual([2]);
    h.current = 1;
    render(1);
    await settle();
    expect(vi.mocked(lyricsForTrack).mock.calls.slice(-1)[0]).toEqual([1]);
    expect(render(1).view?.source?.name).toBe("s0");
  });

  it("ignores a caller asking about another id when the playing track is unchanged", async () => {
    chooseLyricsSource(1, 1);
    render(1);
    await settle();
    render(2);
    await settle();
    render(1);
    await settle();
    expect(render(1).view?.source?.name).toBe("s1");
  });

  it("drops a pick the read did not honour and falls back to the first source", async () => {
    h.shift = true;
    chooseLyricsSource(1, 1);
    render(1);
    await settle();
    render(1);
    await settle();
    expect(lyricsForTrack).toHaveBeenLastCalledWith(1);
    expect(render(1).view?.source?.name).toBe("s0");
  });

  it("caches each source of a track on its own", async () => {
    await fetchLyrics(1, 5);
    await fetchLyrics(1, 5, 1);
    await fetchLyrics(1, 5, 1);
    await fetchLyrics(1, 5);
    expect(lyricsForTrack).toHaveBeenCalledTimes(2);
    forgetLyrics(1);
    await fetchLyrics(1, 5, 1);
    expect(lyricsForTrack).toHaveBeenCalledTimes(3);
  });
});
