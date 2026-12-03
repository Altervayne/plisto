// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { buildDeck, pickSpin } from "./spinPick";
import { REACH } from "./spinMotion";

const item = (key: string, ...trackIds: number[]) => ({ key, trackIds });

/** A seeded random source, so every run draws the same sequence. */
function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

describe("pickSpin", () => {
  const pool = [item("a1", 1, 2), item("a2", 3), item("s3", 4), item("p4", 5, 6)];

  it("never lands on the current pick", () => {
    const random = seeded(7);
    for (let n = 0; n < 200; n += 1) expect(pickSpin(pool, new Set(), "a2", random)?.key).not.toBe("a2");
  });

  it("prefers what holds none of the recent plays", () => {
    const random = seeded(11);
    const recent = new Set([1, 3, 5]);
    for (let n = 0; n < 100; n += 1) expect(pickSpin(pool, recent, null, random)?.key).toBe("s3");
  });

  it("falls back to recently played ones when nothing else is left", () => {
    const recent = new Set([1, 2, 3, 4, 5, 6]);
    expect(pickSpin(pool, recent, "a1", () => 0)?.key).toBe("a2");
    expect(pickSpin(pool, recent, "a1", () => 0.999)?.key).toBe("p4");
  });

  it("returns the current pick only when it is the sole candidate, and null for an empty pool", () => {
    expect(pickSpin([item("a1")], new Set(), "a1", Math.random)?.key).toBe("a1");
    expect(pickSpin([], new Set(), null, Math.random)).toBeNull();
  });
});

describe("buildDeck", () => {
  const pool = [item("a1"), item("a2"), item("a3"), item("a4"), item("a5")];

  it("holds the pick at the target, with reach on both sides", () => {
    const pick = pool[2];
    const deck = buildDeck(pool, pick, 24, seeded(3));
    expect(deck).toHaveLength(24 + 2 * REACH + 1);
    expect(deck[REACH + 24]).toBe(pick);
  });

  it("opens with the window on screen, so a spin starts from what shows", () => {
    const lead = [pool[0], pool[1], null, pool[3], pool[4], pool[0], pool[1], pool[2], pool[3]];
    const deck = buildDeck(pool, pool[4], 24, seeded(5), lead);
    expect(deck.slice(0, lead.length)).toEqual(lead);
  });

  it("never shows one item twice in a row once the pool has two", () => {
    const deck = buildDeck(pool.slice(0, 2), pool[0], 24, seeded(9));
    for (let i = 1; i < deck.length; i += 1) {
      if (i === REACH + 24 || i - 1 === REACH + 24) continue;
      expect(deck[i]?.key).not.toBe(deck[i - 1]?.key);
    }
  });

  it("leaves every other slot empty when no kind takes part", () => {
    const pick = item("a9");
    const deck = buildDeck([], pick, 0, seeded(1));
    expect(deck).toHaveLength(2 * REACH + 1);
    expect(deck.filter((slot) => slot != null)).toEqual([pick]);
    expect(deck[REACH]).toBe(pick);
  });
});
