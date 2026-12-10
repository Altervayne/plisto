// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import {
  addBox,
  configureBox,
  cycleSize,
  instanceId,
  nearestAllowedSize,
  parseLayout,
  removeBox,
  reorderLayout,
  resizeLayout,
  serializeLayout,
  switchLayout,
} from "./homeLayout";
import { seedLayout } from "./boxCatalog";

// -- Type Imports --
import type { BoxSeed, BoxSize, BoxType } from "./boxCatalog";

/** A placed single-instance box, as the engine reads it back. */
const box = (type: BoxType, size: BoxSize, extra: Partial<BoxSeed> = {}): BoxSeed => ({
  id: type,
  type,
  size,
  ...extra,
});

describe("parseLayout", () => {
  it("falls back to the seed on an absent pref", () => {
    expect(parseLayout(undefined, "both")).toEqual(seedLayout("both"));
  });

  it("falls back to the seed on unparseable json", () => {
    expect(parseLayout("{not json", "player")).toEqual(seedLayout("player"));
  });

  it("falls back to the seed on a non-array", () => {
    expect(parseLayout('{"type":"mostPlayed"}', "player")).toEqual(seedLayout("player"));
  });

  it("falls back to the seed when nothing survives validation", () => {
    expect(parseLayout('[{"type":"ghost","size":"1x1"}]', "organizer")).toEqual(
      seedLayout("organizer"),
    );
    expect(parseLayout('[null, 3, "mostPlayed", {"size":"2x1"}]', "player")).toEqual(
      seedLayout("player"),
    );
  });

  it("keeps a deliberately-cleared layout empty, never re-seeding it", () => {
    // Removing every box saves "[]"; it must read back empty, or an emptied Home refills itself.
    expect(parseLayout("[]", "both")).toEqual([]);
  });

  it("keeps a valid saved layout verbatim", () => {
    const saved =
      '[{"id":"mostPlayed","type":"mostPlayed","size":"2x2"},{"id":"recentlyPlayed","type":"recentlyPlayed","size":"2x1"}]';
    expect(parseLayout(saved, "player")).toEqual([
      box("mostPlayed", "2x2"),
      box("recentlyPlayed", "2x1"),
    ]);
  });

  it("drops an unknown box type", () => {
    const saved = '[{"type":"ghost","size":"2x1"},{"type":"mostPlayed","size":"2x1"}]';
    expect(parseLayout(saved, "player")).toEqual([box("mostPlayed", "2x1")]);
  });

  it("drops a type named after an object prototype key", () => {
    const saved = '[{"type":"toString","size":"2x1"},{"type":"mostPlayed","size":"2x1"}]';
    expect(parseLayout(saved, "player")).toEqual([box("mostPlayed", "2x1")]);
  });

  it("drops a duplicate type, keeping its first placement", () => {
    const saved = '[{"type":"mostPlayed","size":"2x2"},{"type":"mostPlayed","size":"2x1"}]';
    expect(parseLayout(saved, "player")).toEqual([box("mostPlayed", "2x2")]);
  });

  it("dedupes a single type by type, whatever id each entry stored", () => {
    const saved =
      '[{"id":"mostPlayed:a","type":"mostPlayed","size":"2x2"},{"id":"mostPlayed:b","type":"mostPlayed","size":"2x1"}]';
    expect(parseLayout(saved, "player")).toEqual([box("mostPlayed", "2x2")]);
  });

  it("clamps a size the type disallows to its default", () => {
    // A stat allows only 1x1; a saved 2x2 clamps back to the 1x1 default.
    const saved = '[{"type":"missingCovers","size":"2x2"}]';
    expect(parseLayout(saved, "organizer")).toEqual([box("missingCovers", "1x1")]);
  });

  it("drops a well-formed but unauthorized footprint to the box default", () => {
    expect(parseLayout('[{"type":"mostPlayed","size":"1x2"}]', "player")).toEqual([
      box("mostPlayed", "2x1"),
    ]);
    expect(parseLayout('[{"type":"mostPlayed","size":"4x4"}]', "player")).toEqual([
      box("mostPlayed", "2x1"),
    ]);
  });

  it("round-trips through serializeLayout", () => {
    const layout = seedLayout("both");
    expect(parseLayout(serializeLayout(layout), "both")).toEqual(layout);
  });
});

describe("parseLayout reads a layout saved before instance ids", () => {
  // The string 2.9 writes: JSON.stringify of { type, size } entries, a customized order and sizes.
  const PLAYER_29 =
    '[{"type":"mostPlayed","size":"2x2"},{"type":"favourites","size":"2x3"},{"type":"recentlyPlayed","size":"3x1"},' +
    '{"type":"playNext","size":"2x1"},{"type":"moreFromArtist","size":"3x2"}]';
  const BOTH_29 =
    '[{"type":"lyricsMissing","size":"1x1"},{"type":"missingCovers","size":"1x1"},{"type":"unsortedStat","size":"1x1"},' +
    '{"type":"unsortedPreview","size":"3x1"},{"type":"recentlyPlayed","size":"2x1"},{"type":"mostPlayed","size":"2x2"},' +
    '{"type":"missingMetadata","size":"1x1"},{"type":"playNext","size":"2x1"},{"type":"moreFromArtist","size":"2x1"},' +
    '{"type":"favourites","size":"3x3"}]';

  it("reads every entry back as the same box, keyed by its type", () => {
    expect(parseLayout(PLAYER_29, "player")).toEqual([
      box("mostPlayed", "2x2"),
      box("favourites", "2x3"),
      box("recentlyPlayed", "3x1"),
      box("playNext", "2x1"),
      box("moreFromArtist", "3x2"),
    ]);
  });

  it("keeps every box of a full both layout, in order and at its size", () => {
    const parsed = parseLayout(BOTH_29, "both");
    const stored = JSON.parse(BOTH_29) as { type: BoxType; size: BoxSize }[];
    expect(parsed).toEqual(stored.map((entry) => box(entry.type, entry.size)));
  });

  it("reads each box without a layout, so it draws its default look", () => {
    for (const parsed of parseLayout(BOTH_29, "both")) {
      expect(parsed).not.toHaveProperty("layout");
      expect(parsed).not.toHaveProperty("config");
    }
  });

  it("never re-seeds a legacy layout in any mode", () => {
    for (const mode of ["player", "organizer", "both"] as const) {
      expect(parseLayout(PLAYER_29, mode)).toHaveLength(5);
    }
  });

  it("writes the new shape once re-serialized, and reads it back identically", () => {
    const parsed = parseLayout(PLAYER_29, "player");
    const written = serializeLayout(parsed);
    expect(JSON.parse(written)[0]).toEqual({ id: "mostPlayed", type: "mostPlayed", size: "2x2" });
    expect(parseLayout(written, "player")).toEqual(parsed);
  });

  it("migrates a list box's legacy L to 2x2", () => {
    expect(parseLayout('[{"type":"mostPlayed","size":"L"}]', "player")).toEqual([
      box("mostPlayed", "2x2"),
    ]);
  });

  it("migrates a list box's legacy M to 2x1", () => {
    expect(parseLayout('[{"type":"recentlyPlayed","size":"M"}]', "player")).toEqual([
      box("recentlyPlayed", "2x1"),
    ]);
  });

  it("migrates a stat's legacy M down to its only 1x1", () => {
    expect(parseLayout('[{"type":"missingCovers","size":"M"}]', "organizer")).toEqual([
      box("missingCovers", "1x1"),
    ]);
  });

  it("migrates a stat's legacy S to 1x1", () => {
    expect(parseLayout('[{"type":"missingCovers","size":"S"}]', "organizer")).toEqual([
      box("missingCovers", "1x1"),
    ]);
  });

  it("migrates playNext's legacy T through 2x2 to its only 2x1", () => {
    expect(parseLayout('[{"type":"playNext","size":"T"}]', "player")).toEqual([
      box("playNext", "2x1"),
    ]);
  });

  it("reads a mix of letter codes, repeats and unknown types without losing a known box", () => {
    const saved =
      '[{"type":"ghost","size":"M"},{"type":"recentlyPlayed","size":"L"},{"type":"recentlyPlayed","size":"M"},' +
      '{"type":"favourites"},{"type":"playNext","size":"S"}]';
    expect(parseLayout(saved, "player")).toEqual([
      box("recentlyPlayed", "2x2"),
      box("favourites", "2x1"),
      box("playNext", "2x1"),
    ]);
  });
});

describe("parseLayout layout field", () => {
  it("keeps a layout the type offers", () => {
    expect(parseLayout('[{"type":"mostPlayed","size":"2x3","layout":"list"}]', "player")).toEqual([
      box("mostPlayed", "2x3", { layout: "list" }),
    ]);
  });

  it("reads a layout the type does not offer as none, keeping the box", () => {
    expect(parseLayout('[{"type":"playNext","size":"2x1","layout":"cards"}]', "player")).toEqual([
      box("playNext", "2x1"),
    ]);
    expect(parseLayout('[{"type":"mostPlayed","size":"2x1","layout":"grid"}]', "player")).toEqual([
      box("mostPlayed", "2x1"),
    ]);
  });

  it("drops a config on a type that reads none", () => {
    expect(parseLayout('[{"type":"mostPlayed","size":"2x1","config":{"a":1}}]', "player")).toEqual([
      box("mostPlayed", "2x1"),
    ]);
  });
});

describe("instanceId", () => {
  it("reads a single type's id as its type, whatever was stored", () => {
    expect(instanceId("mostPlayed", undefined)).toBe("mostPlayed");
    expect(instanceId("mostPlayed", "pinned:4")).toBe("mostPlayed");
  });
});

describe("reorderLayout", () => {
  const base = [box("missingCovers", "1x1"), box("unsortedStat", "1x1"), box("recentlyPlayed", "2x1")];

  it("moves a box backward onto the target's slot", () => {
    expect(reorderLayout(base, "recentlyPlayed", "missingCovers")).toEqual([
      box("recentlyPlayed", "2x1"),
      box("missingCovers", "1x1"),
      box("unsortedStat", "1x1"),
    ]);
  });

  it("moves a box forward to after the target, not before it", () => {
    expect(reorderLayout(base, "missingCovers", "recentlyPlayed")).toEqual([
      box("unsortedStat", "1x1"),
      box("recentlyPlayed", "2x1"),
      box("missingCovers", "1x1"),
    ]);
  });

  it("is a no-op when an id is absent", () => {
    expect(reorderLayout(base, "mostPlayed", "missingCovers")).toEqual(base);
  });

  it("returns a new array", () => {
    expect(reorderLayout(base, "missingCovers", "missingCovers")).not.toBe(base);
  });
});

describe("resizeLayout", () => {
  const base = [box("recentlyPlayed", "2x1", { layout: "list" })];

  it("sets an allowed size and keeps the layout", () => {
    expect(resizeLayout(base, "recentlyPlayed", "2x2")).toEqual([
      box("recentlyPlayed", "2x2", { layout: "list" }),
    ]);
  });

  it("clamps a disallowed size to the default", () => {
    // A list box forbids 1x1, so a request for it lands on the 2x1 default.
    expect(resizeLayout(base, "recentlyPlayed", "1x1")).toEqual([
      box("recentlyPlayed", "2x1", { layout: "list" }),
    ]);
  });

  it("is a no-op when the id is absent", () => {
    expect(resizeLayout(base, "mostPlayed", "3x3")).toEqual(base);
  });
});

describe("removeBox", () => {
  it("drops the named box", () => {
    const base = [box("missingCovers", "1x1"), box("unsortedStat", "1x1")];
    expect(removeBox(base, "missingCovers")).toEqual([box("unsortedStat", "1x1")]);
  });
});

describe("addBox", () => {
  it("appends a box at its default size and returns its id", () => {
    expect(addBox([], "mostPlayed")).toEqual({ layout: [box("mostPlayed", "2x1")], id: "mostPlayed" });
  });

  it("is a no-op when the type is already placed, returning the placed id", () => {
    const base = [box("mostPlayed", "2x2")];
    const result = addBox(base, "mostPlayed");
    expect(result.layout).toEqual(base);
    expect(result.id).toBe("mostPlayed");
  });

  it("refuses a config on a type that reads none, placing nothing", () => {
    expect(addBox([], "mostPlayed", { config: { a: 1 } })).toEqual({ layout: [], id: null });
  });

  it("ignores an init id on a single type", () => {
    expect(addBox([], "mostPlayed", { id: "mostPlayed:x" }).id).toBe("mostPlayed");
  });
});

describe("switchLayout", () => {
  const base = [box("recentlyPlayed", "2x1"), box("playNext", "2x1")];

  it("gives Feature its 2x2 footprint", () => {
    expect(switchLayout(base, "recentlyPlayed", "feature")[0]).toEqual(
      box("recentlyPlayed", "2x2", { layout: "feature" }),
    );
  });

  it("gives Cards its 3x1 footprint", () => {
    expect(switchLayout(base, "recentlyPlayed", "cards")[0]).toEqual(
      box("recentlyPlayed", "3x1", { layout: "cards" }),
    );
  });

  it("gives List its 2x3 footprint", () => {
    expect(switchLayout(base, "recentlyPlayed", "list")[0]).toEqual(
      box("recentlyPlayed", "2x3", { layout: "list" }),
    );
  });

  it("resizes even when the layout is already set", () => {
    const listed = [box("mostPlayed", "2x2", { layout: "list" })];
    expect(switchLayout(listed, "mostPlayed", "list")).toEqual([box("mostPlayed", "2x3", { layout: "list" })]);
  });

  it("leaves a box that offers no layouts untouched", () => {
    expect(switchLayout(base, "playNext", "list")).toEqual(base);
  });

  it("leaves the layout untouched when the id is absent", () => {
    expect(switchLayout(base, "mostPlayed", "list")).toEqual(base);
  });
});

describe("configureBox", () => {
  it("refuses a config on a type that reads none, leaving the layout as it was", () => {
    const base = [box("mostPlayed", "2x1"), box("recentlyPlayed", "2x1")];
    expect(configureBox(base, "recentlyPlayed", { a: 1 })).toEqual(base);
  });
});

describe("nearestAllowedSize", () => {
  it("snaps a stat to its single footprint from any target", () => {
    expect(nearestAllowedSize("missingCovers", 1, 1)).toBe("1x1");
    expect(nearestAllowedSize("missingCovers", 2, 1)).toBe("1x1");
  });

  it("snaps a list box to the closest authorized footprint", () => {
    expect(nearestAllowedSize("recentlyPlayed", 2, 1)).toBe("2x1");
    expect(nearestAllowedSize("recentlyPlayed", 3, 2)).toBe("3x2");
    expect(nearestAllowedSize("recentlyPlayed", 2, 3)).toBe("2x3");
  });

  it("clamps a target past the largest footprint to the largest allowed", () => {
    expect(nearestAllowedSize("recentlyPlayed", 4, 4)).toBe("3x3");
  });
});

describe("cycleSize", () => {
  it("advances to the next allowed size", () => {
    expect(cycleSize([box("recentlyPlayed", "2x1")], "recentlyPlayed")).toEqual([
      box("recentlyPlayed", "3x1"),
    ]);
  });

  it("wraps past the last allowed size back to the first", () => {
    // A list box cycles the six-long ring, 3x3 wrapping to 2x1.
    expect(cycleSize([box("recentlyPlayed", "3x3")], "recentlyPlayed")).toEqual([
      box("recentlyPlayed", "2x1"),
    ]);
  });

  it("is a no-op when the id is absent", () => {
    const base = [box("recentlyPlayed", "2x1")];
    expect(cycleSize(base, "mostPlayed")).toEqual(base);
  });
});

describe("the year boxes in a layout", () => {
  it("round-trips a placed year box and On this day", () => {
    const placed = [box("playNext", "2x1"), box("yearReview", "2x2"), box("onThisDay", "2x2")];
    expect(parseLayout(serializeLayout(placed), "player")).toEqual(placed);
  });

  it("clamps a stored size the box does not offer to its default", () => {
    const stored = JSON.stringify([{ type: "yearReview", size: "3x3" }, { type: "onThisDay", size: "3x1" }]);
    expect(parseLayout(stored, "player").map((b) => b.size)).toEqual(["2x2", "2x1"]);
  });

  it("resizes On this day between 2x1 and 2x2 only", () => {
    const layout = [box("onThisDay", "2x1")];
    expect(resizeLayout(layout, "onThisDay", "2x2")[0]!.size).toBe("2x2");
    expect(resizeLayout(layout, "onThisDay", "3x2")[0]!.size).not.toBe("3x2");
  });

  it("adds each once as a single instance", () => {
    const first = addBox([], "yearReview");
    expect(first).toEqual({ layout: [box("yearReview", "2x2")], id: "yearReview" });
    expect(addBox(first.layout, "yearReview").layout).toEqual(first.layout);
  });
});
