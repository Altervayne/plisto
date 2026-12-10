/*
 * What the year image holds: the items it can carry in the story's order, the three layouts and how many
 * items each takes, the shape and the look, and the choices remembered from the last save. Pure, so the
 * chip rules and the stored shape are tested without a sheet.
 */

// -- Local Imports --
import {
  MIN_KARAOKE_PLAYS,
  MIN_NIGHT_SECS,
  MIN_REPEAT_PLAYS,
  MIN_TOP_ALBUM_PLAYS,
  MIN_VISUALIZER_PLAYS,
} from "../../../state/year/yearThresholds";

// -- Type Imports --
import type { YearReview } from "../../../types";

/** Every item the image can carry, in the story's order. */
export const EXPORT_ITEMS = [
  "months",
  "clock",
  "decades",
  "topAlbum",
  "onRepeat",
  "longestNight",
  "heartsStars",
  "firstAdded",
  "rediscovered",
  "visualizer",
  "karaoke",
  "library",
] as const;

export type ExportItem = (typeof EXPORT_ITEMS)[number];
export type ExportLayout = "liner" | "chart" | "grid";
export type ExportShape = "tall" | "square";
export type ExportLook = "light" | "dark";

export const EXPORT_LAYOUTS: readonly ExportLayout[] = ["liner", "chart", "grid"];

/** How many items each layout holds. */
export const LAYOUT_LIMITS: Record<ExportLayout, number> = { liner: 6, chart: 4, grid: 4 };

/** The items drawn as a chart: the One chart hero and the Grid's chart tiles. */
export const CHART_ITEMS: ReadonlySet<ExportItem> = new Set<ExportItem>(["months", "clock", "decades", "library"]);

/** The image's pixel size per shape. */
export const SHAPE_SIZE: Record<ExportShape, { width: number; height: number }> = {
  tall: { width: 1080, height: 1350 },
  square: { width: 1080, height: 1080 },
};

/** The picks a layout starts from before anything is remembered. */
export const DEFAULT_PICKS: Record<ExportLayout, readonly ExportItem[]> = {
  liner: ["topAlbum", "onRepeat", "longestNight", "firstAdded", "rediscovered"],
  chart: ["clock", "topAlbum", "onRepeat", "longestNight"],
  grid: ["months", "topAlbum", "heartsStars", "library"],
};

/** The plays the hour clock and the decades need before they say anything. */
export const CHART_MIN_PLAYS = 20;

export interface ExportChoices {
  layout: ExportLayout;
  /** Each layout's own picks; null until that layout was used, so it starts from its defaults. */
  picks: Record<ExportLayout, ExportItem[] | null>;
  shapes: Record<ExportLayout, ExportShape>;
  look: ExportLook;
}

/** Grid is square, the others tall. */
export const defaultShape = (layout: ExportLayout): ExportShape => (layout === "grid" ? "square" : "tall");

const isItem = (value: unknown): value is ExportItem => EXPORT_ITEMS.includes(value as ExportItem);
const isLayout = (value: unknown): value is ExportLayout => EXPORT_LAYOUTS.includes(value as ExportLayout);
const isShape = (value: unknown): value is ExportShape => value === "tall" || value === "square";

/** Story order, no repeats, no more than the layout holds. */
export function inStoryOrder(items: readonly ExportItem[], limit: number): ExportItem[] {
  const set = new Set(items);
  return EXPORT_ITEMS.filter((item) => set.has(item)).slice(0, limit);
}

/** The stored choices, with anything unknown or malformed replaced by its default. */
export function parseExportChoices(raw: string | undefined): ExportChoices {
  let stored: Record<string, unknown> = {};
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) stored = parsed as Record<string, unknown>;
  } catch {
    // A malformed value reads as nothing remembered.
  }
  const picks = (stored.picks ?? {}) as Record<string, unknown>;
  const shapes = (stored.shapes ?? {}) as Record<string, unknown>;
  const pickOf = (layout: ExportLayout): ExportItem[] | null => {
    const list = picks[layout];
    return Array.isArray(list) ? inStoryOrder(list.filter(isItem), LAYOUT_LIMITS[layout]) : null;
  };
  const shapeOf = (layout: ExportLayout): ExportShape => {
    const shape = shapes[layout];
    return isShape(shape) ? shape : defaultShape(layout);
  };
  return {
    layout: isLayout(stored.layout) ? stored.layout : "liner",
    picks: { liner: pickOf("liner"), chart: pickOf("chart"), grid: pickOf("grid") },
    shapes: { liner: shapeOf("liner"), chart: shapeOf("chart"), grid: shapeOf("grid") },
    look: stored.look === "dark" ? "dark" : "light",
  };
}

export const serializeExportChoices = (choices: ExportChoices): string => JSON.stringify(choices);

/** The items this year has enough behind to draw. The cut-offs match the page's notes and the story's steps. */
export function availableItems(review: YearReview): ReadonlySet<ExportItem> {
  const out = new Set<ExportItem>();
  if (review.plays === 0) return out;
  if (review.months.filter((m) => m.plays > 0).length >= 2) out.add("months");
  if (review.plays >= CHART_MIN_PLAYS && review.peak_hour != null) out.add("clock");
  const tagged = review.decades.reduce((sum, d) => sum + d.plays, 0);
  if (review.plays >= CHART_MIN_PLAYS && review.decades.length >= 2 && tagged * 2 >= review.plays) out.add("decades");
  if (review.top_album && review.top_album.plays >= MIN_TOP_ALBUM_PLAYS) out.add("topAlbum");
  if (review.on_repeat && review.on_repeat.plays >= MIN_REPEAT_PLAYS) out.add("onRepeat");
  const night = review.longest_night;
  if (night && night.end_at - night.start_at >= MIN_NIGHT_SECS) out.add("longestNight");
  if (review.hearts > 0 || review.stars.some((n) => n > 0)) out.add("heartsStars");
  if (review.first_added) out.add("firstAdded");
  if (review.rediscovered) out.add("rediscovered");
  const seen = review.visualizers.find((v) => v.kind !== "off");
  if (seen && seen.plays >= MIN_VISUALIZER_PLAYS) out.add("visualizer");
  if (review.karaoke && review.karaoke.plays >= MIN_KARAOKE_PLAYS) out.add("karaoke");
  if (review.albums_total > 0) out.add("library");
  return out;
}

/**
 * The items a layout puts on the image: its picks that have data, in story order, up to its limit. A
 * layout never used starts from its defaults, topped up from the other items when some have no data.
 */
export function effectivePicks(
  choices: ExportChoices,
  layout: ExportLayout,
  available: ReadonlySet<ExportItem>,
): ExportItem[] {
  const limit = LAYOUT_LIMITS[layout];
  const stored = choices.picks[layout];
  if (stored) return inStoryOrder(stored.filter((item) => available.has(item)), limit);
  const picks = DEFAULT_PICKS[layout].filter((item) => available.has(item));
  for (const item of EXPORT_ITEMS) {
    if (picks.length >= DEFAULT_PICKS[layout].length) break;
    if (available.has(item) && !picks.includes(item)) picks.push(item);
  }
  return inStoryOrder(picks, limit);
}

/** Picks or unpicks one item. A pick past the limit, or of an item with no data, changes nothing. */
export function toggleItem(
  picks: readonly ExportItem[],
  item: ExportItem,
  layout: ExportLayout,
  available: ReadonlySet<ExportItem>,
): ExportItem[] {
  if (picks.includes(item)) return picks.filter((p) => p !== item);
  if (!available.has(item) || picks.length >= LAYOUT_LIMITS[layout]) return [...picks];
  return inStoryOrder([...picks, item], LAYOUT_LIMITS[layout]);
}

/** One chip: picked or not, and why it cannot be picked when it cannot. */
export interface ChipState {
  item: ExportItem;
  on: boolean;
  blocked: "empty" | "full" | null;
}

/** Every chip in story order. An item with no data is blocked; with the layout full, every unpicked one is. */
export function chipStates(
  picks: readonly ExportItem[],
  layout: ExportLayout,
  available: ReadonlySet<ExportItem>,
): ChipState[] {
  const full = picks.length >= LAYOUT_LIMITS[layout];
  return EXPORT_ITEMS.map((item) => {
    const on = picks.includes(item);
    if (on) return { item, on, blocked: null };
    if (!available.has(item)) return { item, on, blocked: "empty" };
    return { item, on, blocked: full ? "full" : null };
  });
}

/** Characters Windows refuses in a file name. */
const UNSAFE_NAME = /[<>:"/\\|?*]/g;

/** A file name safe on every desktop, with the PNG extension. */
export function safeFileName(name: string): string {
  const clean = name.replace(UNSAFE_NAME, "").replace(/\s+/g, " ").trim();
  return `${clean || "Plisto"}.png`;
}
