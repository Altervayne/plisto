// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import {
  ALL_OFFERED,
  allGroupsOn,
  BUILTIN_ENTRIES,
  buildCatalog,
  canTurnOff,
  catalogOf,
  familyState,
  isOffered,
  isOnlyGroup,
  keepOnlyGroup,
  nextOfferedKind,
  offeredGroups,
  parseCatalog,
  serializeCatalog,
  toggleGroup,
  toggleKind,
  type Catalog,
  type CatalogEntry,
  type CatalogState,
} from "./visualizerCatalog";
import { GROUP_ORDER, VISUALIZER_DESCRIPTORS } from "./visualizerRegistry";

const NOTHING_OFF: CatalogState = { kinds: [], groups: [] };
const ALL_KINDS = VISUALIZER_DESCRIPTORS.map((d) => d.id as string);
const kindsOf = (group: string) => BUILTIN_ENTRIES.filter((e) => e.group === group).map((e) => e.id);

const stored = (kinds: unknown[], groups: unknown[] = []) => JSON.stringify({ v: 1, kinds, groups });
const catalog = (kinds: string[], groups: string[] = [], entries?: readonly CatalogEntry[]) =>
  buildCatalog(stored(kinds, groups), false, entries);
const after = (c: Catalog, next: CatalogState | null, entries?: readonly CatalogEntry[]) => {
  if (!next) throw new Error("toggle refused");
  return buildCatalog(serializeCatalog(next), false, entries ?? c.entries);
};

describe("parseCatalog", () => {
  it.each([undefined, null, "", "[]", '"x"', "null", "{not json", "42"])(
    "reads %s as nothing disabled and writable",
    (raw) => {
      expect(parseCatalog(raw, false)).toEqual({ state: NOTHING_OFF, writable: true });
    },
  );

  it("refuses writes for a newer version and offers everything", () => {
    expect(parseCatalog(stored(["ridge"]).replace('"v":1', '"v":2'), false)).toEqual({
      state: NOTHING_OFF,
      writable: false,
    });
  });

  it("refuses writes for a fractional version above the next one", () => {
    expect(parseCatalog('{"v":2.5,"kinds":["ridge"]}', false)).toEqual({ state: NOTHING_OFF, writable: false });
  });

  it.each([
    '{"v":1.5,"kinds":["ridge"]}',
    '{"v":"1","kinds":["ridge"]}',
    '{"v":"2","kinds":["ridge"]}',
    '{"v":null,"kinds":["ridge"]}',
    '{"v":0,"kinds":["ridge"]}',
    '{"v":-1,"kinds":["ridge"]}',
    '{"kinds":["ridge"]}',
  ])(
    "reads a garbage version %s as nothing disabled and writable",
    (raw) => {
      expect(parseCatalog(raw, false)).toEqual({ state: NOTHING_OFF, writable: true });
    },
  );

  it("reads a failed key as nothing disabled and not writable, whatever the value", () => {
    expect(parseCatalog(stored(["ridge"]), true)).toEqual({ state: NOTHING_OFF, writable: false });
  });

  it("drops non-string members and duplicates and keeps the valid ids in stored order", () => {
    expect(parseCatalog(stored(["ink", 3, null, "ink", "train", {}], ["cozy", false]), false)).toEqual({
      state: { kinds: ["ink", "train"], groups: ["cozy"] },
      writable: true,
    });
  });

  it("reads a missing array as empty", () => {
    expect(parseCatalog('{"v":1,"groups":["cozy"]}', false).state).toEqual({ kinds: [], groups: ["cozy"] });
  });
});

describe("serializeCatalog", () => {
  it("writes the empty catalog in compact form", () => {
    expect(serializeCatalog(NOTHING_OFF)).toBe('{"v":1,"kinds":[],"groups":[]}');
  });

  it("round-trips in stored order without duplicates", () => {
    const raw = serializeCatalog({ kinds: ["train", "ink", "train"], groups: ["cozy"] });
    expect(raw).toBe('{"v":1,"kinds":["train","ink"],"groups":["cozy"]}');
    expect(serializeCatalog(parseCatalog(raw, false).state)).toBe(raw);
  });
});

describe("a failed read", () => {
  const failed = buildCatalog(stored(["ridge"], ["cozy"]), true);

  it("offers every kind", () => {
    expect(failed.offeredKinds).toEqual(ALL_KINDS);
  });

  it("refuses both toggles", () => {
    expect(toggleKind(failed, "ink")).toBeNull();
    expect(toggleGroup(failed, "fluid")).toBeNull();
    expect(canTurnOff(failed, "kind", "ink")).toBe(false);
  });

  it("offers every kind and refuses writes for a newer version too", () => {
    const newer = buildCatalog('{"v":2,"kinds":["ridge"],"groups":[]}', false);
    expect(newer.offeredKinds).toEqual(ALL_KINDS);
    expect(toggleKind(newer, "ink")).toBeNull();
    expect(toggleGroup(newer, "cozy")).toBeNull();
  });
});

describe("unknown ids", () => {
  const c = catalog(["retired-kind", "ink"], ["gone-family"]);

  it("are never offered", () => {
    expect(isOffered(c, "retired-kind")).toBe(false);
    expect(c.offeredKinds).not.toContain("retired-kind");
    expect(offeredGroups(c).map((g) => g.id)).not.toContain("gone-family");
  });

  it("are preserved after an unrelated toggle", () => {
    const next = toggleKind(c, "train");
    expect(serializeCatalog(next!)).toBe('{"v":1,"kinds":["retired-kind","ink","train"],"groups":["gone-family"]}');
    const back = toggleGroup(c, "cozy");
    expect(back!.kinds).toContain("retired-kind");
    expect(back!.groups).toEqual(["gone-family", "cozy"]);
  });

  it("cannot be toggled", () => {
    expect(toggleKind(c, "retired-kind")).toBeNull();
    expect(toggleKind(c, "never-seen")).toBeNull();
    expect(toggleGroup(c, "gone-family")).toBeNull();
    expect(toggleKind(c, "off")).toBeNull();
  });
});

describe("families", () => {
  it("an off family offers none of its kinds whatever kinds says", () => {
    const c = catalog(["train"], ["cozy"]);
    for (const id of kindsOf("cozy")) expect(isOffered(c, id)).toBe(false);
    expect(familyState(c, "cozy")).toEqual({ state: "off", offered: 0, total: kindsOf("cozy").length });
  });

  it("an off family does not offer a kind added to it later", () => {
    const entries = [...BUILTIN_ENTRIES, { id: "hearth", group: "cozy" }];
    const c = catalog([], ["cozy"], entries);
    expect(isOffered(c, "hearth")).toBe(false);
    expect(isOffered(catalog([], [], entries), "hearth")).toBe(true);
  });

  it("kinds inside an off family are locked and keep their own states", () => {
    const c = catalog(["train"], ["cozy"]);
    expect(toggleKind(c, "glass")).toBeNull();
    expect(toggleKind(c, "train")).toBeNull();
    const on = after(c, toggleGroup(c, "cozy"));
    expect(isOffered(on, "train")).toBe(false);
    expect(isOffered(on, "glass")).toBe(true);
  });

  it("a family on with some kinds off reads mixed and keeps them off", () => {
    const c = catalog(["train", "lake"]);
    expect(familyState(c, "cozy")).toEqual({ state: "mixed", offered: kindsOf("cozy").length - 2, total: kindsOf("cozy").length });
    expect(familyState(c, "classic").state).toBe("on");
  });

  it("a family on with all kinds off reads mixed with count 0; its kinds stay off and unlocked", () => {
    const c = catalog(kindsOf("fluid"));
    expect(familyState(c, "fluid")).toEqual({ state: "mixed", offered: 0, total: kindsOf("fluid").length });
    expect(toggleKind(c, "liquid")).not.toBeNull();
    const cycled = after(c, toggleGroup(after(c, toggleGroup(c, "fluid")), "fluid"));
    expect(cycled.state.kinds).toEqual(kindsOf("fluid"));
    expect(familyState(cycled, "fluid").offered).toBe(0);
  });

  it("a family turned off and on restores exactly its kinds' earlier states", () => {
    const c = catalog(["train", "lake"]);
    const cycled = after(c, toggleGroup(after(c, toggleGroup(c, "cozy")), "cozy"));
    expect(cycled.state).toEqual({ kinds: ["train", "lake"], groups: [] });
    expect(cycled.offeredKinds).toEqual(c.offeredKinds);
  });

  it("a kind id equal to a family id toggles independently in both lists", () => {
    const entries: CatalogEntry[] = [
      { id: "aurora", group: "aurora" },
      { id: "spark", group: "aurora" },
      { id: "ridge", group: "classic" },
    ];
    const c = buildCatalog(undefined, false, entries);
    const kindOff = after(c, toggleKind(c, "aurora"), entries);
    expect(kindOff.state).toEqual({ kinds: ["aurora"], groups: [] });
    expect(familyState(kindOff, "aurora").state).toBe("mixed");
    const groupOff = after(c, toggleGroup(c, "aurora"), entries);
    expect(groupOff.state).toEqual({ kinds: [], groups: ["aurora"] });
    expect(isOffered(groupOff, "aurora")).toBe(false);
    expect(after(kindOff, toggleKind(kindOff, "aurora"), entries).state).toEqual({ kinds: [], groups: [] });
  });

  it("offeredGroups drops a family with no offered kind and keeps registry order", () => {
    const c = catalog(kindsOf("cyber"), ["fluid"]);
    expect(offeredGroups(c).map((g) => g.id)).toEqual(["classic", "cozy", "cosmic", "liminal", "clockwork", "analog", "brutalist", "canvas"]);
    expect(offeredGroups(c)[0].kinds).toEqual(kindsOf("classic"));
  });
});

describe("a stored value from before the cyber family", () => {
  const cyber = ["neon-highway", "server-room", "circuit-board", "oscilloscope", "hologram", "pixel-sort"];
  const older = catalog(["ink"], ["dots"]);

  it("offers the cyber kinds, on and in registry order after the cozy kinds", () => {
    for (const id of cyber) expect(isOffered(older, id)).toBe(true);
    expect(kindsOf("cyber")).toEqual(cyber);
    const cozyEnd = older.offeredKinds.indexOf("lake") + 1;
    expect(older.offeredKinds.slice(cozyEnd, cozyEnd + cyber.length)).toEqual(cyber);
    expect(offeredGroups(older).map((g) => g.id)).toEqual(["classic", "fluid", "cozy", "cyber", "cosmic", "liminal", "clockwork", "analog", "brutalist", "canvas"]);
    expect(familyState(older, "cyber")).toEqual({ state: "on", offered: cyber.length, total: cyber.length });
  });

  it("keeps the stored choices when written back", () => {
    expect(serializeCatalog(toggleKind(older, "hologram")!)).toBe('{"v":1,"kinds":["ink","hologram"],"groups":["dots"]}');
  });
});

describe("a stored value from before the cosmic family", () => {
  const cosmic = ["gravitational-waves", "ringed-planet", "station", "solar-flare", "event-horizon"];
  const older = catalog(["ink"], ["dots"]);

  it("offers the cosmic kinds, on and in registry order after the cyber kinds", () => {
    for (const id of cosmic) expect(isOffered(older, id)).toBe(true);
    expect(kindsOf("cosmic")).toEqual(cosmic);
    const cyberEnd = older.offeredKinds.indexOf("pixel-sort") + 1;
    expect(older.offeredKinds.slice(cyberEnd, cyberEnd + cosmic.length)).toEqual(cosmic);
    expect(older.offeredKinds.indexOf("pixel-sort")).toBe(older.offeredKinds.indexOf("gravitational-waves") - 1);
    expect(familyState(older, "cosmic")).toEqual({ state: "on", offered: cosmic.length, total: cosmic.length });
  });

  it("keeps the stored choices when written back", () => {
    expect(serializeCatalog(toggleKind(older, "ringed-planet")!)).toBe(
      '{"v":1,"kinds":["ink","ringed-planet"],"groups":["dots"]}',
    );
  });
});

describe("a stored value from before Station, Solar Flare and Event Horizon", () => {
  const added = ["station", "solar-flare", "event-horizon"];
  const older = catalog(["ink"], ["dots"]);

  it("offers the three kinds, on and in registry order after Ringed Planet", () => {
    for (const id of added) expect(isOffered(older, id)).toBe(true);
    const at = older.offeredKinds.indexOf("station");
    expect(older.offeredKinds.slice(at, at + added.length)).toEqual(added);
    expect(older.offeredKinds.indexOf("ringed-planet")).toBe(older.offeredKinds.indexOf("station") - 1);
  });

  it("keeps the stored choices when one is written back", () => {
    expect(serializeCatalog(toggleKind(older, "solar-flare")!)).toBe(
      '{"v":1,"kinds":["ink","solar-flare"],"groups":["dots"]}',
    );
  });
});

describe("a stored value from before the liminal family", () => {
  const liminal = ["endless-stair", "three-gravities", "doorway", "metamorphosis", "perpetual-aqueduct", "droste-cover"];
  const older = catalog(["ink"], ["dots"]);

  it("offers the liminal kinds, on and in registry order after the cosmic kinds", () => {
    for (const id of liminal) expect(isOffered(older, id)).toBe(true);
    expect(kindsOf("liminal")).toEqual(liminal);
    const cosmicEnd = older.offeredKinds.indexOf("event-horizon") + 1;
    expect(older.offeredKinds.slice(cosmicEnd, cosmicEnd + liminal.length)).toEqual(liminal);
    expect(older.offeredKinds.indexOf("event-horizon")).toBe(older.offeredKinds.indexOf(liminal[0]) - 1);
    expect(familyState(older, "liminal")).toEqual({ state: "on", offered: liminal.length, total: liminal.length });
  });
});

describe("a stored value from before the clockwork family", () => {
  const clockwork = ["gear-train", "tourbillon", "music-box", "orrery", "rattrapante"];
  const older = catalog(["ink"], ["dots"]);

  it("offers the clockwork kinds, on and in registry order after the liminal kinds", () => {
    for (const id of clockwork) expect(isOffered(older, id)).toBe(true);
    expect(kindsOf("clockwork")).toEqual(clockwork);
    const liminalEnd = older.offeredKinds.indexOf("droste-cover") + 1;
    expect(older.offeredKinds.slice(liminalEnd, liminalEnd + clockwork.length)).toEqual(clockwork);
    expect(older.offeredKinds.indexOf("droste-cover")).toBe(older.offeredKinds.indexOf(clockwork[0]) - 1);
    expect(familyState(older, "clockwork")).toEqual({ state: "on", offered: clockwork.length, total: clockwork.length });
  });
});

describe("a stored value from before the analog family", () => {
  const analog = ["spill", "vu-meter", "desk", "nixie", "spring-reverb", "chart-recorder", "lathe", "piano-roll"];
  const older = catalog(["ink"], ["dots"]);

  it("offers the analog kinds, on and in registry order after the clockwork kinds", () => {
    for (const id of analog) expect(isOffered(older, id)).toBe(true);
    expect(kindsOf("analog")).toEqual(analog);
    const clockworkEnd = older.offeredKinds.indexOf("rattrapante") + 1;
    expect(older.offeredKinds.slice(clockworkEnd, clockworkEnd + analog.length)).toEqual(analog);
    expect(older.offeredKinds.indexOf("rattrapante")).toBe(older.offeredKinds.indexOf(analog[0]) - 1);
    expect(familyState(older, "analog")).toEqual({ state: "on", offered: analog.length, total: analog.length });
  });
});

describe("a stored value from before the brutalist family", () => {
  const brutalist = ["shadow-plan", "dead-load", "light-cannons", "fault-line", "cantilever", "monument", "interchange", "oculus", "shatter"];
  const older = catalog(["ink"], ["dots"]);

  it("offers the brutalist kinds, on and in registry order after the analog kinds", () => {
    for (const id of brutalist) expect(isOffered(older, id)).toBe(true);
    expect(kindsOf("brutalist")).toEqual(brutalist);
    const analogEnd = older.offeredKinds.indexOf("piano-roll") + 1;
    expect(older.offeredKinds.slice(analogEnd, analogEnd + brutalist.length)).toEqual(brutalist);
    expect(older.offeredKinds.indexOf("piano-roll")).toBe(older.offeredKinds.indexOf(brutalist[0]) - 1);
    expect(familyState(older, "brutalist")).toEqual({ state: "on", offered: brutalist.length, total: brutalist.length });
  });
});

describe("a stored value from before the canvas family", () => {
  const canvas = ["alla-prima", "stencil", "drip", "palette", "cutouts", "squeegee", "woven"];
  const older = catalog(["ink"], ["dots"]);

  it("offers the canvas kinds, on and in registry order after the brutalist kinds", () => {
    for (const id of canvas) expect(isOffered(older, id)).toBe(true);
    expect(kindsOf("canvas")).toEqual(canvas);
    expect(older.offeredKinds.slice(-canvas.length)).toEqual(canvas);
    expect(older.offeredKinds.indexOf("shatter")).toBe(older.offeredKinds.indexOf(canvas[0]) - 1);
    expect(familyState(older, "canvas")).toEqual({ state: "on", offered: canvas.length, total: canvas.length });
  });
});

describe("last-on guard", () => {
  const onlyRidge = catalog(ALL_KINDS.filter((id) => id !== "ridge"));

  it("refuses to turn off the last kind", () => {
    expect(toggleKind(onlyRidge, "ridge")).toBeNull();
    expect(canTurnOff(onlyRidge, "kind", "ridge")).toBe(false);
  });

  it("refuses to turn off the family holding the last kinds", () => {
    expect(toggleGroup(onlyRidge, "classic")).toBeNull();
    const onlyCozy = catalog([], ["classic", "fluid", "cyber", "cosmic", "liminal", "clockwork", "analog", "brutalist", "canvas"]);
    expect(toggleGroup(onlyCozy, "cozy")).toBeNull();
    expect(canTurnOff(onlyCozy, "group", "cozy")).toBe(false);
    expect(canTurnOff(onlyCozy, "kind", "train")).toBe(true);
  });

  it("allows turning a kind back on", () => {
    expect(toggleKind(onlyRidge, "ink")).not.toBeNull();
  });

  it("reads a stored value that offers nothing as nothing known turned off, keeping unknown ids", () => {
    const c = catalog([...ALL_KINDS, "retired"], ["gone"]);
    expect(c.offeredKinds).toEqual(ALL_KINDS);
    expect(c.state).toEqual({ kinds: ["retired"], groups: ["gone"] });
  });

  it("writes the rescued state with unknown ids kept and the toggle applied", () => {
    const c = catalog([...ALL_KINDS, "retired"], ["gone", "classic"]);
    expect(serializeCatalog(toggleKind(c, "ink")!)).toBe('{"v":1,"kinds":["retired","ink"],"groups":["gone"]}');
  });
});

describe("fallback", () => {
  it("is Ridge while it is offered", () => {
    expect(ALL_OFFERED.fallback).toBe("ridge");
  });

  it("is the first offered kind when Ridge is off", () => {
    expect(catalog(["ridge"]).fallback).toBe("terrain");
  });

  it("is the first offered kind when Ridge's family is off", () => {
    expect(catalog([], ["classic"]).fallback).toBe("liquid");
  });
});

describe("nextOfferedKind", () => {
  const c = catalog(["terrain"], ["fluid"]);

  it("skips turned-off kinds", () => {
    expect(nextOfferedKind(c, "ridge")).toBe("warp");
    expect(nextOfferedKind(c, "dot-cover")).toBe("voxel-drop");
  });

  it("ends at off and wraps", () => {
    expect(nextOfferedKind(c, "woven")).toBe("off");
    expect(nextOfferedKind(c, "off")).toBe("ridge");
  });

  it("alternates one offered kind with off", () => {
    const one = catalog(ALL_KINDS.filter((id) => id !== "ink"));
    expect(nextOfferedKind(one, "ink")).toBe("off");
    expect(nextOfferedKind(one, "off")).toBe("ink");
  });

  it("starts an unlisted kind at the first offered kind", () => {
    expect(nextOfferedKind(c, "terrain")).toBe("ridge");
    expect(nextOfferedKind(c, "unknown")).toBe("ridge");
  });

  it("walks the whole registry then off with nothing turned off", () => {
    const walked: string[] = [];
    let kind = "off";
    do {
      kind = nextOfferedKind(ALL_OFFERED, kind);
      walked.push(kind);
    } while (kind !== "off");
    expect(walked).toEqual([...ALL_KINDS, "off"]);
  });
});

describe("reachable states", () => {
  // Mulberry32: a small seeded generator, so the walk is the same on every run.
  function seeded(seed: number): () => number {
    let a = seed;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  it("always offer a kind and never list an empty family", () => {
    const groups = [...GROUP_ORDER] as string[];
    // Counted on the toggle's own result, so the read-side rescue in buildCatalog cannot mask a bad state.
    const offeredIn = (s: CatalogState) =>
      BUILTIN_ENTRIES.filter((e) => !s.kinds.includes(e.id) && !s.groups.includes(e.group)).length;
    let applied = 0;
    for (const seed of [1, 7, 42, 1234, 99991]) {
      const rand = seeded(seed);
      let c = catalog(["retired"], ["gone"]);
      for (let step = 0; step < 400; step++) {
        const next =
          rand() < 0.75
            ? toggleKind(c, ALL_KINDS[Math.floor(rand() * ALL_KINDS.length)])
            : toggleGroup(c, groups[Math.floor(rand() * groups.length)]);
        if (!next) continue;
        applied++;
        expect(offeredIn(next)).toBeGreaterThan(0);
        expect(next.kinds).toContain("retired");
        expect(next.groups).toContain("gone");
        c = after(c, next);
        expect(isOffered(c, c.fallback)).toBe(true);
        for (const g of offeredGroups(c)) expect(g.kinds.length).toBeGreaterThan(0);
      }
    }
    expect(applied).toBeGreaterThan(0);
  });
});

describe("catalogOf", () => {
  it("returns one reference for equal inputs", () => {
    const raw = stored(["ink"]);
    const a = catalogOf(raw, false);
    expect(catalogOf(`${raw}`, false)).toBe(a);
    expect(catalogOf(raw, true)).not.toBe(a);
    expect(catalogOf(undefined, false)).not.toBe(a);
  });
});

describe("keepOnlyGroup", () => {
  it("turns every other family off and keeps the chosen one on", () => {
    const next = keepOnlyGroup(catalog([]), "cozy");
    expect(next?.groups).toEqual(GROUP_ORDER.filter((g) => g !== "cozy"));
  });

  it("turns the chosen family on when it was off", () => {
    const next = keepOnlyGroup(catalog([], ["cozy", "dots"]), "cozy");
    expect(next?.groups).toEqual(["dots", "classic", "fluid", "cyber", "cosmic", "liminal", "clockwork", "analog", "brutalist", "canvas"]);
  });

  it("leaves kinds and unknown ids as stored", () => {
    const next = keepOnlyGroup(catalog(["glass", "retired-kind"], ["gone-family"]), "cozy");
    expect(next?.kinds).toEqual(["glass", "retired-kind"]);
    expect(next?.groups).toContain("gone-family");
  });

  it("refuses a catalog that is not writable", () => {
    expect(keepOnlyGroup(buildCatalog(undefined, true), "cozy")).toBeNull();
    expect(keepOnlyGroup(buildCatalog('{"v":2}', false), "cozy")).toBeNull();
  });

  it("refuses a family with no entry", () => {
    expect(keepOnlyGroup(catalog([]), "nope")).toBeNull();
  });

  it("refuses a result that would offer no kind", () => {
    expect(keepOnlyGroup(catalog(kindsOf("cozy")), "cozy")).toBeNull();
  });

  it("reads back as the only family on", () => {
    const next = keepOnlyGroup(catalog([]), "cozy")!;
    const c = buildCatalog(serializeCatalog(next), false);
    expect(isOnlyGroup(c, "cozy")).toBe(true);
    expect(c.offeredKinds).toEqual(kindsOf("cozy"));
    expect(isOnlyGroup(catalog([]), "cozy")).toBe(false);
  });
});

describe("allGroupsOn", () => {
  it("drops every known family and keeps kinds and unknown ids", () => {
    const next = allGroupsOn(catalog(["glass"], ["fluid", "gone-family"]));
    expect(next).toEqual({ kinds: ["glass"], groups: ["gone-family"] });
  });
});
