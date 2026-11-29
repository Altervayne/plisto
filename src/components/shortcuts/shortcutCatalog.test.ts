// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { SHORTCUT_GROUPS, comboText } from "./shortcutCatalog";

// -- i18n Imports --
import { createT } from "../../i18n";
import { en } from "../../i18n/en";
import { fr } from "../../i18n/fr";

const t = createT("en");
const lines = (group: string) =>
  SHORTCUT_GROUPS.find((g) => g.id === group)!.rows.map((r) => `${r.label(en)}: ${comboText(r.combo, t)}`);

describe("the shortcuts sheet", () => {
  it("lists the playing-track rating keys under Playback", () => {
    expect(lines("playback")).toEqual(
      expect.arrayContaining([
        "Rate the playing track: Ctrl+1-5",
        "Clear its rating: Ctrl+0",
        "Toggle the heart on the playing track: Ctrl+L",
      ]),
    );
  });

  it("lists the row rating keys with the physical-key note", () => {
    expect(lines("ratings")).toEqual([
      "Rate the focused row: 1-5",
      "Clear its rating: 0",
      "Toggle the heart on the focused row: L",
    ]);
    const group = SHORTCUT_GROUPS.find((g) => g.id === "ratings")!;
    expect(group.note?.(en)).toMatch(/physical key/);
    expect(group.note?.(fr)).toMatch(/touche physique/);
  });
});
