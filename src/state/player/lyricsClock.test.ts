// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { BEHIND_TOLERANCE_MS, anchorClock, clockAt } from "./lyricsClock";
import type { ClockStatus } from "./lyricsClock";

const status = (over: Partial<ClockStatus> = {}): ClockStatus => ({
  playing: true,
  track_id: 7,
  position_secs: 10,
  start_seq: 1,
  seek_seq: 0,
  ...over,
});

describe("lyrics clock", () => {
  it("runs on from the anchor while playing", () => {
    const clock = anchorClock(null, status(), 1000);
    expect(clockAt(clock, 1000)).toBe(10000);
    expect(clockAt(clock, 1750)).toBe(10750);
  });

  it("freezes on pause and runs again from the reported position on resume", () => {
    let clock = anchorClock(null, status(), 1000);
    clock = anchorClock(clock, status({ playing: false, position_secs: 10.4 }), 1400);
    expect(clockAt(clock, 1400)).toBe(10400);
    expect(clockAt(clock, 9000)).toBe(10400);
    clock = anchorClock(clock, status({ position_secs: 10.4 }), 9000);
    expect(clockAt(clock, 9500)).toBe(10900);
  });

  it("re-anchors outright on a seek, even backwards within the tolerance", () => {
    let clock = anchorClock(null, status(), 1000);
    clock = anchorClock(clock, status({ position_secs: 10.05, seek_seq: 1 }), 1200);
    expect(clockAt(clock, 1200)).toBe(10050);
  });

  it("re-anchors outright on a gapless start of the next item", () => {
    let clock = anchorClock(null, status({ position_secs: 184.9 }), 1000);
    clock = anchorClock(clock, status({ track_id: 8, position_secs: 0.02, start_seq: 2 }), 1150);
    expect(clock.trackId).toBe(8);
    expect(clockAt(clock, 1150)).toBe(20);
  });

  it("re-anchors on a restart of the same track", () => {
    let clock = anchorClock(null, status({ position_secs: 200 }), 1000);
    clock = anchorClock(clock, status({ position_secs: 0, start_seq: 2 }), 1100);
    expect(clockAt(clock, 1100)).toBe(0);
  });

  it("keeps the running clock when a status reads a little behind it", () => {
    let clock = anchorClock(null, status(), 1000);
    // 200 ms later the clock reads 10.2 s; a report of 10.1 s is its own age, not a step back.
    clock = anchorClock(clock, status({ position_secs: 10.1 }), 1200);
    expect(clockAt(clock, 1200)).toBe(10200);
  });

  it("takes a report that is ahead, or behind by more than the tolerance", () => {
    let clock = anchorClock(null, status(), 1000);
    clock = anchorClock(clock, status({ position_secs: 10.5 }), 1200);
    expect(clockAt(clock, 1200)).toBe(10500);
    const behind = (10500 + 200 - BEHIND_TOLERANCE_MS - 50) / 1000;
    clock = anchorClock(clock, status({ position_secs: behind }), 1400);
    expect(clockAt(clock, 1400)).toBeCloseTo(behind * 1000);
  });

  it("takes a report exactly the tolerance behind, and keeps one a millisecond inside it", () => {
    const start = anchorClock(null, status(), 1000);
    // 200 ms on, the clock reads 10.2 s.
    const atEdge = anchorClock(start, status({ position_secs: (10200 - BEHIND_TOLERANCE_MS) / 1000 }), 1200);
    expect(clockAt(atEdge, 1200)).toBeCloseTo(10200 - BEHIND_TOLERANCE_MS);
    const inside = anchorClock(start, status({ position_secs: (10200 - BEHIND_TOLERANCE_MS + 1) / 1000 }), 1200);
    expect(clockAt(inside, 1200)).toBe(10200);
  });
});
