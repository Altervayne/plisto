/*
 * The visualizer choice: the persisted kinds, their registry order, the kind a
 * surface actually draws once its fallbacks apply, the reactivity level and the dot spectrum's layout.
 * Pure, so the pref reads, the cycle and the fallback are tested apart from the renderer.
 */

// -- State Imports --
import { isPluginKindId, pluginVisualizer, type PluginKindId } from "./pluginVisualizers";
import {
  GROUP_ORDER,
  VISUALIZER_DESCRIPTORS,
  descriptorOf,
  isVisualizerKind,
  type CoverTileEdge,
  type CoverTileMode,
  type GlVisualizerId,
  type VisualizerDescriptor,
  type VisualizerGroupId,
  type VisualizerId,
} from "./visualizerRegistry";

// -- Type Imports --
import type { VisCoverPlace } from "../../visRuntime/protocol";

export type { CoverTileEdge, CoverTileMode, VisualizerGroupId };

/**
 * The picker's labelled sections, in order. This is the one source of the visualizer order: the picker
 * renders it and the catalog's V cycle walks it, so they cannot drift. Ridge is the default.
 */
export const VISUALIZER_GROUPS: readonly { id: VisualizerGroupId; kinds: readonly VisualizerId[] }[] =
  GROUP_ORDER.map((id) => ({
    id,
    kinds: VISUALIZER_DESCRIPTORS.filter((d) => d.group === id).map((d) => d.id),
  }));

/** A kind the registry knows, or Off. Off draws nothing; it closes the order after the sections and carries no label. */
export type BuiltinKind = VisualizerId | "off";

/** Any kind a pick can name: a built-in, Off, or a plugin kind, which resolves through the plugin table. */
export type VisualizerKind = BuiltinKind | PluginKindId;

/** Every built-in visualizer in registry order, offered or not. A surface that lists kinds reads the catalog instead. */
export const VISUALIZER_KINDS: readonly BuiltinKind[] = [
  ...VISUALIZER_GROUPS.flatMap((group): BuiltinKind[] => [...group.kinds]),
  "off",
];

/** The kinds drawn by the WebGL2 renderer; Ridge stays on Canvas 2D and Off draws nothing. */
export type GlKind = GlVisualizerId;

export const DEFAULT_VISUALIZER: VisualizerKind = "ridge";

/**
 * Reads a stored pref value as a kind. A well-formed plugin kind id is kept whether or not its plugin is
 * installed; anything else absent or unknown reads Ridge.
 */
export function normalizeVisualizerKind(raw: string | null | undefined): VisualizerKind {
  if (isVisualizerKind(raw) || isPluginKindId(raw)) return raw;
  return DEFAULT_VISUALIZER;
}

/** Whether a string names a kind Plisto can resolve now: a built-in, Off, or an installed plugin kind. */
export function isKnownKind(raw: string | null | undefined): raw is VisualizerKind {
  return isVisualizerKind(raw) || (raw != null && pluginVisualizer(raw) !== undefined);
}

/** Built-in kinds only: a plugin kind draws in its own frame, never through this renderer. */
export function isGlKind(kind: VisualizerKind): kind is GlKind {
  return kind !== "off" && isVisualizerKind(kind) && descriptorOf(kind).engine === "gl";
}

type Traits = Pick<VisualizerDescriptor, "needs" | "fillsStage" | "darkOnly" | "coverTile">;

/** The registry's traits for a built-in, the plugin table's for an installed plugin kind, else null. */
function traitsOf(kind: VisualizerKind): Traits | null {
  if (kind === "off") return null;
  return isVisualizerKind(kind) ? descriptorOf(kind) : pluginVisualizer(kind) ?? null;
}

/** Whether a kind draws from the 128-band spectrum, which costs the engine a second analysis. */
export function needsFineSpectrum(kind: VisualizerKind): boolean {
  return traitsOf(kind)?.needs.fine ?? false;
}

/** Whether a kind draws the cover's own pixels, so it needs them on hand as a texture. */
export function needsCoverPixels(kind: VisualizerKind): boolean {
  return traitsOf(kind)?.needs.cover ?? false;
}

/**
 * What the stage does with the cover art at `place` while `kind` is shown. A kind that is not `drawing` yet,
 * such as a plugin frame still loading, leaves the art shown.
 */
export function coverTileMode(kind: VisualizerKind, place: VisCoverPlace, drawing: boolean): CoverTileMode {
  if (!drawing) return "show";
  return traitsOf(kind)?.coverTile?.[place] ?? "show";
}

/** The edge a kind's drawn tile keeps around its art. */
export function coverTileEdge(kind: VisualizerKind): CoverTileEdge {
  return traitsOf(kind)?.coverTile?.edge ?? "ring";
}

/** Whether a kind paints an opaque image across the whole stage, so the Player's queue needs a backing. */
export function fillsStage(kind: VisualizerKind): boolean {
  return traitsOf(kind)?.fillsStage ?? false;
}

/** Whether a kind has no light variant and draws its dark look in either theme. */
export function isDarkOnly(kind: VisualizerKind): boolean {
  return traitsOf(kind)?.darkOnly ?? false;
}

/** Whether a scene draws its light look: the theme is light and the scene has a light variant. */
export function lightLook(darkOnly: boolean, light: boolean): boolean {
  return light && !darkOnly;
}

/** Whether a kind draws its light look in a theme. */
export function sceneLight(kind: VisualizerKind, light: boolean): boolean {
  return lightLook(isDarkOnly(kind), light);
}

/** Whether the shown kind or its scene light differs from what was last measured, so it is measured again. */
export function sceneChanged(
  measuredKind: VisualizerKind,
  measuredLight: boolean,
  kind: VisualizerKind,
  light: boolean,
): boolean {
  return kind !== measuredKind || sceneLight(kind, light) !== measuredLight;
}

/** What a surface can draw right now. */
export interface VisualizerSupport {
  // The WebGL2 renderer failed for the picked kind: no context, a lost context, or a shader error.
  glFailed: boolean;
  // The cover's pixels are on hand as a texture source.
  coverPixels: boolean;
}

/**
 * The kind a surface draws for a pick: a WebGL kind falls back to Ridge when the renderer failed, and a
 * kind that draws the cover's pixels falls back to Ridge without them, as it has no art to draw.
 */
export function effectiveVisualizerKind(
  picked: VisualizerKind,
  support: VisualizerSupport,
): VisualizerKind {
  if (!isGlKind(picked)) return picked;
  if (support.glFailed) return "ridge";
  if (needsCoverPixels(picked) && !support.coverPixels) return "ridge";
  return picked;
}

/** How hard the visualizers move with the music. Calm keeps only the slow eased motion. */
export const REACTIVITY_LEVELS = ["calm", "balanced", "lively"] as const;

export type Reactivity = (typeof REACTIVITY_LEVELS)[number];

export const DEFAULT_REACTIVITY: Reactivity = "balanced";

/** Reads a stored pref value as a reactivity level. Anything absent or unknown reads Balanced. */
export function normalizeReactivity(raw: string | null | undefined): Reactivity {
  return (REACTIVITY_LEVELS as readonly string[]).includes(raw ?? "") ? (raw as Reactivity) : DEFAULT_REACTIVITY;
}

/** How the dot spectrum lays out its columns: bass at the left, or bass in the centre mirrored outward. */
export const SPECTRUM_LAYOUTS = ["bass-left", "mirrored"] as const;

export type SpectrumLayout = (typeof SPECTRUM_LAYOUTS)[number];

export const DEFAULT_SPECTRUM_LAYOUT: SpectrumLayout = "bass-left";

/** Reads a stored pref value as a spectrum layout. Anything absent or unknown reads bass-left. */
export function normalizeSpectrumLayout(raw: string | null | undefined): SpectrumLayout {
  return (SPECTRUM_LAYOUTS as readonly string[]).includes(raw ?? "") ? (raw as SpectrumLayout) : DEFAULT_SPECTRUM_LAYOUT;
}
