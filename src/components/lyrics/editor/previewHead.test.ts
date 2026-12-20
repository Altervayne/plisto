// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { headFrom, onMove, onStart, onStatus, onStop, startOf } from "./previewHead";

const FILE_MS = 185_000;

// An engine status: a preview is the engine playing with no track.
const status = (playing: boolean, positionSecs: number, trackId: number | null = null) => ({
  playing,
  track_id: trackId,
  position_secs: positionSecs,
  start_seq: 0,
  seek_seq: 0,
  snippet: false,
  wind_down: null,
});

// A preview of track A playing from 40 s at t=0.
const sounding = () => onStatus(onStart(headFrom(status(false, 0), 0)), status(true, 40), 0, FILE_MS);

describe("the preview play head", () => {
  it("stays where a preview ended on its own", () => {
    const ended = onStatus(sounding(), status(false, 0), 5_000, FILE_MS);
    expect(ended.headMs).toBe(45_000);
  });

  it("stays where Stop left it, whatever the late status of the ended preview reads", () => {
    const stopped = onStop(sounding(), 3_000, FILE_MS);
    expect(stopped.headMs).toBe(43_000);
    expect(onStatus(stopped, status(false, 0), 3_400, FILE_MS).headMs).toBe(43_000);
  });

  it("starts another track at 0, even when the last track's preview ends after the change", () => {
    const changed = onMove(sounding(), 0);
    const late = onStatus(changed, status(false, 0), 6_000, FILE_MS);
    expect(late.headMs).toBe(0);
    expect(startOf(late, FILE_MS)).toBe(0);
  });

  it("holds the head at the file's end, and the next play starts from the top", () => {
    const nearEnd = onStatus(onStart(headFrom(status(false, 0), 0)), status(true, 184), 0, FILE_MS);
    const ended = onStatus(nearEnd, status(false, 0), 2_000, FILE_MS);
    expect(ended.headMs).toBe(FILE_MS);
    expect(startOf(ended, FILE_MS)).toBe(0);
  });

  it("starts a stopped head again from where it stands", () => {
    expect(startOf(onMove(sounding(), 70_000), FILE_MS)).toBe(70_000);
  });
});
