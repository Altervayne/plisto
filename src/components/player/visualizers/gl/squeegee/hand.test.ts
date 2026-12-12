// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { createHand } from "./hand";
import { restSignal } from "../../../../../state/player/visualSignal";

// -- Type Imports --
import type { HandSignal } from "./hand";

const DT = 1 / 60;

// A run of frames with a beat every 0.5 s and the bands moving on their own.
function song(drive: number, bands: (i: number) => [number, number, number]): HandSignal[] {
  return Array.from({ length: 900 }, (_, i) => {
    const [bass, mid, high] = bands(i);
    const beat = drive > 0 && i % 30 === 0 ? 1 : 0;
    return { ...restSignal(), drive, beat, beatWeight: beat * 0.6, highHit: 0, loudness: 0.5, bass, mid, high };
  });
}

function orders(run: HandSignal[]) {
  const hand = createHand();
  return run.flatMap((s, i) => hand.step(s, DT, 0).map((o) => ({ i, ...o })));
}

describe("the Squeegee hand", () => {
  it("under Calm starts the same pulls in the same colours whatever the bands do", () => {
    const flat = orders(song(0, () => [0.3, 0.3, 0.3]));
    const busy = orders(song(0, (i) => [Math.abs(Math.sin(i * 0.31)), Math.abs(Math.sin(i * 0.17 + 1)), Math.abs(Math.sin(i * 0.53 + 2))]));
    expect(flat.length).toBeGreaterThan(5);
    expect(busy).toEqual(flat);
    expect(flat.every((o) => o.kind === "slow")).toBe(true);
    expect(new Set(flat.map((o) => o.lean.toFixed(3))).size).toBeGreaterThan(1);
  });

  it("live, picks the colours from the bands, bass low and highs high", () => {
    const low = orders(song(1, () => [0.9, 0.05, 0.05]));
    const high = orders(song(1, () => [0.05, 0.05, 0.9]));
    expect(low.length).toBe(30);
    expect(low.every((o) => o.kind === "beat" && o.lean < 0.15)).toBe(true);
    expect(high.every((o) => o.lean > 0.85)).toBe(true);
  });

  it("starts one pull a beat and none past three on the canvas", () => {
    const hand = createHand();
    const s = { ...restSignal(), drive: 1, beat: 1, beatWeight: 1, highHit: 1, loudness: 0.5 };
    expect(hand.step(s, DT, 0).map((o) => o.kind)).toEqual(["beat", "scrape"]);
    expect(hand.step(s, DT, 2).map((o) => o.kind)).toEqual(["beat"]);
    expect(hand.step(s, DT, 3)).toEqual([]);
  });

  it("scrapes at most once every 0.3 s", () => {
    const hand = createHand();
    const s = { ...restSignal(), drive: 1, beat: 0, highHit: 1, loudness: 0.5 };
    const scrapes = Array.from({ length: 60 }, () => hand.step(s, DT, 0).length).reduce((a, b) => a + b, 0);
    expect(scrapes).toBe(4);
  });
});
