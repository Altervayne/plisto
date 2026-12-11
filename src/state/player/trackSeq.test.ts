// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { createTrackSeq } from "./trackSeq";

describe("createTrackSeq", () => {
  it("reads 0 for the first item and bumps on each item start", () => {
    const seq = createTrackSeq();
    expect(seq({ track_id: 4, start_seq: 7 })).toBe(0);
    expect(seq({ track_id: 4, start_seq: 7 })).toBe(0);
    expect(seq({ track_id: 5, start_seq: 8 })).toBe(1);
    // The same track starting again is a new item.
    expect(seq({ track_id: 5, start_seq: 9 })).toBe(2);
  });

  it("stays put through a seek or a pause, which move neither the track nor the start count", () => {
    const seq = createTrackSeq();
    const status = { track_id: 4, start_seq: 7, position_secs: 10, playing: true };
    expect(seq(status)).toBe(0);
    const sought = { ...status, position_secs: 95 };
    const paused = { ...status, playing: false };
    expect(seq(sought)).toBe(0);
    expect(seq(paused)).toBe(0);
  });
});
