// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { discardTitle, sourceName, switchPrompt } from "./switchCopy";

// -- i18n Imports --
import { createT } from "../../i18n";

// -- Type Imports --
import type { Locale } from "../../i18n/types";
import type { EditorEdit } from "./editorGuard";
import type { SwitchTarget } from "./switchCopy";

const LOCALES: Locale[] = ["en", "fr"];

const EDITS: EditorEdit[] = [
  { kind: "cuts", handCuts: 1 },
  { kind: "cuts", handCuts: 2 },
  { kind: "cuts", handCuts: 0 },
  { kind: "trim", barsMoved: true },
  { kind: "trim", barsMoved: false },
];

const OTHER: SwitchTarget = { kind: "other", name: "Night Ferry (full mix)" };
const t = createT("en");

describe("switch copy", () => {
  it("fills every edit and consequence in both locales", () => {
    for (const locale of LOCALES) {
      const tl = createT(locale);
      for (const edit of EDITS) {
        const verb = edit.kind === "cuts" ? "trim" : "split";
        for (const target of [OTHER, { kind: "sameFile", verb } as const]) {
          const line = switchPrompt(tl, edit, "Paper Lanterns", target);
          expect(line).toContain("Paper Lanterns");
          expect(line).not.toMatch(/[{}]|TO COMPLETE/);
        }
        expect(discardTitle(tl, edit)).not.toMatch(/TO COMPLETE/);
      }
    }
  });

  it("reads the hand cuts with their count and number", () => {
    expect(switchPrompt(t, { kind: "cuts", handCuts: 2 }, "Live at the Greenhouse", OTHER)).toBe(
      "You placed 2 cuts by hand in Live at the Greenhouse. Opening Night Ferry (full mix) drops them. " +
        "The file itself is not changed.",
    );
    expect(switchPrompt(t, { kind: "cuts", handCuts: 1 }, "Set", OTHER)).toBe(
      "You placed 1 cut by hand in Set. Opening Night Ferry (full mix) drops it. The file itself is not changed.",
    );
    expect(switchPrompt(t, { kind: "cuts", handCuts: 0 }, "Set", { kind: "sameFile", verb: "trim" })).toBe(
      "You edited the cuts in Set. Opening it to trim silence drops them. The file itself is not changed.",
    );
  });

  it("reads a trim by whether the bars moved", () => {
    expect(switchPrompt(t, { kind: "trim", barsMoved: true }, "Paper Lanterns", OTHER)).toMatch(
      /^You moved the trim bars in Paper Lanterns\. Opening Night Ferry \(full mix\) drops them\./,
    );
    expect(
      switchPrompt(t, { kind: "trim", barsMoved: false }, "Paper Lanterns", { kind: "sameFile", verb: "split" }),
    ).toBe(
      "You changed the trim settings in Paper Lanterns. Opening it to split into tracks drops them. " +
        "The file itself is not changed.",
    );
  });

  it("reads naturally in French", () => {
    const fr = createT("fr");
    expect(switchPrompt(fr, { kind: "cuts", handCuts: 1 }, "Set", OTHER)).toBe(
      "Vous avez placé 1 découpe à la main dans Set. Elle sera perdue si vous ouvrez Night Ferry (full mix). " +
        "Le fichier lui-même n'est pas modifié.",
    );
    expect(switchPrompt(fr, { kind: "cuts", handCuts: 2 }, "Set", { kind: "sameFile", verb: "trim" })).toBe(
      "Vous avez placé 2 découpes à la main dans Set. Elles seront perdues si vous l'ouvrez pour en rogner le " +
        "silence. Le fichier lui-même n'est pas modifié.",
    );
    expect(switchPrompt(fr, { kind: "trim", barsMoved: true }, "Set", { kind: "sameFile", verb: "split" })).toBe(
      "Vous avez déplacé les barres de rognage dans Set. Ces modifications seront perdues si vous l'ouvrez pour " +
        "le découper en pistes. Le fichier lui-même n'est pas modifié.",
    );
  });

  it("titles the dialog by the verb the edit belongs to", () => {
    expect(discardTitle(t, { kind: "cuts", handCuts: 3 })).toBe("Discard your cuts?");
    expect(discardTitle(t, { kind: "trim", barsMoved: true })).toBe("Discard your trim?");
  });

  it("names a source by its title, else the filename stem", () => {
    const source = { kind: "track", trackId: 1 } as const;
    const row = { title_edit: null, raw_title: null, filename: "Night Ferry (full mix).wav" };
    expect(sourceName(source, row)).toBe("Night Ferry (full mix)");
    expect(sourceName(source, { ...row, raw_title: "Raw" })).toBe("Raw");
    expect(sourceName(source, { ...row, raw_title: "Raw", title_edit: "Edited" })).toBe("Edited");
    expect(sourceName({ kind: "file", path: "D:\\Rips\\Harbour FM 0412.mp3" }, null)).toBe("Harbour FM 0412");
  });
});
