import { describe, expect, it } from "vitest";
import {
  ARM_SHOW,
  GROOVES,
  PULL_REST,
  armOpacity,
  armRadius,
  needleAt,
  needleSpan,
  needleTrack,
  onGrooves,
  pullAt,
  radiusAt,
  rimHintOn,
  secsAt,
  settlePull,
} from "./needleMath";
import type { NeedleTrack } from "./needleMath";

const track = (id: number, extra: Partial<NeedleTrack> = {}): NeedleTrack => ({
  track_id: id,
  source_path: `/m/${id}.flac`,
  duration_secs: 200,
  missing_at: null,
  ...extra,
});

describe("the pull", () => {
  it("follows the pointer from where the record was taken, clamped to the slide and full out", () => {
    expect(pullAt(0, 50, 100)).toBe(0.5);
    expect(pullAt(1, -30, 100)).toBeCloseTo(0.7);
    expect(pullAt(0, -40, 100)).toBe(0);
    expect(pullAt(0.5, 400, 100)).toBe(1);
    expect(pullAt(0.3, 10, 0)).toBe(0.3);
  });

  it("rests fully out at the threshold and slides back before it", () => {
    expect(settlePull(PULL_REST)).toBe(1);
    expect(settlePull(0.95)).toBe(1);
    expect(settlePull(0.79)).toBe(0);
    expect(settlePull(0.2)).toBe(0);
  });

  it("shows the arm only over the last stretch of the pull", () => {
    expect(armOpacity(0)).toBe(0);
    expect(armOpacity(ARM_SHOW)).toBe(0);
    expect(armOpacity(0.8)).toBeCloseTo(0.5);
    expect(armOpacity(1)).toBe(1);
  });

  it("lights the rim only while the record moves between the slide and the rest", () => {
    expect(rimHintOn(0)).toBe(false);
    expect(rimHintOn(0.5)).toBe(true);
    expect(rimHintOn(0.95)).toBe(false);
  });
});

describe("the arm", () => {
  it("puts the needle tip at the radius asked for", () => {
    for (const r of [GROOVES.inner, 0.3, GROOVES.outer, GROOVES.rest]) {
      const tip = needleAt(r);
      expect(Math.hypot(tip.x, tip.y)).toBeCloseTo(r, 6);
    }
  });

  it("stays between the label and its rest, and plays only on the grooves", () => {
    expect(armRadius(0)).toBe(GROOVES.inner);
    expect(armRadius(2)).toBe(GROOVES.rest);
    expect(onGrooves(0.3)).toBe(true);
    expect(onGrooves(GROOVES.rest)).toBe(false);
  });
});

describe("radius and time", () => {
  it("reads the outermost groove as 0:00 and the innermost as the track's end", () => {
    expect(secsAt(GROOVES.outer, 200)).toBe(0);
    expect(secsAt(GROOVES.inner, 200)).toBe(200);
    expect(secsAt((GROOVES.outer + GROOVES.inner) / 2, 200)).toBeCloseTo(100);
  });

  it("round-trips a time through its radius", () => {
    for (const s of [0, 37, 130, 199])
      expect(secsAt(radiusAt(s, 200), 200)).toBeCloseTo(s, 6);
  });

  it("reads an unknown length as 0:00", () => {
    expect(secsAt(0.3, null)).toBe(0);
    expect(radiusAt(10, null)).toBe(GROOVES.outer);
  });
});

describe("needleTrack", () => {
  it("plays the snippet's track, else the album's first playable track", () => {
    const tracks = [track(1), track(2), track(3)];
    expect(needleTrack(tracks, 2)?.track_id).toBe(2);
    expect(needleTrack(tracks, null)?.track_id).toBe(1);
    expect(needleTrack(tracks, 9)?.track_id).toBe(1);
  });

  it("skips a missing track and has nothing when none can play", () => {
    const tracks = [
      track(1, { missing_at: 5 }),
      track(2),
      track(3, { source_path: "" }),
    ];
    expect(needleTrack(tracks, 1)?.track_id).toBe(2);
    expect(needleTrack([track(1, { missing_at: 5 })], null)).toBeNull();
  });
});

describe("needleSpan", () => {
  it("is today's snippet length from the drop, never past the end", () => {
    expect(needleSpan(100, 200, () => 0)).toEqual({
      startSecs: 100,
      lengthSecs: 12,
    });
    expect(needleSpan(195, 200, () => 0).lengthSecs).toBe(5);
  });

  it("keeps a second of sound for a drop at the very end", () => {
    expect(needleSpan(200, 200, () => 0)).toEqual({
      startSecs: 199,
      lengthSecs: 1,
    });
  });
});
