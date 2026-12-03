// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { playedAgoLine, playsLine } from "./playLines";
import { createT } from "../../../i18n";

const t = createT("en");
const NOW = 1_800_000_000_000;

describe("the listening boxes' play lines", () => {
  it("counts the plays", () => {
    expect(playsLine({ playCount: 23, lastPlayedAt: 0 }, t)).toBe("23 plays");
    expect(playsLine({ playCount: 1, lastPlayedAt: 0 }, t)).toBe("1 play");
  });

  it("says how long ago the last play was", () => {
    expect(playedAgoLine({ playCount: 1, lastPlayedAt: NOW / 1000 - 12 * 60 }, t, NOW)).toBe("12 min ago");
    expect(playedAgoLine({ playCount: 1, lastPlayedAt: NOW / 1000 - 10 }, t, NOW)).toBe(t((d) => d.time.justNow));
  });
});
