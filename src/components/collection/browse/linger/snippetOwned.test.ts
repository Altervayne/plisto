import { describe, expect, it } from "vitest";
import { snippetOwned } from "./snippetOwned";

const req = { token: 5, startSeq: 12 };
const now = { latest: 5, startSeq: 12, trackId: null, playing: true, stream: false };

describe("snippetOwned", () => {
  it("owns the engine while nothing else started", () => {
    expect(snippetOwned(req, 5, now)).toBe(true);
  });

  it("owns it beside a paused track", () => {
    expect(snippetOwned(req, 5, { ...now, trackId: 9, playing: false })).toBe(true);
  });

  it("is dead after a foreign start or a track playing", () => {
    expect(snippetOwned(req, 5, { ...now, startSeq: 13 })).toBe(false);
    expect(snippetOwned(req, 5, { ...now, trackId: 9 })).toBe(false);
  });

  it("is dead once a stream is seated or connecting", () => {
    expect(snippetOwned(req, 5, { ...now, stream: true })).toBe(false);
  });

  it("is dead once a newer request of ours exists, or for another token", () => {
    expect(snippetOwned(req, 5, { ...now, latest: 6 })).toBe(false);
    expect(snippetOwned(req, 4, now)).toBe(false);
    expect(snippetOwned(null, 5, now)).toBe(false);
  });
});
