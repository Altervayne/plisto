// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { needleEngineFree } from "../linger/silencePolicy";

const idle = { trackId: null, playing: false, stream: false, takeover: false };

describe("needleEngineFree", () => {
  it("is free with nothing playing", () => {
    expect(needleEngineFree(idle)).toBe(true);
    expect(needleEngineFree({ ...idle, trackId: 4 })).toBe(true);
  });

  it("is not free while a track plays, a stream is seated or a takeover holds", () => {
    expect(needleEngineFree({ ...idle, trackId: 4, playing: true })).toBe(false);
    expect(needleEngineFree({ ...idle, stream: true })).toBe(false);
    expect(needleEngineFree({ ...idle, takeover: true })).toBe(false);
  });
});
