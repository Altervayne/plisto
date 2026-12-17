// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { trimFailureWords } from "./trimFailureText";

// -- i18n Imports --
import { createT } from "../i18n";

describe("trimFailureWords", () => {
  it("words a verifier refusal and an unparsable layout, in both languages", () => {
    for (const locale of ["en", "fr"] as const) {
      const t = createT(locale);
      for (const kind of ["refused", "layout"] as const) {
        const words = trimFailureWords(t, { kind, code: null }, "D:\\a.wav", "1 MB");
        expect(words.title).toBeTruthy();
        expect(words.text).toBeTruthy();
      }
    }
  });
});
