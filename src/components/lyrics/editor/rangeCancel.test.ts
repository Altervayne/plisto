import { describe, expect, it } from "vitest";
import { rangeCancels } from "./rangeCancel";

const req = { token: 3, startSeq: 10, seekSeq: 4, trackId: 7, ownSeeks: 0 };
const now = { latest: 3, startSeq: 10, seekSeq: 4, trackId: 7, dropped: false };

describe("rangeCancels", () => {
  it("takes back a main-player play whose own seek was already acknowledged", () => {
    const main = { ...req, ownSeeks: 1 };
    expect(rangeCancels(main, 3, now)).toBe(true);
    expect(rangeCancels(main, 3, { ...now, seekSeq: 5 })).toBe(true);
  });

  it("leaves a main-player track alone once a seek beyond its own or a new start arrived", () => {
    const main = { ...req, ownSeeks: 1 };
    expect(rangeCancels(main, 3, { ...now, seekSeq: 6 })).toBe(false);
    expect(rangeCancels(main, 3, { ...now, seekSeq: 5, startSeq: 11 })).toBe(false);
    expect(rangeCancels(main, 3, { ...now, seekSeq: 5, trackId: 8 })).toBe(false);
  });

  it("cancels a start the engine has not reported", () => {
    expect(rangeCancels(req, 3, now)).toBe(true);
  });

  it("leaves a newer request from the editor alone", () => {
    expect(rangeCancels(req, 3, { ...now, latest: 4 })).toBe(false);
    expect(rangeCancels(req, 2, now)).toBe(false);
    expect(rangeCancels(null, 3, now)).toBe(false);
  });

  it("never touches music the user started meanwhile", () => {
    expect(rangeCancels(req, 3, { ...now, startSeq: 11 })).toBe(false);
    expect(rangeCancels(req, 3, { ...now, seekSeq: 5 })).toBe(false);
    expect(rangeCancels(req, 3, { ...now, trackId: 8 })).toBe(false);
  });

  it("never cancels once the user's playback dropped the hold", () => {
    expect(rangeCancels(req, 3, { ...now, dropped: true })).toBe(false);
  });
});
