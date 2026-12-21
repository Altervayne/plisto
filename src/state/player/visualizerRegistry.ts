/*
 * The visualizer registry: one descriptor per kind, holding what the app needs to know about it without
 * drawing it. Pure data, so the state layer and its tests read it with no UI or GL import; the label,
 * glyph and GL factory live in a second table keyed by the same ids, in the visualizers folder.
 */

// -- State Imports --
import { familyLabel } from "./pluginVisualizers";

// -- Type Imports --
import type { Translate } from "../../i18n";
import type { Dict } from "../../i18n/en";

/** The picker's labelled sections, in order. */
export const GROUP_ORDER = ["classic", "fluid", "cozy", "cyber", "cosmic", "liminal", "clockwork", "analog", "brutalist", "canvas"] as const;

export type VisualizerGroupId = (typeof GROUP_ORDER)[number];

/** Each section's localized name, as an accessor for `t`. */
export const GROUP_LABELS: Record<VisualizerGroupId, (d: Dict) => string> = {
  classic: (d) => d.player.visualizerGroupClassic,
  fluid: (d) => d.player.visualizerGroupFluid,
  cozy: (d) => d.player.visualizerGroupCozy,
  cyber: (d) => d.player.visualizerGroupCyber,
  cosmic: (d) => d.player.visualizerGroupCosmic,
  liminal: (d) => d.player.visualizerGroupLiminal,
  clockwork: (d) => d.player.visualizerGroupClockwork,
  analog: (d) => d.player.visualizerGroupAnalog,
  brutalist: (d) => d.player.visualizerGroupBrutalist,
  canvas: (d) => d.player.visualizerGroupCanvas,
};

/** How a family tends to look: it can flash, or it is calmer. A family not listed carries no mark. */
export type GroupMark = "flash" | "calm";

export const GROUP_TEMPERAMENT: Partial<Record<VisualizerGroupId, GroupMark>> = {
  cozy: "calm",
  cyber: "flash",
  cosmic: "flash",
};

/** The mark a family carries, or null. An id the registry does not name has none. */
export function groupMark(id: string): GroupMark | null {
  if (!Object.prototype.hasOwnProperty.call(GROUP_TEMPERAMENT, id)) return null;
  return GROUP_TEMPERAMENT[id as VisualizerGroupId] ?? null;
}

/** A family's localized name, or a plugin family's plugin name. Any other id reads as itself. */
export function groupLabel(id: string, t: Translate): string {
  if (Object.prototype.hasOwnProperty.call(GROUP_LABELS, id)) return t(GROUP_LABELS[id as VisualizerGroupId]);
  return familyLabel(id) ?? id;
}

/**
 * The CSS blend a kind's layer takes over the stage. The GL renderer composites screen, multiply or
 * normal; Ridge's Canvas 2D layer takes soft-light.
 */
export type BlendMode = "screen" | "multiply" | "normal" | "soft-light";

/** The blends the GL renderer can composite. */
export type GlBlendMode = Exclude<BlendMode, "soft-light">;

/**
 * What the stage does with the cover art while a kind draws: `show` leaves it, `drawn` hands it to the kind,
 * which paints the art into the tile, and `none` hides it.
 */
export type CoverTileMode = "show" | "drawn" | "none";

/**
 * The edge a drawn tile keeps around the kind's art: a plain hairline ring, a glossy rim, or `none`, which drops
 * the cover's shadow too, for a picture that runs on past the tile.
 */
export type CoverTileEdge = "ring" | "gloss" | "none";

/**
 * A kind's tile mode with the cover centered and with the cover in the corner, and the edge of a drawn
 * tile (ring when absent).
 */
export interface CoverTile {
  center: CoverTileMode;
  corner: CoverTileMode;
  edge?: CoverTileEdge;
}

/** A pref a kind reads beyond the shared reactivity. */
export type VisualizerPref = "spectrumLayout";

export interface VisualizerDescriptor {
  id: string;
  group: VisualizerGroupId;
  engine: "gl" | "canvas2d";
  needs: {
    // The 128-band spectrum, which costs the engine a second analysis.
    fine: boolean;
    // The cover's own pixels as a texture.
    cover: boolean;
  };
  // Paints an opaque image across the whole stage, ignoring the Player's mask.
  fillsStage: boolean;
  // Has no light variant: it draws its dark look in either theme.
  darkOnly: boolean;
  blend: { light: BlendMode; dark: BlendMode };
  prefs?: readonly VisualizerPref[];
  // Absent, the kind leaves the cover art shown in both places.
  coverTile?: CoverTile;
}

/** Every kind but Off, in picker and cycle order. */
export const VISUALIZER_DESCRIPTORS = [
  {
    id: "ridge",
    group: "classic",
    engine: "canvas2d",
    needs: { fine: false, cover: false },
    fillsStage: false,
    darkOnly: false,
    blend: { light: "soft-light", dark: "soft-light" },
  },
  {
    id: "terrain",
    group: "classic",
    engine: "gl",
    needs: { fine: true, cover: false },
    fillsStage: false,
    darkOnly: false,
    blend: { light: "multiply", dark: "screen" },
  },
  {
    id: "warp",
    group: "classic",
    engine: "gl",
    needs: { fine: false, cover: false },
    fillsStage: false,
    darkOnly: false,
    blend: { light: "multiply", dark: "screen" },
  },
  {
    id: "nebula",
    group: "classic",
    engine: "gl",
    needs: { fine: false, cover: false },
    fillsStage: false,
    darkOnly: false,
    blend: { light: "multiply", dark: "screen" },
  },
  {
    id: "bloom",
    group: "classic",
    engine: "gl",
    needs: { fine: false, cover: false },
    fillsStage: false,
    darkOnly: false,
    blend: { light: "multiply", dark: "screen" },
  },
  // The line kinds paint their own ground and feather off at the edge of the hero column.
  {
    id: "heartbeat",
    group: "classic",
    engine: "gl",
    needs: { fine: false, cover: false },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "lissajous",
    group: "classic",
    engine: "gl",
    needs: { fine: false, cover: false },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "spirograph",
    group: "classic",
    engine: "gl",
    needs: { fine: false, cover: false },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "pendulum-wave",
    group: "classic",
    engine: "gl",
    needs: { fine: false, cover: false },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "ripple-tank",
    group: "classic",
    engine: "gl",
    needs: { fine: false, cover: false },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "mandala",
    group: "classic",
    engine: "gl",
    needs: { fine: false, cover: false },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "topographic",
    group: "classic",
    engine: "gl",
    needs: { fine: false, cover: false },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "monoliths",
    group: "classic",
    engine: "gl",
    needs: { fine: false, cover: false },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "orbital",
    group: "classic",
    engine: "gl",
    needs: { fine: false, cover: false },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "spectrogram-waterfall",
    group: "classic",
    engine: "gl",
    needs: { fine: false, cover: false },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  // The dot kinds paint their own ink on a light ground, so they composite straight there.
  {
    id: "halftone",
    group: "classic",
    engine: "gl",
    needs: { fine: false, cover: false },
    fillsStage: false,
    darkOnly: false,
    blend: { light: "normal", dark: "screen" },
  },
  {
    id: "dot-spectrum",
    group: "classic",
    engine: "gl",
    needs: { fine: true, cover: false },
    fillsStage: false,
    darkOnly: false,
    blend: { light: "normal", dark: "screen" },
    prefs: ["spectrumLayout"],
  },
  {
    id: "dot-cover",
    group: "classic",
    engine: "gl",
    needs: { fine: false, cover: true },
    fillsStage: false,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
    coverTile: { center: "drawn", corner: "drawn" },
  },
  {
    id: "voxel-drop",
    group: "classic",
    engine: "gl",
    needs: { fine: false, cover: true },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "cymatics",
    group: "classic",
    engine: "gl",
    needs: { fine: false, cover: true },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "phyllotaxis",
    group: "classic",
    engine: "gl",
    needs: { fine: false, cover: false },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "falling-sand",
    group: "classic",
    engine: "gl",
    needs: { fine: false, cover: false },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "life",
    group: "classic",
    engine: "gl",
    needs: { fine: false, cover: false },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "marquee",
    group: "classic",
    engine: "gl",
    needs: { fine: false, cover: false },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "cover-kaleidoscope",
    group: "classic",
    engine: "gl",
    needs: { fine: false, cover: true },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
    coverTile: { center: "drawn", corner: "drawn" },
  },
  {
    id: "cover-relief",
    group: "classic",
    engine: "gl",
    needs: { fine: false, cover: true },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
    coverTile: { center: "drawn", corner: "drawn" },
  },
  {
    id: "mosaic",
    group: "classic",
    engine: "gl",
    needs: { fine: false, cover: true },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
    coverTile: { center: "drawn", corner: "drawn", edge: "none" },
  },
  {
    id: "liquid",
    group: "fluid",
    engine: "gl",
    needs: { fine: false, cover: true },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
    coverTile: { center: "drawn", corner: "drawn", edge: "gloss" },
  },
  {
    id: "ink",
    group: "fluid",
    engine: "gl",
    needs: { fine: false, cover: true },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "mercury",
    group: "fluid",
    engine: "gl",
    needs: { fine: false, cover: true },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "silk",
    group: "fluid",
    engine: "gl",
    needs: { fine: false, cover: false },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "pond",
    group: "fluid",
    engine: "gl",
    needs: { fine: false, cover: true },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "slit-scan",
    group: "fluid",
    engine: "gl",
    needs: { fine: false, cover: true },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
    coverTile: { center: "drawn", corner: "drawn" },
  },
  // The cozy kinds are whole-stage scenes built around the cover's pixels.
  {
    id: "glass",
    group: "cozy",
    engine: "gl",
    needs: { fine: false, cover: true },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "train",
    group: "cozy",
    engine: "gl",
    needs: { fine: false, cover: true },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "record",
    group: "cozy",
    engine: "gl",
    needs: { fine: false, cover: true },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "snowfall",
    group: "cozy",
    engine: "gl",
    needs: { fine: false, cover: true },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "latte",
    group: "cozy",
    engine: "gl",
    needs: { fine: false, cover: true },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "fireflies",
    group: "cozy",
    engine: "gl",
    needs: { fine: false, cover: true },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "window",
    group: "cozy",
    engine: "gl",
    needs: { fine: false, cover: true },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "lake",
    group: "cozy",
    engine: "gl",
    needs: { fine: false, cover: true },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  // The cyber kinds are whole-stage scenes. All but Neon Highway draw the cover's pixels into the picture.
  {
    id: "neon-highway",
    group: "cyber",
    engine: "gl",
    needs: { fine: false, cover: false },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "server-room",
    group: "cyber",
    engine: "gl",
    needs: { fine: false, cover: true },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "circuit-board",
    group: "cyber",
    engine: "gl",
    needs: { fine: false, cover: true },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "oscilloscope",
    group: "cyber",
    engine: "gl",
    needs: { fine: false, cover: true },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
    // The label is its own cover, stuck on the glass; in a corner the glass has none and the tile shows.
    coverTile: { center: "drawn", corner: "show" },
  },
  {
    id: "hologram",
    group: "cyber",
    engine: "gl",
    needs: { fine: false, cover: true },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "pixel-sort",
    group: "cyber",
    engine: "gl",
    needs: { fine: false, cover: true },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
    coverTile: { center: "drawn", corner: "drawn" },
  },
  // The cosmic kinds are dark-only whole-stage scenes: in the light theme they draw their dark look.
  {
    id: "gravitational-waves",
    group: "cosmic",
    engine: "gl",
    needs: { fine: false, cover: true },
    fillsStage: true,
    darkOnly: true,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "ringed-planet",
    group: "cosmic",
    engine: "gl",
    needs: { fine: false, cover: true },
    fillsStage: true,
    darkOnly: true,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "station",
    group: "cosmic",
    engine: "gl",
    needs: { fine: false, cover: true },
    fillsStage: true,
    darkOnly: true,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "solar-flare",
    group: "cosmic",
    engine: "gl",
    needs: { fine: false, cover: false },
    fillsStage: true,
    darkOnly: true,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "event-horizon",
    group: "cosmic",
    engine: "gl",
    needs: { fine: false, cover: false },
    fillsStage: true,
    darkOnly: true,
    blend: { light: "normal", dark: "normal" },
  },
  // The liminal kinds are whole-stage impossible places, lit by the cover palette in both themes.
  {
    id: "endless-stair",
    group: "liminal",
    engine: "gl",
    needs: { fine: false, cover: false },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "three-gravities",
    group: "liminal",
    engine: "gl",
    needs: { fine: false, cover: false },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "doorway",
    group: "liminal",
    engine: "gl",
    needs: { fine: false, cover: true },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "metamorphosis",
    group: "liminal",
    engine: "gl",
    needs: { fine: false, cover: false },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "perpetual-aqueduct",
    group: "liminal",
    engine: "gl",
    needs: { fine: false, cover: false },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "droste-cover",
    group: "liminal",
    engine: "gl",
    needs: { fine: false, cover: true },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
    coverTile: { center: "drawn", corner: "drawn", edge: "none" },
  },
  // The clockwork kinds are whole-stage mechanisms in brass and enamel, in both themes.
  {
    id: "gear-train",
    group: "clockwork",
    engine: "gl",
    needs: { fine: false, cover: false },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "tourbillon",
    group: "clockwork",
    engine: "gl",
    needs: { fine: false, cover: true },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "music-box",
    group: "clockwork",
    engine: "gl",
    needs: { fine: false, cover: false },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "orrery",
    group: "clockwork",
    engine: "gl",
    needs: { fine: false, cover: true },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "rattrapante",
    group: "clockwork",
    engine: "gl",
    needs: { fine: false, cover: false },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  // The analog kinds are working equipment drawn as one device: ballistic instruments, a mechanism that moves on the beat, no flashing.
  {
    id: "spill",
    group: "analog",
    engine: "gl",
    needs: { fine: false, cover: true },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "vu-meter",
    group: "analog",
    engine: "gl",
    needs: { fine: false, cover: true },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "desk",
    group: "analog",
    engine: "gl",
    needs: { fine: false, cover: false },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "nixie",
    group: "analog",
    engine: "gl",
    needs: { fine: false, cover: false },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "spring-reverb",
    group: "analog",
    engine: "gl",
    needs: { fine: false, cover: true },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "chart-recorder",
    group: "analog",
    engine: "gl",
    needs: { fine: false, cover: false },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "lathe",
    group: "analog",
    engine: "gl",
    needs: { fine: false, cover: false },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "piano-roll",
    group: "analog",
    engine: "gl",
    needs: { fine: false, cover: true },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  // The brutalist kinds are cast concrete under one light; the beat lands as weight, never as light.
  {
    id: "shadow-plan",
    group: "brutalist",
    engine: "gl",
    needs: { fine: false, cover: false },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "dead-load",
    group: "brutalist",
    engine: "gl",
    needs: { fine: false, cover: false },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "light-cannons",
    group: "brutalist",
    engine: "gl",
    needs: { fine: false, cover: false },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "fault-line",
    group: "brutalist",
    engine: "gl",
    needs: { fine: false, cover: false },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "cantilever",
    group: "brutalist",
    engine: "gl",
    needs: { fine: false, cover: false },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "monument",
    group: "brutalist",
    engine: "gl",
    needs: { fine: false, cover: false },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "interchange",
    group: "brutalist",
    engine: "gl",
    needs: { fine: false, cover: false },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "oculus",
    group: "brutalist",
    engine: "gl",
    needs: { fine: false, cover: false },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "shatter",
    group: "brutalist",
    engine: "gl",
    needs: { fine: false, cover: true },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
    coverTile: { center: "drawn", corner: "drawn" },
  },
  // The canvas kinds lay paint that stays; a beat lays one mark, never a flash.
  {
    id: "alla-prima",
    group: "canvas",
    engine: "gl",
    needs: { fine: false, cover: true },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "stencil",
    group: "canvas",
    engine: "gl",
    needs: { fine: false, cover: true },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "drip",
    group: "canvas",
    engine: "gl",
    needs: { fine: false, cover: false },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "palette",
    group: "canvas",
    engine: "gl",
    needs: { fine: false, cover: false },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "cutouts",
    group: "canvas",
    engine: "gl",
    needs: { fine: false, cover: false },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "squeegee",
    group: "canvas",
    engine: "gl",
    needs: { fine: false, cover: false },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
  },
  {
    id: "woven",
    group: "canvas",
    engine: "gl",
    needs: { fine: false, cover: true },
    fillsStage: true,
    darkOnly: false,
    blend: { light: "normal", dark: "normal" },
    coverTile: { center: "drawn", corner: "drawn" },
  },
] as const satisfies readonly VisualizerDescriptor[];

/** A kind the registry describes: every kind but Off. */
export type VisualizerId = (typeof VISUALIZER_DESCRIPTORS)[number]["id"];

/** The kinds drawn by the WebGL2 renderer. */
export type GlVisualizerId = Extract<(typeof VISUALIZER_DESCRIPTORS)[number], { engine: "gl" }>["id"];

const BY_ID = Object.fromEntries(VISUALIZER_DESCRIPTORS.map((d) => [d.id, d])) as Record<
  VisualizerId,
  VisualizerDescriptor
>;

export function descriptorOf(kind: VisualizerId): VisualizerDescriptor {
  return BY_ID[kind];
}

/** Whether a stored string names a kind, Off included. */
export function isVisualizerKind(raw: string | null | undefined): raw is VisualizerId | "off" {
  return raw === "off" || VISUALIZER_DESCRIPTORS.some((d) => d.id === raw);
}

/** The blend a kind's layer takes in a theme. A GL kind resolves to one the renderer composites. */
export function blendFor(kind: GlVisualizerId, light: boolean): GlBlendMode;
export function blendFor(kind: VisualizerId, light: boolean): BlendMode;
export function blendFor(kind: VisualizerId, light: boolean): BlendMode {
  const { blend } = descriptorOf(kind);
  return light ? blend.light : blend.dark;
}
