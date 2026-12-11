// -- Library Imports --
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// -- IPC Imports --
import { trackCovers } from "../../lib/ipc";

// -- Utils Imports --
import {
  invalidateTrackCover,
  peekTrackCover,
  refreshMissingTrackCovers,
  requestTrackCover,
  resetTrackCoverBatch,
  trackCoverVersion,
} from "./trackCoverBatch";

vi.mock("../../lib/ipc", () => ({ trackCovers: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ convertFileSrc: (p: string) => `asset:${p}` }));

const mocked = vi.mocked(trackCovers);

function answer(ids: number[]) {
  return ids.map((track_id) => ({
    track_id,
    cover: { path: `c${track_id}`, width: 1, height: 1, source: "embedded" as const },
  }));
}

describe("trackCoverBatch", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mocked.mockReset();
    mocked.mockImplementation(async (ids) => answer(ids));
    resetTrackCoverBatch();
  });
  afterEach(() => vi.useRealTimers());

  it("coalesces every request in a frame into one call per size", async () => {
    const all = [1, 2, 3].map((id) => requestTrackCover(id, "thumb"));
    const other = requestTrackCover(4, "detail");
    await vi.runAllTimersAsync();
    expect(mocked).toHaveBeenCalledTimes(2);
    expect(mocked).toHaveBeenCalledWith([1, 2, 3], "thumb");
    expect(await Promise.all(all)).toEqual(["asset:c1", "asset:c2", "asset:c3"]);
    expect(await other).toBe("asset:c4");
  });

  it("shares a repeat request and answers a cached one without a call", async () => {
    const first = requestTrackCover(1, "thumb");
    const again = requestTrackCover(1, "thumb");
    await vi.runAllTimersAsync();
    expect(await first).toBe(await again);
    expect(mocked).toHaveBeenCalledTimes(1);
    expect(mocked).toHaveBeenCalledWith([1], "thumb");
    expect(await requestTrackCover(1, "thumb")).toBe("asset:c1");
    expect(mocked).toHaveBeenCalledTimes(1);
  });

  it("caches no art as null, and reads an id missing from the answer the same way", async () => {
    mocked.mockResolvedValueOnce([{ track_id: 7, cover: null }]);
    const bare = requestTrackCover(7, "thumb");
    const unknown = requestTrackCover(8, "thumb");
    await vi.runAllTimersAsync();
    expect(await bare).toBeNull();
    expect(await unknown).toBeNull();
    expect(peekTrackCover(7, "thumb")).toBeNull();
    await requestTrackCover(7, "thumb");
    expect(mocked).toHaveBeenCalledTimes(1);
  });

  it("rejects on a failed call and does not cache it, so the next ask retries", async () => {
    mocked.mockRejectedValueOnce(new Error("boom"));
    const failed = requestTrackCover(7, "thumb");
    const caught = expect(failed).rejects.toThrow("boom");
    await vi.runAllTimersAsync();
    await caught;
    expect(peekTrackCover(7, "thumb")).toBeUndefined();

    const retry = requestTrackCover(7, "thumb");
    await vi.runAllTimersAsync();
    expect(await retry).toBe("asset:c7");
  });

  it("invalidation clears every size of the track and leaves others", async () => {
    void requestTrackCover(1, "thumb");
    void requestTrackCover(1, "detail");
    void requestTrackCover(2, "thumb");
    await vi.runAllTimersAsync();

    invalidateTrackCover(1);
    expect(peekTrackCover(1, "thumb")).toBeUndefined();
    expect(peekTrackCover(1, "detail")).toBeUndefined();
    expect(peekTrackCover(2, "thumb")).toBe("asset:c2");
  });

  it("does not cache an answer that lands after its track was invalidated", async () => {
    let release: (v: ReturnType<typeof answer>) => void = () => {};
    mocked.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));
    void requestTrackCover(1, "thumb");
    await vi.runAllTimersAsync();

    invalidateTrackCover(1);
    release(answer([1]));
    await vi.runAllTimersAsync();
    expect(peekTrackCover(1, "thumb")).toBeUndefined();

    const fresh = requestTrackCover(1, "thumb");
    await vi.runAllTimersAsync();
    expect(await fresh).toBe("asset:c1");
    expect(mocked).toHaveBeenCalledTimes(2);
  });

  it("forgets a cached no art on a refresh and keeps a cached cover", async () => {
    mocked.mockImplementationOnce(async () => [{ track_id: 1, cover: null }, ...answer([2])]);
    const both = [requestTrackCover(1, "thumb"), requestTrackCover(2, "thumb")];
    await vi.runAllTimersAsync();
    await Promise.all(both);
    const two = trackCoverVersion(2);
    refreshMissingTrackCovers();
    expect(peekTrackCover(1, "thumb")).toBeUndefined();
    expect(peekTrackCover(2, "thumb")).toBe("asset:c2");
    expect(trackCoverVersion(2)).toBe(two);
    const again = requestTrackCover(1, "thumb");
    await vi.runAllTimersAsync();
    expect(await again).toBe("asset:c1");
  });
});
