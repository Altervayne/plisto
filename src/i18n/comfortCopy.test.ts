// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { comfortEn } from "./comfortEn";
import { comfortFr } from "./comfortFr";
import { en } from "./en";
import { fr } from "./fr";

// The source is read directly, as in styles/tokens.test.ts, so the ASCII rule is checked on the file itself.
const fsModule = "node:fs";
const { readFileSync } = (await import(/* @vite-ignore */ fsModule)) as {
  readFileSync: (url: URL, enc: string) => string;
};

/** Every leaf string under `node`, keyed by its dotted path. A one/other pair is one leaf per form. */
function leaves(node: unknown, path = ""): Record<string, string> {
  if (typeof node === "string") return { [path]: node };
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    Object.assign(out, leaves(value, path ? `${path}.${key}` : key));
  }
  return out;
}

const tokens = (text: string): string[] => (text.match(/\{\{?\w+\}?\}/g) ?? []).sort();

describe("comfort feature strings", () => {
  const english = leaves(comfortEn);
  const french = leaves(comfortFr);

  it("are wired into both dictionaries", () => {
    expect(en.comfort).toBe(comfortEn);
    expect(fr.comfort).toBe(comfortFr);
  });

  it("have the same keys in both languages", () => {
    expect(Object.keys(french).sort()).toEqual(Object.keys(english).sort());
  });

  it("fill the same slots in both languages, leaf by leaf", () => {
    for (const [path, text] of Object.entries(english)) {
      expect(tokens(french[path] ?? ""), path).toEqual(tokens(text));
    }
  });

  it("have no empty strings", () => {
    for (const [path, text] of [...Object.entries(english), ...Object.entries(french)]) {
      expect(text.trim().length, path).toBeGreaterThan(0);
    }
  });

  it("keep both source files ASCII-only", () => {
    for (const name of ["comfortEn.ts", "comfortFr.ts"]) {
      const source = readFileSync(new URL(`./${name}`, import.meta.url), "utf8");
      expect([...source].every((char) => char.charCodeAt(0) < 128), name).toBe(true);
    }
  });
});
