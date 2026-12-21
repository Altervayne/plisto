// -- Test Imports --
import { afterEach, describe, expect, it, vi } from "vitest";

// -- Unit Imports --
import {
  VISUALIZER_GROUPS,
  VISUALIZER_KINDS,
  coverTileEdge,
  coverTileMode,
  effectiveVisualizerKind,
  fillsStage,
  isDarkOnly,
  lightLook,
  needsCoverPixels,
  needsFineSpectrum,
  normalizeReactivity,
  normalizeSpectrumLayout,
  normalizeVisualizerKind,
  REACTIVITY_LEVELS,
  sceneChanged,
  sceneLight,
  SPECTRUM_LAYOUTS,
  type VisualizerKind,
} from "./visualizerKind";
import { ALL_OFFERED, nextOfferedKind } from "./visualizerCatalog";
import { VISUALIZER_DESCRIPTORS, type BlendMode, type VisualizerDescriptor } from "./visualizerRegistry";
import {
  applyPluginRows,
  pluginVisualizer,
  type PluginKindId,
  type PluginVisualizerDescriptor,
} from "./pluginVisualizers";
import { visualizerDecl as decl, visualizerRow as visRow } from "../plugins/fixtures";

// A copy of an installed plugin kind that the table answers with in its place, so a test can give it a declaration.
const stand = vi.hoisted(() => ({ in: null as PluginVisualizerDescriptor | null }));
vi.mock("./pluginVisualizers", async (orig) => {
  const real = await orig<typeof import("./pluginVisualizers")>();
  return {
    ...real,
    pluginVisualizer: (id: string) => (stand.in?.id === id ? stand.in : real.pluginVisualizer(id)),
  };
});

describe("visualizer descriptors", () => {
  // kind, group, engine, needs.fine, needs.cover, fillsStage, blend light, blend dark, darkOnly
  const rows: [string, string, string, boolean, boolean, boolean, BlendMode, BlendMode, boolean][] = [
    ["ridge", "classic", "canvas2d", false, false, false, "soft-light", "soft-light", false],
    ["terrain", "classic", "gl", true, false, false, "multiply", "screen", false],
    ["warp", "classic", "gl", false, false, false, "multiply", "screen", false],
    ["nebula", "classic", "gl", false, false, false, "multiply", "screen", false],
    ["bloom", "classic", "gl", false, false, false, "multiply", "screen", false],
    ["heartbeat", "classic", "gl", false, false, true, "normal", "normal", false],
    ["lissajous", "classic", "gl", false, false, true, "normal", "normal", false],
    ["spirograph", "classic", "gl", false, false, true, "normal", "normal", false],
    ["pendulum-wave", "classic", "gl", false, false, true, "normal", "normal", false],
    ["ripple-tank", "classic", "gl", false, false, true, "normal", "normal", false],
    ["mandala", "classic", "gl", false, false, true, "normal", "normal", false],
    ["topographic", "classic", "gl", false, false, true, "normal", "normal", false],
    ["monoliths", "classic", "gl", false, false, true, "normal", "normal", false],
    ["orbital", "classic", "gl", false, false, true, "normal", "normal", false],
    ["spectrogram-waterfall", "classic", "gl", false, false, true, "normal", "normal", false],
    ["halftone", "classic", "gl", false, false, false, "normal", "screen", false],
    ["dot-spectrum", "classic", "gl", true, false, false, "normal", "screen", false],
    ["dot-cover", "classic", "gl", false, true, false, "normal", "normal", false],
    ["voxel-drop", "classic", "gl", false, true, true, "normal", "normal", false],
    ["cymatics", "classic", "gl", false, true, true, "normal", "normal", false],
    ["phyllotaxis", "classic", "gl", false, false, true, "normal", "normal", false],
    ["falling-sand", "classic", "gl", false, false, true, "normal", "normal", false],
    ["life", "classic", "gl", false, false, true, "normal", "normal", false],
    ["marquee", "classic", "gl", false, false, true, "normal", "normal", false],
    ["cover-kaleidoscope", "classic", "gl", false, true, true, "normal", "normal", false],
    ["cover-relief", "classic", "gl", false, true, true, "normal", "normal", false],
    ["mosaic", "classic", "gl", false, true, true, "normal", "normal", false],
    ["liquid", "fluid", "gl", false, true, true, "normal", "normal", false],
    ["ink", "fluid", "gl", false, true, true, "normal", "normal", false],
    ["mercury", "fluid", "gl", false, true, true, "normal", "normal", false],
    ["silk", "fluid", "gl", false, false, true, "normal", "normal", false],
    ["pond", "fluid", "gl", false, true, true, "normal", "normal", false],
    ["slit-scan", "fluid", "gl", false, true, true, "normal", "normal", false],
    ["glass", "cozy", "gl", false, true, true, "normal", "normal", false],
    ["train", "cozy", "gl", false, true, true, "normal", "normal", false],
    ["record", "cozy", "gl", false, true, true, "normal", "normal", false],
    ["snowfall", "cozy", "gl", false, true, true, "normal", "normal", false],
    ["latte", "cozy", "gl", false, true, true, "normal", "normal", false],
    ["fireflies", "cozy", "gl", false, true, true, "normal", "normal", false],
    ["window", "cozy", "gl", false, true, true, "normal", "normal", false],
    ["lake", "cozy", "gl", false, true, true, "normal", "normal", false],
    ["neon-highway", "cyber", "gl", false, false, true, "normal", "normal", false],
    ["server-room", "cyber", "gl", false, true, true, "normal", "normal", false],
    ["circuit-board", "cyber", "gl", false, true, true, "normal", "normal", false],
    ["oscilloscope", "cyber", "gl", false, true, true, "normal", "normal", false],
    ["hologram", "cyber", "gl", false, true, true, "normal", "normal", false],
    ["pixel-sort", "cyber", "gl", false, true, true, "normal", "normal", false],
    ["gravitational-waves", "cosmic", "gl", false, true, true, "normal", "normal", true],
    ["ringed-planet", "cosmic", "gl", false, true, true, "normal", "normal", true],
    ["station", "cosmic", "gl", false, true, true, "normal", "normal", true],
    ["solar-flare", "cosmic", "gl", false, false, true, "normal", "normal", true],
    ["event-horizon", "cosmic", "gl", false, false, true, "normal", "normal", true],
    ["endless-stair", "liminal", "gl", false, false, true, "normal", "normal", false],
    ["three-gravities", "liminal", "gl", false, false, true, "normal", "normal", false],
    ["doorway", "liminal", "gl", false, true, true, "normal", "normal", false],
    ["metamorphosis", "liminal", "gl", false, false, true, "normal", "normal", false],
    ["perpetual-aqueduct", "liminal", "gl", false, false, true, "normal", "normal", false],
    ["droste-cover", "liminal", "gl", false, true, true, "normal", "normal", false],
    ["gear-train", "clockwork", "gl", false, false, true, "normal", "normal", false],
    ["tourbillon", "clockwork", "gl", false, true, true, "normal", "normal", false],
    ["music-box", "clockwork", "gl", false, false, true, "normal", "normal", false],
    ["orrery", "clockwork", "gl", false, true, true, "normal", "normal", false],
    ["rattrapante", "clockwork", "gl", false, false, true, "normal", "normal", false],
    ["spill", "analog", "gl", false, true, true, "normal", "normal", false],
    ["vu-meter", "analog", "gl", false, true, true, "normal", "normal", false],
    ["desk", "analog", "gl", false, false, true, "normal", "normal", false],
    ["nixie", "analog", "gl", false, false, true, "normal", "normal", false],
    ["spring-reverb", "analog", "gl", false, true, true, "normal", "normal", false],
    ["chart-recorder", "analog", "gl", false, false, true, "normal", "normal", false],
    ["lathe", "analog", "gl", false, false, true, "normal", "normal", false],
    ["piano-roll", "analog", "gl", false, true, true, "normal", "normal", false],
    ["shadow-plan", "brutalist", "gl", false, false, true, "normal", "normal", false],
    ["dead-load", "brutalist", "gl", false, false, true, "normal", "normal", false],
    ["light-cannons", "brutalist", "gl", false, false, true, "normal", "normal", false],
    ["fault-line", "brutalist", "gl", false, false, true, "normal", "normal", false],
    ["cantilever", "brutalist", "gl", false, false, true, "normal", "normal", false],
    ["monument", "brutalist", "gl", false, false, true, "normal", "normal", false],
    ["interchange", "brutalist", "gl", false, false, true, "normal", "normal", false],
    ["oculus", "brutalist", "gl", false, false, true, "normal", "normal", false],
    ["shatter", "brutalist", "gl", false, true, true, "normal", "normal", false],
    ["alla-prima", "canvas", "gl", false, true, true, "normal", "normal", false],
    ["stencil", "canvas", "gl", false, true, true, "normal", "normal", false],
    ["drip", "canvas", "gl", false, false, true, "normal", "normal", false],
    ["palette", "canvas", "gl", false, false, true, "normal", "normal", false],
    ["cutouts", "canvas", "gl", false, false, true, "normal", "normal", false],
    ["squeegee", "canvas", "gl", false, false, true, "normal", "normal", false],
    ["woven", "canvas", "gl", false, true, true, "normal", "normal", false],
  ];

  it("holds every kind's traits, in picker order", () => {
    expect(
      VISUALIZER_DESCRIPTORS.map((d) => [
        d.id,
        d.group,
        d.engine,
        d.needs.fine,
        d.needs.cover,
        d.fillsStage,
        d.blend.light,
        d.blend.dark,
        d.darkOnly,
      ]),
    ).toEqual(rows);
  });

  it("drives the predicates from the same rows", () => {
    for (const [kind, , , fine, cover, fills, , , dark] of rows) {
      const k = kind as VisualizerKind;
      expect(needsFineSpectrum(k)).toBe(fine);
      expect(needsCoverPixels(k)).toBe(cover);
      expect(fillsStage(k)).toBe(fills);
      expect(isDarkOnly(k)).toBe(dark);
    }
    expect(needsFineSpectrum("off")).toBe(false);
    expect(needsCoverPixels("off")).toBe(false);
    expect(fillsStage("off")).toBe(false);
    expect(isDarkOnly("off")).toBe(false);
  });

  it("draws light only when the theme is light and the scene has a light variant", () => {
    expect(lightLook(false, true)).toBe(true);
    expect(lightLook(false, false)).toBe(false);
    expect(lightLook(true, true)).toBe(false);
    expect(lightLook(true, false)).toBe(false);
  });

  it("measures again for a new kind or a new scene light, and not otherwise", () => {
    expect(sceneChanged("lake", true, "lake", true)).toBe(false);
    expect(sceneChanged("lake", true, "train", true)).toBe(true);
    expect(sceneChanged("lake", true, "lake", false)).toBe(true);
    expect(sceneChanged("lake", false, "lake", false)).toBe(false);
  });

  it("keeps a kind's own scene light in a light theme and takes the dark look otherwise", () => {
    for (const d of VISUALIZER_DESCRIPTORS) {
      expect(sceneLight(d.id, true)).toBe(!d.darkOnly);
      expect(sceneLight(d.id, false)).toBe(false);
    }
    expect(sceneLight("off", true)).toBe(true);
    expect(sceneLight("off", false)).toBe(false);
  });

  it("gives only Dot spectrum a pref of its own", () => {
    const withPrefs = VISUALIZER_DESCRIPTORS.flatMap((d: VisualizerDescriptor) => (d.prefs ? [[d.id, d.prefs]] : []));
    expect(withPrefs).toEqual([["dot-spectrum", ["spectrumLayout"]]]);
  });
});

describe("normalizeVisualizerKind", () => {
  it("keeps every known kind", () => {
    for (const kind of VISUALIZER_KINDS) expect(normalizeVisualizerKind(kind)).toBe(kind);
  });

  it("reads an absent value as Ridge", () => {
    expect(normalizeVisualizerKind(undefined)).toBe("ridge");
    expect(normalizeVisualizerKind(null)).toBe("ridge");
    expect(normalizeVisualizerKind("")).toBe("ridge");
  });

  it("reads an unknown or retired value as Ridge", () => {
    expect(normalizeVisualizerKind("ring")).toBe("ridge");
    expect(normalizeVisualizerKind("horizon")).toBe("ridge");
    expect(normalizeVisualizerKind("Terrain")).toBe("ridge");
    expect(normalizeVisualizerKind("dots")).toBe("ridge");
  });
});

describe("the V cycle", () => {
  it("walks every kind in picker order, then Off, and wraps", () => {
    const seen: string[] = [];
    let kind: string = VISUALIZER_DESCRIPTORS[0].id;
    for (let i = 0; i < VISUALIZER_KINDS.length; i++) {
      seen.push(kind);
      kind = nextOfferedKind(ALL_OFFERED, kind);
    }
    expect(seen).toEqual([...VISUALIZER_KINDS]);
    expect(kind).toBe(VISUALIZER_DESCRIPTORS[0].id);
  });

  it("walks the same order the picker renders from its sections", () => {
    const pickerOrder = [...VISUALIZER_GROUPS.flatMap((group) => group.kinds), "off"];
    expect([...VISUALIZER_KINDS]).toEqual(pickerOrder);
  });
});

describe("effectiveVisualizerKind", () => {
  const ok = { glFailed: false, coverPixels: true };

  it("draws the pick when everything is on hand", () => {
    for (const kind of VISUALIZER_KINDS) expect(effectiveVisualizerKind(kind, ok)).toBe(kind);
  });

  it("falls back to Ridge when the WebGL renderer failed", () => {
    expect(effectiveVisualizerKind("warp", { ...ok, glFailed: true })).toBe("ridge");
    expect(effectiveVisualizerKind("liquid", { ...ok, glFailed: true })).toBe("ridge");
  });

  it("falls back to Ridge without cover pixels only for the kinds that draw the art", () => {
    const noPixels = { ...ok, coverPixels: false };
    for (const kind of ["liquid", "dot-cover", "ink", "mercury", "glass"] as const) {
      expect(effectiveVisualizerKind(kind, noPixels)).toBe("ridge");
    }
    expect(effectiveVisualizerKind("terrain", noPixels)).toBe("terrain");
    expect(effectiveVisualizerKind("halftone", noPixels)).toBe("halftone");
    expect(effectiveVisualizerKind("dot-spectrum", noPixels)).toBe("dot-spectrum");
    expect(effectiveVisualizerKind("silk", noPixels)).toBe("silk");
    expect(effectiveVisualizerKind("neon-highway", noPixels)).toBe("neon-highway");
  });

  it("falls back to Ridge without cover pixels for Pond, every cozy kind and the cyber and cosmic kinds that draw the art", () => {
    const noPixels = { ...ok, coverPixels: false };
    const kinds = [
      "pond",
      "glass",
      "train",
      "record",
      "snowfall",
      "latte",
      "fireflies",
      "window",
      "lake",
      "server-room",
      "circuit-board",
      "oscilloscope",
      "hologram",
      "gravitational-waves",
      "ringed-planet",
      "station",
      "doorway",
    ] as const;
    for (const kind of kinds) {
      expect(effectiveVisualizerKind(kind, noPixels)).toBe("ridge");
    }
  });

  it("keeps Solar Flare and Event Horizon without cover pixels, as they never sample the art", () => {
    const noPixels = { ...ok, coverPixels: false };
    expect(effectiveVisualizerKind("solar-flare", noPixels)).toBe("solar-flare");
    expect(effectiveVisualizerKind("event-horizon", noPixels)).toBe("event-horizon");
  });

  it("falls back to Ridge for every fluid kind when the WebGL renderer failed", () => {
    for (const kind of ["ink", "mercury", "glass", "silk"] as const) {
      expect(effectiveVisualizerKind(kind, { ...ok, glFailed: true })).toBe("ridge");
    }
  });

  it("falls back to Ridge for every dot kind when the WebGL renderer failed", () => {
    for (const kind of ["halftone", "dot-spectrum", "dot-cover"] as const) {
      expect(effectiveVisualizerKind(kind, { ...ok, glFailed: true })).toBe("ridge");
    }
  });

  it("never changes Ridge or Off", () => {
    const broken = { glFailed: true, coverPixels: false };
    expect(effectiveVisualizerKind("ridge", broken)).toBe("ridge");
    expect(effectiveVisualizerKind("off", broken)).toBe("off");
  });
});

describe("normalizeReactivity", () => {
  it("keeps every known level", () => {
    for (const level of REACTIVITY_LEVELS) expect(normalizeReactivity(level)).toBe(level);
  });

  it("reads an absent or unknown value as Balanced", () => {
    expect(normalizeReactivity(undefined)).toBe("balanced");
    expect(normalizeReactivity(null)).toBe("balanced");
    expect(normalizeReactivity("wild")).toBe("balanced");
    expect(normalizeReactivity("Calm")).toBe("balanced");
  });
});

describe("needsCoverPixels", () => {
  it("holds for the kinds that draw the art itself", () => {
    expect(VISUALIZER_KINDS.filter(needsCoverPixels)).toEqual([
      "dot-cover",
      "voxel-drop",
      "cymatics",
      "cover-kaleidoscope",
      "cover-relief",
      "mosaic",
      "liquid",
      "ink",
      "mercury",
      "pond",
      "slit-scan",
      "glass",
      "train",
      "record",
      "snowfall",
      "latte",
      "fireflies",
      "window",
      "lake",
      "server-room",
      "circuit-board",
      "oscilloscope",
      "hologram",
      "pixel-sort",
      "gravitational-waves",
      "ringed-planet",
      "station",
      "doorway",
      "droste-cover",
      "tourbillon",
      "orrery",
      "spill",
      "vu-meter",
      "spring-reverb",
      "piano-roll",
      "shatter",
      "alla-prima",
      "stencil",
      "woven",
    ]);
  });
});

describe("fillsStage", () => {
  it("holds for the classic kinds from heartbeat on and the fluid, cozy, cyber, cosmic, liminal, clockwork, analog, brutalist and canvas kinds", () => {
    expect(VISUALIZER_KINDS.filter(fillsStage)).toEqual([
      "heartbeat",
      "lissajous",
      "spirograph",
      "pendulum-wave",
      "ripple-tank",
      "mandala",
      "topographic",
      "monoliths",
      "orbital",
      "spectrogram-waterfall",
      "voxel-drop",
      "cymatics",
      "phyllotaxis",
      "falling-sand",
      "life",
      "marquee",
      "cover-kaleidoscope",
      "cover-relief",
      "mosaic",
      "liquid",
      "ink",
      "mercury",
      "silk",
      "pond",
      "slit-scan",
      "glass",
      "train",
      "record",
      "snowfall",
      "latte",
      "fireflies",
      "window",
      "lake",
      "neon-highway",
      "server-room",
      "circuit-board",
      "oscilloscope",
      "hologram",
      "pixel-sort",
      "gravitational-waves",
      "ringed-planet",
      "station",
      "solar-flare",
      "event-horizon",
      "endless-stair",
      "three-gravities",
      "doorway",
      "metamorphosis",
      "perpetual-aqueduct",
      "droste-cover",
      "gear-train",
      "tourbillon",
      "music-box",
      "orrery",
      "rattrapante",
      "spill",
      "vu-meter",
      "desk",
      "nixie",
      "spring-reverb",
      "chart-recorder",
      "lathe",
      "piano-roll",
      "shadow-plan",
      "dead-load",
      "light-cannons",
      "fault-line",
      "cantilever",
      "monument",
      "interchange",
      "oculus",
      "shatter",
      "alla-prima",
      "stencil",
      "drip",
      "palette",
      "cutouts",
      "squeegee",
      "woven",
    ]);
  });
});

describe("needsFineSpectrum", () => {
  it("holds for the kinds that draw the 128-band spectrum", () => {
    expect(VISUALIZER_KINDS.filter(needsFineSpectrum)).toEqual(["terrain", "dot-spectrum"]);
  });
});

describe("normalizeSpectrumLayout", () => {
  it("keeps every known layout", () => {
    for (const layout of SPECTRUM_LAYOUTS) expect(normalizeSpectrumLayout(layout)).toBe(layout);
  });

  it("reads an absent or unknown value as bass-left", () => {
    expect(normalizeSpectrumLayout(undefined)).toBe("bass-left");
    expect(normalizeSpectrumLayout(null)).toBe("bass-left");
    expect(normalizeSpectrumLayout("linear")).toBe("bass-left");
  });
});

describe("coverTileMode", () => {
  const RINGS = "com.example.rings/aurora-rings" as PluginKindId;

  afterEach(() => {
    stand.in = null;
    applyPluginRows([]);
  });

  it("reads a built-in's declaration per place, and show for one that declares none", () => {
    expect(coverTileMode("liquid", "center", true)).toBe("drawn");
    expect(coverTileMode("liquid", "corner", true)).toBe("drawn");
    expect(coverTileMode("dot-cover", "center", true)).toBe("drawn");
    expect(coverTileMode("dot-cover", "corner", true)).toBe("drawn");
    expect(coverTileMode("oscilloscope", "center", true)).toBe("drawn");
    expect(coverTileMode("oscilloscope", "corner", true)).toBe("show");
    expect(coverTileMode("nebula", "center", true)).toBe("show");
    expect(coverTileMode("nebula", "corner", true)).toBe("show");
  });

  it("reads a plugin kind's declaration only while its frame draws", () => {
    applyPluginRows([visRow("com.example.rings", "Rings", [decl()])]);
    expect(coverTileMode(RINGS, "center", true)).toBe("show");
    const installed = pluginVisualizer(RINGS);
    if (!installed) throw new Error("kind not installed");
    stand.in = { ...installed, coverTile: { center: "none", corner: "drawn" } };
    expect(coverTileMode(RINGS, "center", true)).toBe("none");
    expect(coverTileMode(RINGS, "corner", true)).toBe("drawn");
    expect(coverTileMode(RINGS, "center", false)).toBe("show");
    expect(coverTileMode(RINGS, "corner", false)).toBe("show");
  });

  it("shows the cover for Off and for a kind that is not installed", () => {
    expect(coverTileMode("off", "center", true)).toBe("show");
    expect(coverTileMode("com.example.gone/rings" as PluginKindId, "corner", true)).toBe("show");
  });
});

describe("coverTileEdge", () => {
  it("reads a declared edge, and ring for a kind that declares none", () => {
    expect(coverTileEdge("liquid")).toBe("gloss");
    expect(coverTileEdge("dot-cover")).toBe("ring");
    expect(coverTileEdge("nebula")).toBe("ring");
    expect(coverTileEdge("off")).toBe("ring");
  });
});
