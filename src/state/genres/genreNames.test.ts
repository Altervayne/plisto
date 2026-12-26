// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { alikeKey, isJunk } from "./genreNames";

describe("isJunk", () => {
  it.each([
    "80s", "1980s", "2-Step", "8-bit", "2 Tone", "World", "Christmas", "Humour", "Audiobook", "Misc Soundtracks",
  ])("never takes %s for junk", (name) => expect(isJunk(name)).toBe(false));

  it.each([
    "2004", "(17)", "[17]", "192 kbps", "192kbps", "Track 01", "unknown", "Other", "MISC", "genre", "None", "default",
    "Divers", "inconnu", " Sans  Genre ", "N/A", "No genre",
  ])("takes %s for junk", (name) => expect(isJunk(name)).toBe(true));
});

describe("alikeKey", () => {
  it.each([
    ["Hip-Hop", "Hip Hop", "hiphop"],
    ["R&B", "RnB", "R'n'B"],
    ["Drum & Bass", "Drum and Bass", "Drum n Bass"],
    ["Rock & Roll", "Rock 'n' Roll", "Rock et Roll"],
    ["Variété française", "Variete Francaise", "Variétés françaises"],
  ])("reads %s, %s and %s alike", (a, b, c) => {
    expect(alikeKey(b)).toBe(alikeKey(a));
    expect(alikeKey(c)).toBe(alikeKey(a));
  });

  it("keeps the final s of short words, of ss words and of blues", () => {
    expect(alikeKey("Goas")).toBe("goas");
    expect(alikeKey("Brass")).toBe("brass");
    expect(alikeKey("Blues")).toBe("blues");
  });

  it("keeps names in other scripts, marks included", () => {
    expect(alikeKey("\u0420\u0443\u0441\u0441\u043a\u0438\u0439 \u0440\u043e\u043a")).toBe("\u0440\u0443\u0441\u0441\u043a\u0438\u0439\u0440\u043e\u043a");
    expect(alikeKey("\u30b8\u30e3\u30ba")).toBe("\u30b8\u30e3\u30ba");
    expect(alikeKey("\u30ac\u30ac")).not.toBe(alikeKey("\u30ab\u30ab"));
  });

  it("is empty for a name with no letter or digit", () => expect(alikeKey("?!")).toBe(""));
});
