import { describe, expect, it } from "vitest";
import { decideStart } from "./decideStart";
import type { LiveSnippet } from "./decideStart";

const snip: LiveSnippet = { albumId: 1, trackId: 30, startSecs: 70, startedAt: 10_000, lengthSecs: 13, fadingOut: false };
const order = [10, 20, 30, 40];

describe("decideStart", () => {
  it("continues the audible snippet's track at the heard position", () => {
    expect(decideStart({ albumId: 1, snippet: snip, order, now: 14_500 })).toEqual({
      kind: "continue",
      index: 2,
      secs: 74.5,
    });
  });

  it("starts from track 1 once the snippet ended or is fading out", () => {
    expect(decideStart({ albumId: 1, snippet: snip, order, now: 23_000 })).toEqual({ kind: "first" });
    expect(decideStart({ albumId: 1, snippet: { ...snip, fadingOut: true }, order, now: 14_000 })).toEqual({ kind: "first" });
  });

  it("starts from track 1 with no snippet, another album's or a track outside the order", () => {
    expect(decideStart({ albumId: 1, snippet: null, order, now: 14_000 })).toEqual({ kind: "first" });
    expect(decideStart({ albumId: 2, snippet: snip, order, now: 14_000 })).toEqual({ kind: "first" });
    expect(decideStart({ albumId: 1, snippet: snip, order: [1, 2], now: 14_000 })).toEqual({ kind: "first" });
  });

  it("waits while the album's tracks have not loaded", () => {
    expect(decideStart({ albumId: 1, snippet: snip, order: null, now: 14_000 })).toEqual({ kind: "wait" });
    expect(decideStart({ albumId: 1, snippet: null, order: null, now: 14_000 })).toEqual({ kind: "wait" });
  });
});
