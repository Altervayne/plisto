/*
 * The page side of a plugin frame's context: the stage geometry and the stage colors. The built-in WebGL
 * surface measures through the same function, so a plugin kind draws around the same cover, mask and text.
 */

// -- Framework Imports --
import type { RefObject } from "react";

// -- State Imports --
import { coverGlideAt } from "../../../../state/player/coverGlide";
import { sceneLight, type CoverTileMode, type Reactivity } from "../../../../state/player/visualizerKind";
import type { KindValues } from "../../../../state/player/pluginVis/kindSettings";
import type { PluginVisualizerDescriptor } from "../../../../state/player/pluginVisualizers";

// -- Utils Imports --
import { isDarkTheme } from "../../../../theme";

// -- Local Imports --
import { wordsBox, type ClientBox } from "./wordsBox";

// -- Type Imports --
import type {
  VisColors,
  VisContext,
  VisControl,
  VisControlRole,
  VisCoverPlace,
  VisLayout,
  VisRect,
  VisRgb,
  VisWords,
} from "../../../../visRuntime/protocol";

/** The stage elements a frame draws around. */
export interface StageRefs {
  coverRef: RefObject<HTMLElement | null>;
  /** The visible cover tile wherever the stage shows it; absent, a real cover on `coverRef` is the tile. */
  tileRef?: RefObject<HTMLElement | null>;
  maskRef?: RefObject<HTMLElement | null>;
  floorRef?: RefObject<HTMLElement | null>;
  hushRefs?: readonly RefObject<HTMLElement | null>[];
  /** Fixed-size boxes whose own rect is the hush, whatever words they hold. */
  hushBoxRefs?: readonly RefObject<HTMLElement | null>[];
  /** The control groups by role, each measured from its own element. A stable object. */
  controlRefs?: ControlRefs;
}

/** The elements of a stage's control groups; an element not in the page drops its group. */
export type ControlRefs = Partial<Record<VisControlRole, RefObject<HTMLElement | null>>>;

// The order the groups are listed in, whatever the order of the refs.
const CONTROL_ROLES: readonly VisControlRole[] = ["seek", "transport", "leading", "trailing", "upNext"];

/** What a stage reads its context from, beyond its own slot. */
export interface StageInputs extends StageRefs {
  ambient: boolean;
  place: VisCoverPlace;
  palette: Float32Array;
  pixels: ImageBitmap | null;
  reactivity: Reactivity;
  // The words of what plays, which reach only a kind that declares `needs.words`.
  words: VisWords | null;
}

// What a slot not yet in the page measures as.
const NO_LAYOUT: VisLayout = {
  width: 0,
  height: 0,
  cover: [0, 0, 1, 1],
  radius: 0,
  coverShown: false,
  place: "center",
  tile: null,
  mask: null,
  floor: null,
  hush: [],
  controls: [],
};
const NO_COLORS: VisColors = { ground: [0, 0, 0], backing: [0, 0, 0], ink: [1, 1, 1] };

/** Reads a color token as sRGB in 0..1, through the element's own computed color. */
function tokenRgb(el: HTMLElement, token: string): VisRgb {
  el.style.color = `var(${token})`;
  const m = getComputedStyle(el).color.match(/[\d.]+/g);
  return m && m.length >= 3 ? [Number(m[0]) / 255, Number(m[1]) / 255, Number(m[2]) / 255] : [0, 0, 0];
}

/**
 * Whether `el` is a real cover tile. A stage that shows no tile where the scenes frame themselves hands over an
 * invisible anchor marked `data-cover-anchor`, which reads as no cover shown.
 */
function isCoverShown(el: HTMLElement | null): boolean {
  return el != null && !el.hasAttribute("data-cover-anchor");
}

/** The visible cover tile: the tile ref's element, else a real cover on `coverRef`, else none. */
export function tileElement(refs: StageRefs): HTMLElement | null {
  const cover = refs.coverRef.current;
  return refs.tileRef?.current ?? (isCoverShown(cover) ? cover : null);
}

/**
 * The stage geometry relative to `slot`, which fills the stage, with the cover at `place`. `mode` is the
 * drawing kind's tile mode there: the art counts as shown on the cover rect only when the kind leaves it be.
 */
export function measureLayout(
  slot: HTMLElement,
  refs: StageRefs,
  place: VisCoverPlace,
  mode: CoverTileMode,
): VisLayout {
  const stage = slot.getBoundingClientRect();
  const toStage = (b: ClientBox): VisRect => [b.left - stage.left, b.top - stage.top, b.width, b.height];
  const rel = (el: HTMLElement): VisRect => toStage(el.getBoundingClientRect());
  const cover = refs.coverRef.current;
  const tile = tileElement(refs);
  // A cover-position move glides the frame between its resting rects; the tile is always read as drawn.
  const glide = coverGlideAt(refs.coverRef, performance.now());
  const mask = refs.maskRef?.current ?? null;
  const floor = refs.floorRef?.current ?? null;
  // A text block's box can span its column, so the hush takes the extent of the words inside it.
  const hush: VisRect[] = [];
  for (const ref of refs.hushRefs ?? []) {
    const el = ref.current;
    const box = el ? wordsBox(el) : null;
    if (box && box.width > 0 && box.height > 0) hush.push(toStage(box));
  }
  // A box hushes by its own rect, so the softening never follows the length of its words.
  for (const ref of refs.hushBoxRefs ?? []) {
    const el = ref.current;
    if (!el) continue;
    const box = el.getBoundingClientRect();
    if (box.width > 0 && box.height > 0) hush.push(toStage(box));
  }
  // A group inside chrome marked `data-faded` is faded out with it.
  const controls: VisControl[] = [];
  for (const role of CONTROL_ROLES) {
    const el = refs.controlRefs?.[role]?.current;
    if (!el) continue;
    const box = el.getBoundingClientRect();
    if (box.width > 0 && box.height > 0) {
      controls.push({ role, rect: toStage(box), shown: el.closest("[data-faded]") == null });
    }
  }
  return {
    width: stage.width,
    height: stage.height,
    cover: glide
      ? [glide[0] - stage.left, glide[1] - stage.top, glide[2], glide[3]]
      : cover
        ? rel(cover)
        : [stage.width / 2, stage.height / 2, 1, 1],
    radius: cover ? parseFloat(getComputedStyle(cover).borderTopLeftRadius) || 0 : 0,
    coverShown: isCoverShown(cover) && mode === "show",
    place,
    tile: tile ? rel(tile) : null,
    mask: mask ? rel(mask) : null,
    floor: floor ? rel(floor)[1] : null,
    hush,
    controls,
  };
}

/**
 * A comparable key of the hush rects, the tile, the place and the control groups, so a still can tell when
 * any of them moved, came, went or faded.
 */
export function layoutSignature(layout: VisLayout): string {
  const hush = layout.hush.map((rect) => rect.join(",")).join("|");
  const controls = layout.controls.map((c) => `${c.role}:${c.rect.join(",")}:${c.shown ? 1 : 0}`).join("|");
  return `${layout.place};${layout.tile?.join(",") ?? ""};${hush};${controls}`;
}

/** The stage colors for a scene that draws `light`, on the ambient ground or the Player's. */
export function stageColors(slot: HTMLElement, light: boolean, ambient: boolean): VisColors {
  const colors = {
    ground: tokenRgb(slot, ambient ? "--bg" : "--surface"),
    backing: tokenRgb(slot, light ? "--surface-2" : "--sunken"),
    ink: tokenRgb(slot, "--ink"),
  };
  slot.style.color = "";
  return colors;
}

/** The context of a kind on the stage now; `slot` is null before it is in the page. */
export function readStageContext(
  slot: HTMLElement | null,
  inputs: StageInputs,
  descriptor: PluginVisualizerDescriptor,
  settings: KindValues,
  reducedMotion: boolean,
): VisContext {
  const light = sceneLight(descriptor.id, !isDarkTheme());
  return {
    layout: slot ? measureLayout(slot, inputs, inputs.place, descriptor.coverTile[inputs.place]) : NO_LAYOUT,
    palette: inputs.palette,
    cover: descriptor.needs.cover ? inputs.pixels : null,
    colors: slot ? stageColors(slot, light, inputs.ambient) : NO_COLORS,
    light,
    reactivity: inputs.reactivity,
    ambient: inputs.ambient,
    reducedMotion,
    settings,
    words: descriptor.needs.words ? inputs.words : null,
  };
}
