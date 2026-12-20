// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { andList, boldParts, exportLines, noteLine, numberRange, previewLines } from "./mergeLines";

// -- i18n Imports --
import { createT } from "../../i18n";

// -- Type Imports --
import type { AlbumMergeExportLine, AlbumMergePlanView } from "../../types";

const t = createT("en");

const PLAYLISTS: Record<number, string> = {
  1: "Evening walk",
  2: "Focus",
  3: "Sunday morning",
  4: "Road trip",
  5: "Gym 2024",
  6: "Classics",
};

const names = (keeperTitle: string) => ({
  keeperTitle,
  albumTitle: () => keeperTitle,
  playlistName: (id: number) => PLAYLISTS[id] ?? "?",
});

function plan(over: Partial<AlbumMergePlanView>): AlbumMergePlanView {
  return {
    keeper_id: 1,
    moved: 0,
    total_tracks: 0,
    kept_numbers: [],
    renumbered: [],
    shared_titles: 0,
    fields: [],
    cover: { kind: "members", from_album_id: null },
    entries: [],
    keeper_playlists: [],
    ...over,
  };
}

const texts = (p: AlbumMergePlanView, title: string) => previewLines(p, names(title), t).map((l) => l.text);
const kept = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ disc: 1, no: from + i }));

describe("previewLines", () => {
  it("names free numbers as a range once they run past three", () => {
    const lines = texts(plan({ moved: 9, total_tracks: 14, kept_numbers: kept(1, 9) }), "Discovery");
    expect(lines[0]).toBe("<b>9 tracks</b> move into Discovery. Their numbers (1 to 9) are free, so they stay.");
  });

  it("lists free numbers that do not run on", () => {
    const p = plan({ moved: 2, kept_numbers: [{ disc: 1, no: 3 }, { disc: 1, no: 7 }] });
    expect(texts(p, "X")[0]).toBe("<b>2 tracks</b> move into X. Their numbers (3, 7) are free, so they stay.");
  });

  it("words a plural renumber with its lists", () => {
    const p = plan({
      moved: 3,
      renumbered: [1, 2, 3].map((n) => ({ disc: 1, from: n, to: n + 11 })),
    });
    expect(texts(p, "Salt Meridian")).toContain(
      "<b>3 tracks</b> share a number with a track already on disc 1, so they go after it: 1, 2, 3 become 12, 13, 14. Salt Meridian keeps its own numbers.",
    );
  });

  it("words a single renumber, with the kept count on the move line", () => {
    const p = plan({ moved: 3, kept_numbers: [{ disc: 1, no: 11 }, { disc: 1, no: 12 }], renumbered: [{ disc: 1, from: 11, to: 13 }] });
    const lines = texts(p, "Night Ferry");
    expect(lines[0]).toBe("<b>3 tracks</b> move into Night Ferry. 2 keep their numbers.");
    expect(lines[1]).toBe(
      "<b>1 track</b> shares a number with a track already on disc 1, so it goes after it: 11 becomes 13. Night Ferry keeps its own numbers.",
    );
  });

  it("renders a renumber run as a range on both sides", () => {
    const renumbered = Array.from({ length: 11 }, (_, i) => ({ disc: 1, from: i + 1, to: i + 13 }));
    const p = plan({ moved: 12, kept_numbers: [{ disc: 1, no: 12 }], renumbered });
    const lines = texts(p, "Rumours");
    expect(lines[0]).toBe("<b>12 tracks</b> move into Rumours. 1 keeps its number.");
    expect(lines[1]).toContain("1 to 11 become 13 to 23");
  });

  it("appends an unset number at the end of its disc", () => {
    const p = plan({ moved: 1, renumbered: [{ disc: 2, from: null, to: 8 }] });
    expect(texts(p, "X")).toContain("<b>1 track</b> has no number, so it goes at the end of disc 2: it becomes 8.");
  });

  it("warns about titles on both albums", () => {
    const lines = previewLines(plan({ moved: 12, shared_titles: 11 }), names("Rumours"), t);
    const shared = lines.find((l) => l.text.startsWith("11 titles are on both albums."));
    expect(shared?.warn).toBe(true);
    expect(shared?.text).toContain("Possible duplicates can merge them afterwards.");
  });

  it("words kept, filled and dropped fields, and warns only on a dropped album artist", () => {
    const p = plan({
      fields: [
        { field: "year", kept: null, filled: "2019", dropped: ["2016"] },
        { field: "genre", kept: "Indie", filled: null, dropped: ["Folk"] },
        { field: "album_artist", kept: "Camille Vautrin", filled: null, dropped: ["Anaïs Morel"] },
      ],
    });
    const lines = previewLines(p, names("X"), t);
    expect(lines[1]).toEqual({ icon: "field", warn: false, text: "Year: <b>2019</b> filled in from another album. 2016 dropped." });
    expect(lines[2]).toEqual({ icon: "field", warn: false, text: "Genre: <b>Indie</b> kept, Folk dropped." });
    expect(lines[3]).toEqual({ icon: "field", warn: true, text: "Album artist: <b>Camille Vautrin</b> kept, Anaïs Morel dropped." });
  });

  it("agrees the French dropped word with how many values are dropped", () => {
    const fr = createT("fr");
    const one = plan({ fields: [{ field: "genre", kept: "Indie", filled: null, dropped: ["Folk"] }] });
    const two = plan({ fields: [{ field: "genre", kept: "Indie", filled: null, dropped: ["Folk", "Rock"] }] });
    expect(previewLines(one, names("X"), fr)[1].text).toBe("Genre : <b>Indie</b> gardé, Folk abandonné.");
    expect(previewLines(two, names("X"), fr)[1].text).toBe("Genre : <b>Indie</b> gardé, Folk et Rock abandonnés.");
  });

  it("words both cover outcomes and says nothing for the others", () => {
    const filled = texts(plan({ cover: { kind: "filled", from_album_id: 402 } }), "Salt Meridian");
    expect(filled).toContain("Cover: taken from the other Salt Meridian (this one has none set).");
    const over = texts(plan({ cover: { kind: "keeperOverOther", from_album_id: null } }), "Rumours");
    expect(over).toContain("Cover: the kept album's cover stays; the other one's is dropped.");
    expect(texts(plan({ cover: { kind: "keeper", from_album_id: null } }), "X").some((l) => l.startsWith("Cover"))).toBe(false);
  });

  it("names every list that now plays all the tracks", () => {
    const p = plan({ total_tracks: 14, entries: [1, 2, 3].map((id) => ({ playlist_id: id, slots: 1 })) });
    expect(texts(p, "Salt Meridian")).toContain("Evening walk, Focus and Sunday morning: now play all <b>14</b> tracks.");
    const one = plan({ total_tracks: 14, keeper_playlists: [4] });
    expect(texts(one, "Discovery")).toContain("Road trip: now plays all <b>14</b> tracks.");
  });

  it("warns that a list holding both albums lists the keeper twice", () => {
    const p = plan({ total_tracks: 23, keeper_playlists: [6], entries: [{ playlist_id: 6, slots: 1 }] });
    const line = previewLines(p, names("Rumours"), t).find((l) => l.icon === "playlist");
    expect(line).toEqual({
      icon: "playlist",
      warn: true,
      text: "Classics holds both albums, so it will list Rumours twice; each entry plays all <b>23</b> tracks.",
    });
  });

  it("ends on the stays-with-track line", () => {
    const lines = texts(plan({}), "X");
    expect(lines[lines.length - 1]).toBe("Plays, ratings and lyrics stay with each track.");
  });
});

describe("helpers", () => {
  it("joins lists and ranges the way the sentences read", () => {
    expect(andList(["A"], t)).toBe("A");
    expect(andList(["A", "B", "C"], t)).toBe("A, B and C");
    expect(numberRange([10, 11, 12, 13, 14], t)).toBe("10 to 14");
    expect(numberRange([1, 2, 3], t)).toBe("1, 2, 3");
  });

  it("splits bold runs without markup", () => {
    expect(boldParts("<b>5 tracks</b> move in.")).toEqual([
      { text: "5 tracks", bold: true },
      { text: " move in.", bold: false },
    ]);
  });
});

describe("exportLines", () => {
  const line: AlbumMergeExportLine = {
    destination: "Phone (SD card)",
    moved_exported: true,
    moved: 5,
    leftover_dirs: ["Albums/Daft Punk/Discovery (2)"],
    keeper_reexports: false,
    keeper_reason: null,
    shifted: [],
  };

  it("names the folder left behind at a destination", () => {
    expect(exportLines([line], "Discovery", t)[0].text).toBe(
      "Exported to Phone (SD card) before: the 5 moved tracks export again into Discovery. Discovery (2) stays in Phone (SD card) until you remove it.",
    );
  });

  it("says the keeper exports again, and names a shifted outside folder", () => {
    const keeper = { ...line, moved_exported: false, leftover_dirs: [], keeper_reexports: true, keeper_reason: "cover" as const };
    expect(exportLines([keeper], "Salt Meridian", t)[0].text).toBe(
      "Exported to Phone (SD card) before: Salt Meridian exports again too, because the merge fills in its cover.",
    );
    const shifted = { ...line, shifted: [{ album_id: 9, from_dir: "Albums/Oda Brenner/Night Ferry (4)", to_dir: "Albums\\Oda Brenner\\Night Ferry (2)" }] };
    expect(exportLines([shifted], "Night Ferry", t)[0].text).toContain(
      "Night Ferry (4) is another exported album with this name, not part of the merge; it becomes Night Ferry (2), so it exports again too.",
    );
  });

  it("gives each keeper reason its own sentence, in English and French", () => {
    const fr = createT("fr");
    const cases: [AlbumMergeExportLine["keeper_reason"], string, string][] = [
      ["cover", "X exports again too, because the merge fills in its cover.", "X s'exporte de nouveau aussi, car la fusion complète sa pochette."],
      [
        "artistOrYear",
        "X exports again too, because the merge fills in its album artist or year.",
        "X s'exporte de nouveau aussi, car la fusion complète son artiste d'album ou son année.",
      ],
      ["title", "X exports again too, because the merge fills in its title.", "X s'exporte de nouveau aussi, car la fusion complète son titre."],
      ["folder", "X exports again too, into a new folder.", "X s'exporte de nouveau aussi, dans un nouveau dossier."],
      ["other", "X exports again too, because its files change.", "X s'exporte de nouveau aussi, car ses fichiers changent."],
    ];
    for (const [reason, en, french] of cases) {
      const keeper = { ...line, moved_exported: false, keeper_reexports: true, keeper_reason: reason };
      expect(exportLines([keeper], "X", t)[0].text).toBe(`Exported to Phone (SD card) before: ${en}`);
      expect(exportLines([keeper], "X", fr)[0].text).toBe(`Déjà exporté vers Phone (SD card) : ${french}`);
      if (reason !== "artistOrYear") expect(exportLines([keeper], "X", t)[0].text).not.toContain("album artist or year");
    }
  });

  it("gives no line for a destination the merge does not touch", () => {
    expect(exportLines([{ ...line, moved_exported: false }], "X", t)).toEqual([]);
  });
});

describe("note lines", () => {
  const noted = (over: { kept: string | null; filled: string | null; dropped: string[] }) =>
    plan({ fields: [{ field: "note", ...over }] });
  const noteTexts = (p: AlbumMergePlanView) => texts(p, "X").filter((l) => l.startsWith("Note"));

  it("says which note stays and which goes", () => {
    const p = noted({ kept: "Found on the ferry", filled: null, dropped: ["Gift from Sam"] });
    expect(noteTexts(p)).toEqual(["Note: <b>Found on the ferry</b> kept, Gift from Sam dropped."]);
  });

  it("says a filled note and the ones dropped beside it", () => {
    const p = noted({ kept: null, filled: "First twin", dropped: ["Second twin"] });
    expect(noteTexts(p)).toEqual(["Note: <b>First twin</b> filled in from another album. Second twin dropped."]);
  });

  it("is silent when no note is dropped", () => {
    expect(noteTexts(noted({ kept: "Mine", filled: null, dropped: [] }))).toEqual([]);
    expect(noteTexts(noted({ kept: null, filled: "Theirs", dropped: [] }))).toEqual([]);
  });

  it("cuts a long or many-lined note to one line", () => {
    expect(noteLine("short")).toBe("short");
    expect(noteLine("first line\nsecond line")).toBe("first line...");
    expect(noteLine("x".repeat(60))).toBe(`${"x".repeat(40)}...`);
  });
});
