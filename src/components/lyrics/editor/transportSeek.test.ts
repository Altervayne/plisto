// -- Test Imports --
import { describe, expect, it, vi } from "vitest";

// -- Unit Imports --
import { headFrom, onStart, onStatus, startOf } from "./previewHead";
import { seekTransport } from "./transportSeek";

const FILE_MS = 185_000;

const status = (playing: boolean, positionSecs: number, trackId: number | null = null) => ({
  playing,
  track_id: trackId,
  position_secs: positionSecs,
  start_seq: 0,
  seek_seq: 0,
  snippet: false,
  wind_down: null,
});

// A preview playing from 40 s at t=0.
const previewing = () => onStatus(onStart(headFrom(status(false, 0), 0)), status(true, 40), 0, FILE_MS);

const effects = () => {
  const calls: string[] = [];
  return {
    calls,
    seek: vi.fn((secs: number) => calls.push(`seek ${secs}`)),
    take: vi.fn(() => calls.push("take")),
    preview: vi.fn((from: number, to: number) => calls.push(`preview ${from}-${to}`)),
  };
};

describe("a seek on the editor's transport", () => {
  it("seeks the main player and leaves the preview head alone", () => {
    const fx = effects();
    const head = headFrom(status(true, 12, 7), 0);
    const next = seekTransport({ source: "main", sounding: true, head, fileMs: FILE_MS }, 90_000, fx);
    expect(fx.calls).toEqual(["seek 90"]);
    expect(next).toBe(head);
  });

  it("restarts a sounding preview from the seek point, the hold taken once before the preview", () => {
    const fx = effects();
    const next = seekTransport({ source: "preview", sounding: true, head: previewing(), fileMs: FILE_MS }, 100_000, fx);
    expect(fx.calls).toEqual(["take", `preview 100-${FILE_MS / 1000}`]);
    expect(next.headMs).toBe(100_000);
    expect(next.pinned).toBe(false);
  });

  it("only moves a stopped preview's head, and the next play starts there", () => {
    const fx = effects();
    const head = onStatus(previewing(), status(false, 0), 5_000, FILE_MS);
    const next = seekTransport({ source: "preview", sounding: false, head, fileMs: FILE_MS }, 120_000, fx);
    expect(fx.calls).toEqual([]);
    expect(next.headMs).toBe(120_000);
    expect(startOf(next, FILE_MS)).toBe(120_000);
  });

  it("keeps a stopped seek against a late status of the preview that ended", () => {
    const fx = effects();
    const next = seekTransport({ source: "preview", sounding: false, head: previewing(), fileMs: FILE_MS }, 10_000, fx);
    expect(onStatus(next, status(false, 0), 4_000, FILE_MS).headMs).toBe(10_000);
  });

  it("holds the seek inside the file", () => {
    const fx = effects();
    const head = headFrom(status(false, 0), 0);
    expect(seekTransport({ source: "preview", sounding: false, head, fileMs: FILE_MS }, 999_000, fx).headMs).toBe(FILE_MS);
    expect(seekTransport({ source: "preview", sounding: false, head, fileMs: FILE_MS }, -5_000, fx).headMs).toBe(0);
  });
});
