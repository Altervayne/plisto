// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { en } from "./en";
import { fr } from "./fr";

/** Every leaf string under `node`, keyed by its dotted path. A list (synonyms, month names) is one leaf. */
function leaves(node: unknown, path = ""): Record<string, string> {
  if (typeof node === "string") return { [path]: node };
  if (Array.isArray(node)) return { [path]: node.join(", ") };
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    Object.assign(out, leaves(value, path ? `${path}.${key}` : key));
  }
  return out;
}

const tokens = (text: string): string[] => (text.match(/\{\{?\w+\}?\}/g) ?? []).sort();

/** The year block, plus the dust strings that live beside the Browse and Settings ones. */
const copy = (dict: typeof en) => ({
  year: dict.year,
  dustSince: dict.collection.browseDustSince,
  dust: dict.settings.browseDust,
  dustHelper: dict.settings.browseDustHelper,
  dustPlayed: dict.settings.browseDustPlayed,
  dustLight: dict.settings.browseDustLight,
  dustHeavy: dict.settings.browseDustHeavy,
  dustIndex: dict.settingsIndex.browseDust,
});

describe("year, dust and On this day strings", () => {
  const english = leaves(copy(en));
  const french = leaves(copy(fr));

  it("have the same keys in both languages", () => {
    expect(Object.keys(french).sort()).toEqual(Object.keys(english).sort());
  });

  it("fill the same slots in both languages, leaf by leaf", () => {
    for (const [path, text] of Object.entries(english)) {
      expect(tokens(french[path] ?? ""), path).toEqual(tokens(text));
    }
  });

  it("are written in full, with plain ASCII in English", () => {
    for (const [path, text] of Object.entries(english)) {
      expect(text.length, path).toBeGreaterThan(0);
      expect(/^[\x20-\x7e]*$/.test(text), path).toBe(true);
    }
    for (const [path, text] of Object.entries(french)) {
      expect(text.length, path).toBeGreaterThan(0);
      expect(text, path).not.toContain("TO COMPLETE");
    }
  });
});
