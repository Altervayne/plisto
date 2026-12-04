import { describe, expect, it } from "vitest";
import {
  columns,
  dragMs,
  fitWindow,
  panToKeep,
  rulerTicks,
  tOf,
  xOf,
  zoomFactor,
  zoomWindow,
  type StripWindow,
} from "./stripModel";

const DUR = 200_000;
const win = (startMs: number, lenMs: number): StripWindow => ({ startMs, lenMs });

describe("fitWindow", () => {
  it("centres 6 s on a short line", () => {
    expect(fitWindow({ startMs: 40_000, endMs: 42_000 }, 0, DUR)).toEqual(win(38_000, 6000));
  });
  it("widens to line + 2 s when longer", () => {
    expect(fitWindow({ startMs: 40_000, endMs: 48_000 }, 0, DUR)).toEqual(win(39_000, 10_000));
  });
  it("caps at the zoom ceiling", () => {
    expect(fitWindow({ startMs: 10_000, endMs: 60_000 }, 0, DUR).lenMs).toBe(24_000);
  });
  it("holds at the song start and end", () => {
    expect(fitWindow({ startMs: 500, endMs: 1500 }, 0, DUR).startMs).toBe(0);
    expect(fitWindow({ startMs: 199_000, endMs: 199_900 }, 0, DUR).startMs).toBe(DUR - 6000);
  });
  it("centres an unstamped line on the play head", () => {
    expect(fitWindow(null, 50_000, DUR)).toEqual(win(47_000, 6000));
  });
  it("pins to 0 when the song is shorter than the window", () => {
    expect(fitWindow(null, 2000, 4000).startMs).toBe(0);
  });
});

describe("zoomWindow", () => {
  it("keeps the anchor at the same fraction", () => {
    const next = zoomWindow(win(10_000, 8000), 0.5, 12_000, DUR);
    expect(next.lenMs).toBe(4000);
    expect((12_000 - next.startMs) / next.lenMs).toBeCloseTo(0.25);
  });
  it("clamps to 1.5 s and 24 s", () => {
    expect(zoomWindow(win(0, 2000), 0.1, 1000, DUR).lenMs).toBe(1500);
    expect(zoomWindow(win(0, 20_000), 5, 1000, DUR).lenMs).toBe(24_000);
  });
  it("stays inside the song at both ends", () => {
    expect(zoomWindow(win(0, 6000), 1.3, 0, DUR).startMs).toBe(0);
    const end = zoomWindow(win(DUR - 6000, 6000), 1.3, DUR, DUR);
    expect(end.startMs + end.lenMs).toBeLessThanOrEqual(DUR);
  });
  it("zoomFactor steps in below 1 and out above 1", () => {
    expect(zoomFactor(1)).toBeLessThan(1);
    expect(zoomFactor(-1)).toBeGreaterThan(1);
    expect(zoomFactor(1) * zoomFactor(-1)).toBeCloseTo(1);
  });
});

describe("xOf and tOf", () => {
  const w = win(10_000, 6000);
  it("map the window edges to 0 and the width", () => {
    expect(xOf(10_000, w, 600)).toBe(0);
    expect(xOf(16_000, w, 600)).toBe(600);
  });
  it("round trip", () => {
    expect(tOf(xOf(12_345, w, 731), w, 731)).toBeCloseTo(12_345);
  });
  it("tolerate a zero-width strip", () => {
    expect(xOf(12_000, w, 0)).toBe(0);
    expect(tOf(50, w, 0)).toBe(10_000);
  });
});

describe("rulerTicks", () => {
  it("uses quarter-second ticks under 3 s, labelled every half", () => {
    const t = rulerTicks(win(1000, 3000));
    expect(t[0]).toEqual({ ms: 1000, major: true, label: "0:01" });
    expect(t[1]).toEqual({ ms: 1250, major: false, label: null });
    expect(t[2]).toEqual({ ms: 1500, major: true, label: "0:01.5" });
    expect(t).toHaveLength(13);
  });
  it("steps 0.5 / 1 / 2 s with labels every 1 / 2 / 4 s", () => {
    expect(rulerTicks(win(0, 6000))[1]).toEqual({ ms: 500, major: false, label: null });
    expect(rulerTicks(win(0, 6000))[2].label).toBe("0:01");
    expect(rulerTicks(win(0, 12_000))[1]).toEqual({ ms: 1000, major: false, label: null });
    expect(rulerTicks(win(0, 12_000))[2].label).toBe("0:02");
    expect(rulerTicks(win(0, 24_000))[1]).toEqual({ ms: 2000, major: false, label: null });
    expect(rulerTicks(win(0, 24_000))[2].label).toBe("0:04");
  });
  it("starts at the first tick inside the window", () => {
    expect(rulerTicks(win(1100, 6000))[0].ms).toBe(1500);
  });
  it("formats minutes", () => {
    expect(rulerTicks(win(61_000, 6000))[0].label).toBe("1:01");
  });
});

describe("panToKeep", () => {
  const w = win(10_000, 6000);
  it("leaves the window alone inside the edge band", () => {
    expect(panToKeep(w, 300, 600, DUR)).toBe(w);
  });
  it("pans right by the overshoot", () => {
    expect(panToKeep(w, 600, 600, DUR)).toEqual(win(10_200, 6000));
  });
  it("pans left by the overshoot", () => {
    expect(panToKeep(w, 0, 600, DUR)).toEqual(win(9800, 6000));
  });
  it("clamps at the song start and end", () => {
    expect(panToKeep(win(0, 6000), 0, 600, DUR).startMs).toBe(0);
    expect(panToKeep(win(DUR - 6000, 6000), 600, 600, DUR).startMs).toBe(DUR - 6000);
  });
  it("never pans a zero-width strip", () => {
    expect(panToKeep(w, 0, 0, DUR)).toBe(w);
  });
});

describe("dragMs", () => {
  const w = win(0, 6000);
  it("converts pixels to ms", () => {
    expect(dragMs(1000, 10, w, 600, false)).toBeCloseTo(1100);
  });
  it("moves a fifth as far with Shift", () => {
    expect(dragMs(1000, 10, w, 600, true)).toBeCloseTo(1020);
  });
  it("tolerates a zero-width strip", () => {
    expect(dragMs(1000, 10, w, 0, false)).toBe(1000);
  });
});

describe("columns", () => {
  const peaks = { min: [-127, -10, -20, -127], max: [127, 10, 20, 127], durationMs: 4000 };
  it("takes one bucket per column when they line up", () => {
    const c = columns(peaks, win(0, 4000), 4);
    expect(Array.from(c.max)).toEqual([1, 10 / 127, 20 / 127, 1].map(Math.fround));
    expect(c.min[0]).toBe(-1);
  });
  it("merges buckets into the extremes of a wide column", () => {
    const c = columns(peaks, win(0, 4000), 2);
    expect(c.max[0]).toBe(1);
    expect(c.min[1]).toBe(-1);
  });
  it("reads the bucket under a narrow column", () => {
    const c = columns(peaks, win(1000, 1000), 8);
    expect(c.max[0]).toBeCloseTo(10 / 127);
  });
  it("is silent outside the song", () => {
    const c = columns(peaks, win(3000, 4000), 4);
    expect(c.max[0]).toBe(1);
    expect(Array.from(c.max.slice(1))).toEqual([0, 0, 0]);
    expect(Array.from(columns(peaks, win(-2000, 2000), 2).max)).toEqual([0, 0]);
  });
  it("handles zero columns and empty peaks", () => {
    expect(columns(peaks, win(0, 4000), 0).min).toHaveLength(0);
    expect(columns({ min: [], max: [], durationMs: 4000 }, win(0, 4000), 3).max).toEqual(new Float32Array(3));
  });
});
