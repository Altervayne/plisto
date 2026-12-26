// -- Test Imports --
import { describe, expect, it, vi } from "vitest";

// -- Unit Imports --
import { createLibraryHold } from "./libraryHold";

/** A player the test moves by hand. */
function player(start: { playing: boolean; trackId: number | null; positionSecs: number }) {
  const state = { startSeq: 0, ...start };
  const port = {
    read: () => ({ ...state }),
    pause: vi.fn(() => {
      state.playing = false;
    }),
    stopPreview: vi.fn(() => {
      state.playing = false;
    }),
    restore: vi.fn(),
  };
  return { state, port };
}

/** A write the test settles by hand. */
function write() {
  let resolve!: () => void;
  const promise = new Promise<void>((res) => {
    resolve = res;
  });
  const settle = async () => {
    resolve();
    await promise;
    await Promise.resolve();
  };
  return { promise, settle };
}

describe("createLibraryHold", () => {
  it("pauses on entry and restores at once when nothing is written", () => {
    const { port } = player({ playing: true, trackId: 5, positionSecs: 30 });
    const hold = createLibraryHold(port);
    hold.enter("trackEditor");
    expect(port.pause).toHaveBeenCalledTimes(1);
    hold.leave("trackEditor");
    expect(port.restore).toHaveBeenCalledWith(30, true);
  });

  it("stops a sounding preview on leave", () => {
    const { state, port } = player({ playing: false, trackId: 5, positionSecs: 30 });
    const hold = createLibraryHold(port);
    hold.enter("trackEditor");
    Object.assign(state, { playing: true, trackId: null });
    hold.leave("trackEditor");
    expect(port.stopPreview).toHaveBeenCalledTimes(1);
  });

  it("holds the restore while a write is in flight, then runs it", async () => {
    const { port } = player({ playing: true, trackId: 5, positionSecs: 30 });
    const hold = createLibraryHold(port);
    const work = write();
    hold.enter("trackEditor");
    hold.hold(work.promise);
    hold.leave("trackEditor");
    expect(hold.busy()).toBe(true);
    expect(port.restore).not.toHaveBeenCalled();
    await work.settle();
    expect(hold.busy()).toBe(false);
    expect(port.restore).toHaveBeenCalledWith(30, true);
  });

  it("takes a waiting restore back on re-entry and keeps the first capture", async () => {
    const { port } = player({ playing: true, trackId: 5, positionSecs: 30 });
    const hold = createLibraryHold(port);
    const work = write();
    hold.enter("trackEditor");
    hold.hold(work.promise);
    hold.leave("trackEditor");
    hold.enter("trackEditor");
    await work.settle();
    expect(port.restore).not.toHaveBeenCalled();
    hold.leave("trackEditor");
    expect(port.restore).toHaveBeenCalledWith(30, true);
  });

  it("captures afresh on re-entry when the player moved while away", async () => {
    const { state, port } = player({ playing: true, trackId: 5, positionSecs: 30 });
    const hold = createLibraryHold(port);
    const work = write();
    hold.enter("trackEditor");
    hold.hold(work.promise);
    hold.leave("trackEditor");
    Object.assign(state, { playing: true, trackId: 9, positionSecs: 2 });
    hold.enter("trackEditor");
    await work.settle();
    expect(port.restore).not.toHaveBeenCalled();
    hold.leave("trackEditor");
    expect(port.restore).toHaveBeenCalledWith(2, true);
  });

  it("drops the restore when the player moved since leaving", async () => {
    const { state, port } = player({ playing: false, trackId: 5, positionSecs: 30 });
    const hold = createLibraryHold(port);
    const work = write();
    hold.enter("trackEditor");
    hold.hold(work.promise);
    hold.leave("trackEditor");
    Object.assign(state, { playing: true, trackId: 12 });
    await work.settle();
    expect(port.restore).not.toHaveBeenCalled();
  });

  it("drops the restore when the play head moved, and keeps it within the slack", async () => {
    for (const [moveTo, restored] of [
      [31, false],
      [30.4, true],
    ] as const) {
      const { state, port } = player({ playing: false, trackId: 5, positionSecs: 30 });
      const hold = createLibraryHold(port);
      const work = write();
      hold.enter("trackEditor");
      hold.hold(work.promise);
      hold.leave("trackEditor");
      state.positionSecs = moveTo;
      await work.settle();
      expect(port.restore.mock.calls.length, String(moveTo)).toBe(restored ? 1 : 0);
    }
  });

  it("restores after a stopped preview, whatever its play head read", async () => {
    const { state, port } = player({ playing: false, trackId: 5, positionSecs: 30 });
    const hold = createLibraryHold(port);
    const work = write();
    hold.enter("trackEditor");
    Object.assign(state, { playing: true, trackId: null, positionSecs: 12 });
    hold.hold(work.promise);
    hold.leave("trackEditor");
    state.positionSecs = 0;
    await work.settle();
    expect(port.restore).toHaveBeenCalledWith(30, false);
  });

  it("seats a rewritten captured track from the start, and leaves another track's position", async () => {
    const { port } = player({ playing: true, trackId: 5, positionSecs: 30 });
    const hold = createLibraryHold(port);
    const work = write();
    hold.enter("trackEditor");
    hold.hold(work.promise);
    hold.fileRewritten(6);
    hold.leave("trackEditor");
    hold.enter("trackEditor");
    hold.fileRewritten(5);
    hold.leave("trackEditor");
    await work.settle();
    expect(port.restore).toHaveBeenCalledWith(0, true);
  });

  it("reports the capture only while a surface holds, the same capture after a handover", () => {
    const { port } = player({ playing: true, trackId: 5, positionSecs: 30 });
    const hold = createLibraryHold(port);
    expect(hold.captured()).toBeNull();
    hold.enter("trackEditor");
    hold.enter("lyrics");
    expect(hold.captured()).toEqual({ wasPlaying: true, hadTrack: true, trackId: 5, startSeq: 0 });
    hold.leave("lyrics");
    expect(hold.captured()).toBeNull();
  });

  it("restores nothing after forget, but still stops a sounding preview on leave", () => {
    const { state, port } = player({ playing: true, trackId: 5, positionSecs: 30 });
    const hold = createLibraryHold(port);
    hold.enter("lyrics");
    hold.forget("trackEditor");
    expect(hold.captured()).not.toBeNull();
    hold.forget("lyrics");
    Object.assign(state, { playing: true, trackId: null });
    hold.leave("lyrics");
    expect(port.stopPreview).toHaveBeenCalledTimes(1);
    expect(port.restore).not.toHaveBeenCalled();
  });

  it("hands the hold to a second surface, keeping the capture, and ignores the first one's leave", () => {
    const { state, port } = player({ playing: true, trackId: 5, positionSecs: 30 });
    const hold = createLibraryHold(port);
    hold.enter("trackEditor");
    hold.enter("lyrics");
    expect(port.pause).toHaveBeenCalledTimes(1);
    hold.leave("trackEditor");
    expect(port.restore).not.toHaveBeenCalled();
    Object.assign(state, { playing: true, trackId: null });
    hold.leave("lyrics");
    expect(port.stopPreview).toHaveBeenCalledTimes(1);
    expect(port.restore).toHaveBeenCalledWith(30, true);
  });

  it("runs enter, preview, leave, restore for one surface", () => {
    const { state, port } = player({ playing: true, trackId: 5, positionSecs: 30 });
    const hold = createLibraryHold(port);
    hold.enter("lyrics");
    Object.assign(state, { playing: true, trackId: null, positionSecs: 4 });
    hold.leave("lyrics");
    expect(port.stopPreview).toHaveBeenCalledTimes(1);
    expect(port.restore).toHaveBeenCalledTimes(1);
    expect(port.restore).toHaveBeenCalledWith(30, true);
  });

  it("keeps the hold across a hidden Track Editor session while Lyrics holds", async () => {
    const { port } = player({ playing: true, trackId: 5, positionSecs: 30 });
    const hold = createLibraryHold(port);
    const work = write();
    hold.enter("trackEditor");
    hold.hold(work.promise);
    hold.leave("trackEditor");
    hold.enter("lyrics");
    await work.settle();
    expect(port.restore).not.toHaveBeenCalled();
    hold.leave("lyrics");
    expect(port.restore).toHaveBeenCalledWith(30, true);
  });

  it("restores nothing after a seated plugin stream", () => {
    const { port } = player({ playing: true, trackId: null, positionSecs: 0 });
    const hold = createLibraryHold(port);
    hold.enter("lyrics");
    expect(port.pause).toHaveBeenCalledTimes(1);
    hold.leave("lyrics");
    expect(port.restore).not.toHaveBeenCalled();
  });

  it("holds a handed-over surface's restore for a write in flight", async () => {
    const { port } = player({ playing: false, trackId: 5, positionSecs: 30 });
    const hold = createLibraryHold(port);
    const work = write();
    hold.enter("trackEditor");
    hold.hold(work.promise);
    hold.enter("lyrics");
    hold.leave("lyrics");
    expect(port.restore).not.toHaveBeenCalled();
    await work.settle();
    expect(port.restore).toHaveBeenCalledWith(30, false);
  });

  it("drops the restore when a library track started playing during the hold", () => {
    const { state, port } = player({ playing: true, trackId: 5, positionSecs: 30 });
    const hold = createLibraryHold(port);
    hold.enter("lyrics");
    Object.assign(state, { playing: true, trackId: 9, positionSecs: 1, startSeq: 1 });
    hold.leave("lyrics");
    expect(port.restore).not.toHaveBeenCalled();
    expect(port.stopPreview).not.toHaveBeenCalled();
  });

  it("restores when the pause sent on entering was not reported before leaving", () => {
    const { port } = player({ playing: true, trackId: 5, positionSecs: 30 });
    port.pause.mockImplementation(() => {});
    const hold = createLibraryHold(port);
    hold.enter("trackEditor");
    hold.leave("trackEditor");
    expect(port.restore).toHaveBeenCalledWith(30, true);
  });

  it("reports holding while a surface holds and while a restore waits on the write", async () => {
    const { port } = player({ playing: true, trackId: 5, positionSecs: 30 });
    const hold = createLibraryHold(port);
    const work = write();
    expect(hold.holding()).toBe(false);
    hold.enter("lyrics");
    expect(hold.holding()).toBe(true);
    hold.hold(work.promise);
    hold.leave("lyrics");
    expect(hold.holding()).toBe(true);
    await work.settle();
    expect(hold.holding()).toBe(false);
  });
});
