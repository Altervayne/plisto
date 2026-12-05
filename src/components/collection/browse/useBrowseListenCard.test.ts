import { describe, expect, it } from "vitest";
import { cardShows, playerBusy } from "./useBrowseListenCard";

describe("cardShows", () => {
  it("shows once preferences loaded, unanswered, snippet off, Player free", () => {
    expect(cardShows(true, false, false, true, false)).toBe(true);
  });

  it("waits for preferences to load", () => {
    expect(cardShows(false, false, false, true, false)).toBe(false);
  });

  it("never returns after an answer", () => {
    expect(cardShows(true, true, false, true, false)).toBe(false);
  });

  it("never shows to a user who already turned the snippet on", () => {
    expect(cardShows(true, false, true, true, false)).toBe(false);
  });

  it("stays away with the Player off", () => {
    expect(cardShows(true, false, false, false, false)).toBe(false);
  });

  it("is held back while the Player is busy and appears once it is empty", () => {
    expect(cardShows(true, false, false, true, true)).toBe(false);
    expect(cardShows(true, false, false, true, false)).toBe(true);
  });
});

describe("playerBusy", () => {
  const free = { trackId: null, queueLen: 0, stream: false, holding: false };

  it("is free with nothing loaded and no hold", () => {
    expect(playerBusy(free)).toBe(false);
  });

  it("is busy with a track, a queue, a stream or a hold", () => {
    expect(playerBusy({ ...free, trackId: 3 })).toBe(true);
    expect(playerBusy({ ...free, queueLen: 2 })).toBe(true);
    expect(playerBusy({ ...free, stream: true })).toBe(true);
    expect(playerBusy({ ...free, holding: true })).toBe(true);
  });
});
