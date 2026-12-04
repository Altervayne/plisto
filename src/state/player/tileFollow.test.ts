// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { FOLLOW_CAP_MS, FOLLOW_MIN_MS, createTileFollow } from "./tileFollow";

const TILE: [number, number, number, number] = [48, 45, 96, 96];

describe("createTileFollow", () => {
  it("is closed until started", () => {
    expect(createTileFollow().due(0)).toBe(false);
  });

  it("closes once the tile holds still past the minimum length", () => {
    const follow = createTileFollow();
    follow.start(0);
    follow.settle(FOLLOW_MIN_MS, [0, 0, 100, 100], false);
    follow.settle(FOLLOW_MIN_MS + 16, TILE, false);
    follow.settle(FOLLOW_MIN_MS + 32, TILE, false);
    expect(follow.due(FOLLOW_MIN_MS + 40)).toBe(true);
    follow.settle(FOLLOW_MIN_MS + 48, TILE, false);
    expect(follow.due(FOLLOW_MIN_MS + 56)).toBe(false);
  });

  it("stays open through the minimum length for a move that starts late", () => {
    const follow = createTileFollow();
    follow.start(0);
    for (let t = 16; t < FOLLOW_MIN_MS; t += 16) follow.settle(t, TILE, false);
    expect(follow.due(FOLLOW_MIN_MS - 1)).toBe(true);
  });

  it("keeps following a still rect while the tile is animating", () => {
    const follow = createTileFollow();
    follow.start(0);
    for (let t = FOLLOW_MIN_MS; t < FOLLOW_MIN_MS + 200; t += 16) follow.settle(t, TILE, true);
    expect(follow.due(FOLLOW_MIN_MS + 200)).toBe(true);
  });

  it("closes at the cap when the tile never settles", () => {
    const follow = createTileFollow();
    follow.start(0);
    for (let i = 0; i < 10; i++) follow.settle(i * 16, [i, 0, 96, 96], false);
    expect(follow.due(FOLLOW_CAP_MS - 1)).toBe(true);
    expect(follow.due(FOLLOW_CAP_MS)).toBe(false);
  });

  it("restarts the hold and the minimum on a new start", () => {
    const follow = createTileFollow();
    follow.start(0);
    follow.settle(FOLLOW_MIN_MS, TILE, false);
    follow.settle(FOLLOW_MIN_MS + 16, TILE, false);
    const again = FOLLOW_MIN_MS + 20;
    follow.start(again);
    follow.settle(again + 16, TILE, false);
    follow.settle(again + 32, TILE, false);
    follow.settle(again + 48, TILE, false);
    expect(follow.due(again + 50)).toBe(true);
  });

  it("treats a tile that stays absent as still", () => {
    const follow = createTileFollow();
    follow.start(0);
    for (let t = FOLLOW_MIN_MS; t <= FOLLOW_MIN_MS + 32; t += 16) follow.settle(t, null, false);
    expect(follow.due(FOLLOW_MIN_MS + 40)).toBe(false);
  });
});
