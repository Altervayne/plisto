import { describe, expect, it } from "vitest";
import { BREATH_MS, SONG_EDGE_MS, arms, letsGo, loopSpan, loopStep } from "./loopModel";

describe("loopSpan", () => {
  it("starts at the lead-in and wraps after the breath", () => {
    expect(loopSpan(43_000, 47_000, 1000, 200_000)).toEqual({ fromMs: 42_000, endMs: 47_000, wrapMs: 47_300 });
  });

  it("holds the lead-in at the song start", () => {
    expect(loopSpan(500, 2000, 2000, 200_000)?.fromMs).toBe(0);
  });

  it("wraps before the song end when the breath would run past it", () => {
    expect(loopSpan(190_000, 199_900, 0, 200_000)?.wrapMs).toBe(200_000 - SONG_EDGE_MS);
  });

  it("is null for a line at or past the song end", () => {
    expect(loopSpan(199_990, 200_000, 0, 200_000)).toBeNull();
    expect(loopSpan(200_000, 200_000, 1000, 200_000)).toBeNull();
    expect(loopSpan(250_000, 252_000, 1000, 200_000)).toBeNull();
  });

  it("is null when the lead-in leaves too little before the turn", () => {
    expect(loopSpan(199_400, 199_450, 0, 200_000)).toBeNull();
    expect(loopSpan(199_400, 199_450, 1000, 200_000)?.fromMs).toBe(198_400);
  });

  it("keeps every turn after its start", () => {
    for (const start of [0, 199_000, 199_300, 199_480, 199_499, 199_500, 199_985, 200_000, 300_000]) {
      for (const lead of [0, 1000, 2000]) {
        const span = loopSpan(start, start + 10, lead, 200_000);
        if (span) expect(Math.min(span.endMs, span.wrapMs)).toBeGreaterThan(span.fromMs);
      }
    }
  });

  it("keeps the breath when the song length is unknown", () => {
    expect(loopSpan(1000, 2000, 0, 0)?.wrapMs).toBe(2000 + BREATH_MS);
  });

  it("is null without a start or an end", () => {
    expect(loopSpan(null, 2000, 1000, 10_000)).toBeNull();
    expect(loopSpan(1000, null, 1000, 10_000)).toBeNull();
  });
});

describe("loopStep", () => {
  const span = { fromMs: 42_000, endMs: 47_000, wrapMs: 47_300 };

  it("plays through the line and the breath, then wraps", () => {
    expect(loopStep(46_999, span, true, true)).toBe("play");
    expect(loopStep(47_200, span, true, true)).toBe("play");
    expect(loopStep(47_300, span, true, true)).toBe("wrap");
  });

  it("halts at the end with the loop off", () => {
    expect(loopStep(47_000, span, false, true)).toBe("halt");
  });

  it("never turns while unarmed", () => {
    expect(loopStep(48_000, span, true, false)).toBe("play");
  });

  it("follows an end moved between frames", () => {
    const longer = { ...span, endMs: 47_400, wrapMs: 47_700 };
    expect(loopStep(47_500, span, true, true)).toBe("wrap");
    expect(loopStep(47_500, longer, true, true)).toBe("play");
  });
});

describe("arms", () => {
  const span = { fromMs: 42_000, endMs: 47_000, wrapMs: 47_300 };

  it("arms before the turn and not on a stale clock past it", () => {
    expect(arms(42_000, span, true)).toBe(true);
    expect(arms(47_250, span, true)).toBe(false);
    expect(arms(47_400, span, true)).toBe(false);
  });

  it("arms at the start of a span shorter than the margin", () => {
    const tiny = { fromMs: 1000, endMs: 1010, wrapMs: 1310 };
    expect(arms(1000, tiny, false)).toBe(true);
  });
});

describe("letsGo", () => {
  it("lets go once audio heard after the start falls silent", () => {
    expect(letsGo(false, true, 100)).toBe(true);
    expect(letsGo(true, true, 100)).toBe(false);
  });

  it("waits out the grace before a start that never sounded", () => {
    expect(letsGo(false, false, 1000)).toBe(false);
    expect(letsGo(false, false, 2000)).toBe(true);
  });
});
