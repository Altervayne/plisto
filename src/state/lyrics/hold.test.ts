// -- Test Imports --
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// -- Unit Imports --
import { releaseLyricsHold, useLyricsHold } from "./hold";

const h = vi.hoisted(() => ({
  status: { playing: true, track_id: 5 as number | null, stream: null as object | null, start_seq: 3 },
  listeners: [] as Array<(s: unknown) => void>,
  forget: vi.fn(),
  streamNow: null as { plugin_name: string } | null,
  capture: null as { wasPlaying: boolean; hadTrack: boolean; trackId: number | null; startSeq: number } | null,
  enter: vi.fn(),
  leave: vi.fn(),
}));

vi.mock("../player/store", () => ({
  usePlayerStore: {
    getState: () => ({ status: h.status, streamNow: h.streamNow }),
    subscribe: (listener: (s: unknown) => void) => {
      h.listeners.push(listener);
      return () => {
        h.listeners = h.listeners.filter((l) => l !== listener);
      };
    },
  },
}));
vi.mock("../player/appLibraryHold", () => ({
  appLibraryHold: { enter: h.enter, leave: h.leave, forget: h.forget, captured: () => h.capture },
}));

// A document that only carries listeners and a hidden flag, so the window hiding can be driven by hand.
function fakeDocument() {
  const target = new EventTarget();
  const doc = Object.assign(target, { hidden: false });
  vi.stubGlobal("document", doc);
  return doc;
}

const held = () => useLyricsHold.getState().held;

beforeEach(() => {
  h.status = { playing: true, track_id: 5, stream: null, start_seq: 3 };
  h.listeners = [];
  h.forget.mockClear();
  h.streamNow = null;
  h.capture = { wasPlaying: true, hadTrack: true, trackId: 5, startSeq: 3 };
  h.enter.mockClear();
  h.leave.mockClear();
  useLyricsHold.setState({ held: null });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the Lyrics hold", () => {
  it("takes the app's hold once, however often a preview starts", () => {
    useLyricsHold.getState().take();
    useLyricsHold.getState().take();
    expect(h.enter).toHaveBeenCalledTimes(1);
    expect(h.enter).toHaveBeenCalledWith("lyrics");
    expect(held()).toEqual({ kind: "playing", trackId: 5, plugin: null, startSeq: 3 });
  });

  it("reads what it found from the capture: paused music, or nothing at all", () => {
    h.capture = { wasPlaying: false, hadTrack: true, trackId: 5, startSeq: 3 };
    useLyricsHold.getState().take();
    expect(held()?.kind).toBe("paused");
    useLyricsHold.setState({ held: null });
    h.capture = { wasPlaying: false, hadTrack: false, trackId: null, startSeq: 3 };
    useLyricsHold.getState().take();
    expect(held()?.kind).toBe("nothing");
  });

  it("names a seated plugin stream", () => {
    h.status = { playing: true, track_id: null, stream: {}, start_seq: 3 };
    h.streamNow = { plugin_name: "Night Radio" };
    h.capture = { wasPlaying: true, hadTrack: false, trackId: null, startSeq: 3 };
    useLyricsHold.getState().take();
    expect(held()).toEqual({ kind: "stream", trackId: null, plugin: "Night Radio", startSeq: 3 });
  });

  it("is released on leaving the destination, and a release with no hold does nothing", () => {
    releaseLyricsHold();
    expect(h.leave).not.toHaveBeenCalled();
    useLyricsHold.getState().take();
    releaseLyricsHold();
    expect(h.leave).toHaveBeenCalledTimes(1);
    expect(h.leave).toHaveBeenCalledWith("lyrics");
    expect(held()).toBeNull();
    releaseLyricsHold();
    expect(h.leave).toHaveBeenCalledTimes(1);
  });

  it("is released when the window hides, and stops listening once released", () => {
    const doc = fakeDocument();
    useLyricsHold.getState().take();
    doc.hidden = true;
    doc.dispatchEvent(new Event("visibilitychange"));
    expect(h.leave).toHaveBeenCalledTimes(1);
    expect(held()).toBeNull();
    doc.dispatchEvent(new Event("visibilitychange"));
    expect(h.leave).toHaveBeenCalledTimes(1);
  });

  it("keeps the hold while the window shows", () => {
    const doc = fakeDocument();
    useLyricsHold.getState().take();
    doc.dispatchEvent(new Event("visibilitychange"));
    expect(h.leave).not.toHaveBeenCalled();
    expect(held()).not.toBeNull();
  });
});

describe("newer playback during the hold", () => {
  const emit = (status: Partial<typeof h.status>) => {
    for (const listener of h.listeners) listener({ status: { ...h.status, ...status } });
  };

  it("drops the restore and names the track the user started", () => {
    useLyricsHold.getState().take();
    emit({ playing: true, track_id: 9, start_seq: 4 });
    expect(h.forget).toHaveBeenCalledWith("lyrics");
    expect(held()).toMatchObject({ kind: "dropped", trackId: 9 });
  });

  it("ignores a preview, a pause and the held track still standing", () => {
    useLyricsHold.getState().take();
    emit({ playing: true, track_id: null, start_seq: 4 });
    emit({ playing: false, track_id: 9, start_seq: 4 });
    emit({ playing: true, track_id: 5, start_seq: 3 });
    expect(h.forget).not.toHaveBeenCalled();
    expect(held()?.kind).toBe("playing");
  });

  it("stops watching once released", () => {
    useLyricsHold.getState().take();
    useLyricsHold.getState().release();
    expect(h.listeners).toHaveLength(0);
  });
});

describe("a play after the user took over", () => {
  it("holds afresh: the user's track is paused and captured, with Resume to bring it back", () => {
    useLyricsHold.getState().take();
    h.status = { playing: true, track_id: 9, stream: null, start_seq: 4 };
    for (const listener of h.listeners) listener({ status: h.status });
    expect(held()?.kind).toBe("dropped");
    h.capture = { wasPlaying: true, hadTrack: true, trackId: 9, startSeq: 4 };
    useLyricsHold.getState().take();
    expect(h.leave).toHaveBeenCalledTimes(1);
    expect(h.enter).toHaveBeenCalledTimes(2);
    expect(held()).toEqual({ kind: "playing", trackId: 9, plugin: null, startSeq: 4 });
    expect(h.listeners).toHaveLength(1);
  });
});
