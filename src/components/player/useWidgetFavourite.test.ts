// -- Test Imports --
import { describe, expect, it, vi } from "vitest";

// -- Unit Imports --
import { followTrackRating } from "./useWidgetFavourite";

// -- Type Imports --
import type { RatingSources } from "./useWidgetFavourite";
import type { TrackRating } from "../../types";

vi.mock("../../lib/ipc", () => ({
  RATINGS_EVENT: "library:ratings",
  getTrackRating: () => Promise.resolve(),
  setTrackFavourite: () => Promise.resolve([]),
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: () => Promise.resolve(() => {}) }));

const rating = (favourite: boolean): TrackRating => ({
  track_id: 7,
  stars: 0,
  from_file: false,
  favourite,
  unratable: null,
});

// Fake sources: a mutable stored value, the event handler and the focus handler the test fires.
function rig() {
  const state = {
    stored: rating(false),
    handler: null as (() => void) | null,
    focusHandler: null as (() => void) | null,
  };
  const sources: RatingSources = {
    read: () => Promise.resolve(state.stored),
    listen: (event, handler) => {
      expect(event).toBe("library:ratings");
      state.handler = handler;
      return Promise.resolve(() => {
        state.handler = null;
      });
    },
    focus: {
      addEventListener: (_type: string, fn: unknown) => {
        state.focusHandler = fn as () => void;
      },
      removeEventListener: () => {
        state.focusHandler = null;
      },
    },
  };
  return { state, sources };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

describe("followTrackRating", () => {
  it("reads the track on start", async () => {
    const { sources } = rig();
    const reads: TrackRating[] = [];
    followTrackRating(7, sources, (r) => reads.push(r));
    await settle();
    expect(reads).toEqual([rating(false)]);
  });

  it("re-reads when a rating event arrives", async () => {
    const { state, sources } = rig();
    const reads: TrackRating[] = [];
    followTrackRating(7, sources, (r) => reads.push(r));
    await settle();
    state.stored = rating(true);
    state.handler?.();
    await settle();
    expect(reads[reads.length - 1]?.favourite).toBe(true);
  });

  it("re-reads on window focus, which is how a restore point reaches the widget", async () => {
    const { state, sources } = rig();
    const reads: TrackRating[] = [];
    followTrackRating(7, sources, (r) => reads.push(r));
    await settle();
    state.stored = rating(true);
    state.focusHandler?.();
    await settle();
    expect(reads[reads.length - 1]?.favourite).toBe(true);
  });

  it("drops a read that finishes after a newer one started", async () => {
    const { state, sources } = rig();
    const pending: Array<(r: TrackRating) => void> = [];
    sources.read = () => new Promise((resolve) => pending.push(resolve));
    const reads: TrackRating[] = [];
    followTrackRating(7, sources, (r) => reads.push(r));
    await settle();
    state.handler?.();
    pending[1](rating(true));
    pending[0](rating(false));
    await settle();
    expect(reads).toEqual([rating(true)]);
  });

  it("stops listening once stopped", async () => {
    const { state, sources } = rig();
    const { stop } = followTrackRating(7, sources, () => {});
    await settle();
    stop();
    expect(state.handler).toBeNull();
    expect(state.focusHandler).toBeNull();
  });

});

describe("flip", () => {
  it("shows the flip at once and keeps it when the write lands", async () => {
    const { sources } = rig();
    const reads: TrackRating[] = [];
    const f = followTrackRating(7, sources, (r) => reads.push(r));
    await settle();
    f.flip(true, () => Promise.resolve([]));
    expect(reads[reads.length - 1].favourite).toBe(true);
    await settle();
    expect(reads[reads.length - 1].favourite).toBe(true);
  });

  it("re-reads the stored value after a failed write", async () => {
    const { sources } = rig();
    const reads: TrackRating[] = [];
    const f = followTrackRating(7, sources, (r) => reads.push(r));
    await settle();
    f.flip(true, () => Promise.reject(new Error("no")));
    expect(reads[reads.length - 1].favourite).toBe(true);
    await settle();
    expect(reads[reads.length - 1].favourite).toBe(false);
  });

  it("restores the last known read when the re-read fails too", async () => {
    const { sources } = rig();
    const reads: TrackRating[] = [];
    const f = followTrackRating(7, sources, (r) => reads.push(r));
    await settle();
    sources.read = () => Promise.reject(new Error("no"));
    f.flip(true, () => Promise.reject(new Error("no")));
    await settle();
    expect(reads[reads.length - 1]).toEqual(rating(false));
  });

  it("drops the failure re-read when the track changed meanwhile", async () => {
    const { sources } = rig();
    const reads: TrackRating[] = [];
    const f = followTrackRating(7, sources, (r) => reads.push(r));
    await settle();
    let fail: (e: Error) => void = () => {};
    f.flip(true, () => new Promise((_, reject) => (fail = reject)));
    const count = reads.length;
    f.stop();
    fail(new Error("no"));
    await settle();
    expect(reads).toHaveLength(count);
  });

  it("beats a read already in flight", async () => {
    const { state, sources } = rig();
    const reads: TrackRating[] = [];
    const f = followTrackRating(7, sources, (r) => reads.push(r));
    await settle();
    const pending: Array<(r: TrackRating) => void> = [];
    sources.read = () => new Promise((resolve) => pending.push(resolve));
    state.focusHandler?.();
    f.flip(true, () => Promise.resolve([]));
    pending[0](rating(false));
    await settle();
    expect(reads[reads.length - 1].favourite).toBe(true);
  });
});
