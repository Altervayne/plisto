/*
 * The Home bento's box catalog: the pure table of which boxes exist, their default size, the picker
 * section they sit in, the layouts they offer, and which app modes seed them onto the landing.
 * Framework-free so the grid and the tests read one source. The app mode only chooses the default set;
 * the grid places whatever the seed hands it. Adding a box is one entry here plus its component in the
 * registry - the grid never changes.
 */

// -- Unit Imports --
import { parseSpinConfig } from "./spin/spinKinds";
import { parseSpotlightConfig } from "./spotlight/spotlightTarget";
import { boxSeason } from "../../state/year/inviteMachine";

// -- Type Imports --
import type { AppMode } from "../../state/player/store";

/** Every box the landing can show. */
export type BoxType =
  | "missingCovers"
  | "unsortedStat"
  | "unsortedPreview"
  | "recentlyPlayed"
  | "mostPlayed"
  | "rediscover"
  | "recentlyAdded"
  | "missingMetadata"
  | "lyricsMissing"
  | "playNext"
  | "moreFromArtist"
  | "favourites"
  | "pinned"
  | "spin"
  | "spotlight"
  | "yearReview"
  | "onThisDay";

/** A box footprint on the grid, as cols x rows. 1x2 and 1x3 are deliberately unauthorized. */
export type BoxSize = "1x1" | "2x1" | "3x1" | "2x2" | "3x2" | "2x3" | "3x3";

/** The footprints a box may take, widths-first so a resize tie breaks toward the wider one. */
const AUTHORIZED: readonly BoxSize[] = ["1x1", "2x1", "3x1", "2x2", "3x2", "2x3", "3x3"];

/** Each size's column and row span, read off the "COLxROW" code so the table cannot drift from the names. */
export const SIZE_SPAN: Record<BoxSize, { cols: number; rows: number }> = Object.fromEntries(
  AUTHORIZED.map((s) => [s, { cols: +s[0], rows: +s[2] }]),
) as Record<BoxSize, { cols: number; rows: number }>;

/** The three ways a list box draws its items. */
export type LayoutKind = "feature" | "cards" | "list";

/** Every layout, in the order the switch shows them. */
export const LAYOUT_KINDS: readonly LayoutKind[] = ["feature", "cards", "list"];

/** The footprint a box takes when switched to a layout: the least that shows Feature's lead, Cards wide,
 *  List tall. Snapped to the box's own sizes on switch. */
export const LAYOUT_FIT: Record<LayoutKind, BoxSize> = { feature: "2x2", cards: "3x1", list: "2x3" };

/** The picker section a box is listed under. */
export type BoxSection = "listening" | "library" | "yours" | "organizer";

/** A box's per-instance settings, saved with it in the layout. Each type reads its own shape. */
export type BoxConfig = Readonly<Record<string, unknown>>;

/** The base landing modes a box seeds. The `both` landing is never stored: it is the union of these two. */
type BaseMode = Exclude<AppMode, "both">;

/** A box's fixed default: its footprint, the sizes a resize may snap to, and the modes it seeds. */
export interface BoxSpec {
  size: BoxSize;
  allowedSizes: readonly BoxSize[];
  modes: readonly BaseMode[];
  /** The modes whose picker offers it. Absent reads as `modes`; a box may be offered where it never seeds. */
  pickerModes?: readonly BaseMode[];
  section: BoxSection;
  /** Placed any number of times, each instance under its own `<type>:<suffix>` id. */
  multi?: boolean;
  /** Whether a mode's seed places it. Absent reads as true. */
  seeds?: boolean;
  /** Whether the picker lists it on a date. Absent reads as always. Placed boxes are unaffected. */
  offered?: (now: Date) => boolean;
  /** The layouts it offers; absent means one fixed look. Without a saved layout it draws its default. */
  layouts?: readonly LayoutKind[];
  /** Reads a stored config: the config to keep, undefined to keep none, null to drop the box. */
  parseConfig?: (raw: unknown) => BoxConfig | null | undefined;
}

/** The placed box order, walked to build a mode's default seed. */
export const BOX_ORDER: readonly BoxType[] = [
  "lyricsMissing",
  "spin",
  "missingCovers",
  "unsortedStat",
  "unsortedPreview",
  "recentlyPlayed",
  "mostPlayed",
  "missingMetadata",
  "playNext",
  "rediscover",
  "moreFromArtist",
  "favourites",
];

/** The picker's row order within each section, apart from the seed order. */
export const PICKER_ORDER: readonly BoxType[] = [
  "yearReview",
  "playNext",
  "recentlyPlayed",
  "mostPlayed",
  "rediscover",
  "onThisDay",
  "spin",
  "moreFromArtist",
  "recentlyAdded",
  "favourites",
  "lyricsMissing",
  "missingCovers",
  "unsortedStat",
  "unsortedPreview",
  "missingMetadata",
  "pinned",
  "spotlight",
];

/** The footprints every list box may take. */
export const LIST_SIZES: readonly BoxSize[] = ["2x1", "3x1", "2x2", "3x2", "2x3", "3x3"];

/** Each box's size, resize range, section, layouts, and mode membership. The single point to extend to add a box. */
export const BOX_CATALOG: Record<BoxType, BoxSpec> = {
  missingCovers: { size: "1x1", allowedSizes: ["1x1"], modes: ["organizer"], section: "organizer" },
  unsortedStat: { size: "1x1", allowedSizes: ["1x1"], modes: ["organizer"], section: "organizer" },
  unsortedPreview: {
    size: "2x1",
    allowedSizes: LIST_SIZES,
    modes: ["organizer"],
    section: "organizer",
    layouts: LAYOUT_KINDS,
  },
  recentlyPlayed: {
    size: "2x1",
    allowedSizes: LIST_SIZES,
    modes: ["player"],
    section: "listening",
    layouts: LAYOUT_KINDS,
  },
  mostPlayed: {
    size: "2x1",
    allowedSizes: LIST_SIZES,
    modes: ["player"],
    section: "listening",
    layouts: LAYOUT_KINDS,
  },
  missingMetadata: { size: "1x1", allowedSizes: ["1x1"], modes: ["organizer"], section: "organizer" },
  lyricsMissing: { size: "1x1", allowedSizes: ["1x1"], modes: ["organizer"], section: "organizer" },
  playNext: { size: "2x1", allowedSizes: ["2x1"], modes: ["player"], section: "listening" },
  moreFromArtist: {
    size: "2x1",
    allowedSizes: LIST_SIZES,
    modes: ["player"],
    section: "listening",
    layouts: LAYOUT_KINDS,
  },
  // Loved tracks gone quiet; it seeds Player and needs play history, so Organizer never offers it.
  rediscover: {
    size: "2x1",
    allowedSizes: LIST_SIZES,
    modes: ["player"],
    section: "listening",
    layouts: LAYOUT_KINDS,
  },
  // Read off the library alone, so both modes offer it; it joins a landing only through the picker.
  recentlyAdded: {
    size: "2x1",
    allowedSizes: LIST_SIZES,
    modes: ["player", "organizer"],
    section: "library",
    seeds: false,
    layouts: LAYOUT_KINDS,
  },
  favourites: {
    size: "2x1",
    allowedSizes: LIST_SIZES,
    modes: ["player"],
    pickerModes: ["player", "organizer"],
    section: "library",
    layouts: LAYOUT_KINDS,
  },
  // The user's own box: any number, each named by its table row, never seeded onto a landing.
  pinned: {
    size: "2x1",
    allowedSizes: LIST_SIZES,
    modes: ["player", "organizer"],
    section: "yours",
    multi: true,
    seeds: false,
    layouts: LAYOUT_KINDS,
  },
  // One fixed look: the shelf needs two rows, and a third column shows more of it. Its config is the
  // kinds that take part.
  spin: {
    size: "2x2",
    allowedSizes: ["2x2", "3x2"],
    modes: ["player"],
    section: "listening",
    parseConfig: parseSpinConfig,
  },
  // A live view of one playlist or album: any number, never seeded, one fixed look. Its config names the
  // target, so an entry without one is dropped.
  spotlight: {
    size: "2x2",
    allowedSizes: ["2x1", "2x2", "3x2"],
    modes: ["player", "organizer"],
    section: "yours",
    multi: true,
    seeds: false,
    parseConfig: parseSpotlightConfig,
  },
  // The year look-back in season: the sleeve and its headline. Never seeded; the picker lists it from 1
  // December to 31 January and while Year in Plisto is on.
  yearReview: {
    size: "2x2",
    allowedSizes: ["2x2", "3x2"],
    modes: ["player"],
    section: "listening",
    seeds: false,
    offered: boxSeason,
  },
  // What was played, or filed, on this date a year ago. Needs a play log a year old to show anything.
  onThisDay: {
    size: "2x1",
    allowedSizes: ["2x1", "2x2"],
    modes: ["player"],
    section: "listening",
    seeds: false,
  },
};

/**
 * A placed box: its instance id, type, footprint, and the optional layout and config it was given. A
 * single-instance type's id is the type itself; a multi type's id carries the type as its prefix, so an
 * id never collides with a type name.
 */
export interface BoxSeed {
  id: string;
  type: BoxType;
  size: BoxSize;
  layout?: LayoutKind;
  config?: BoxConfig;
}

/** Whether a box seeds a landing. The both landing is the union of the base modes, so a box shows there
 *  when it seeds either organizer or player. */
export function boxInMode(type: BoxType, mode: AppMode): boolean {
  const { modes } = BOX_CATALOG[type];
  return mode === "both" ? modes.length > 0 : modes.includes(mode);
}

/** Whether a mode's picker offers a box. Both offers the union, like the seed. */
export function boxOffered(type: BoxType, mode: AppMode): boolean {
  const spec = BOX_CATALOG[type];
  const modes = spec.pickerModes ?? spec.modes;
  return mode === "both" ? modes.length > 0 : modes.includes(mode);
}

/**
 * Whether the picker lists a box: its mode and date rules hold, and the year look-back is on for the box
 * that belongs to it.
 */
export function boxListed(type: BoxType, mode: AppMode, now: Date, yearOn: boolean): boolean {
  if (type === "yearReview" && !yearOn) return false;
  if (BOX_CATALOG[type].offered?.(now) === false) return false;
  return boxOffered(type, mode);
}

/** The layout Home draws: the year box leaves it while the look-back is off. The saved layout keeps it. */
export function visibleLayout(layout: readonly BoxSeed[], yearOn: boolean): BoxSeed[] {
  return yearOn ? [...layout] : layout.filter((box) => box.type !== "yearReview");
}

/** The picker sections in the order a mode lists them: Organizer leads its own mode, where Listening has
 *  nothing to offer. A section with no box in the mode is skipped by the reader. */
export function sectionOrder(mode: AppMode): readonly BoxSection[] {
  return mode === "organizer"
    ? ["organizer", "library", "yours"]
    : ["listening", "library", "yours", "organizer"];
}

/** The default layout for a mode: the catalog boxes it seeds, in placement order, at their sizes. */
export function seedLayout(mode: AppMode): BoxSeed[] {
  return BOX_ORDER.filter((type) => BOX_CATALOG[type].seeds !== false && boxInMode(type, mode)).map(
    (type) => ({ id: type, type, size: BOX_CATALOG[type].size }),
  );
}
