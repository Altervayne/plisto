// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { genresEn } from "./genresEn";
import { genresFr } from "./genresFr";
import { en } from "./en";
import { fr } from "./fr";

/** Every leaf string under `node`, keyed by its dotted path. A one/other pair is one leaf per form. */
function leaves(node: object, path = ""): Record<string, string> {
  return Object.assign(
    {},
    ...Object.entries(node).map(([key, value]) =>
      typeof value === "string" ? { [path + key]: value } : leaves(value as object, `${path + key}.`),
    ),
  ) as Record<string, string>;
}

const tokens = (text: string): string[] => (text.match(/\{\{?\w+\}?\}/g) ?? []).sort();

describe("genres page strings", () => {
  const english = leaves(genresEn);
  const french = leaves(genresFr);

  it("are wired into both dictionaries", () => {
    expect(en.genres).toBe(genresEn);
    expect(fr.genres).toBe(genresFr);
  });

  it("have the same keys and slots in both languages, none empty", () => {
    expect(Object.keys(french).sort()).toEqual(Object.keys(english).sort());
    for (const [path, text] of Object.entries(english)) {
      expect(tokens(french[path]), path).toEqual(tokens(text));
      expect(text.trim() && french[path].trim(), path).not.toBe("");
    }
  });
});
