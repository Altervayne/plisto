/*
 * What the year image holds: the items it can carry, the three layouts and how many items each takes, the
 * shape and the look, and the choices remembered from the last save. The items are the story's steps
 * past the opening, in the story's order, and an item has data exactly when its step is told. Pure, so
 * the chip rules and the stored shape are tested without a sheet.
 */

// -- Local Imports --
import { STEP_ORDER, storyKinds } from "../story/storySteps";

// -- Type Imports --
import type { StepKind } from "../story/storySteps";
import type { YearReview } from "../../../types";

/** An item on the image: a story step other than the opening, hearts named for its stars too. */
export type ExportItem = Exclude<StepKind, "opening" | "hearts"> | "heartsStars";

/** The item a story step puts on the image, or null for the opening, which the image's title carries. */
function itemOf(kind: StepKind): ExportItem | null {
  if (kind === "opening") return null;
  return kind === "hearts" ? "heartsStars" : kind;
}

const itemsOf = (kinds: readonly StepKind[]): ExportItem[] =>
  kinds.map(itemOf).filter((item): item is ExportItem => item != null);

/** Every item the image can carry, in the story's order. */
export const EXPORT_ITEMS: readonly ExportItem[] = itemsOf(STEP_ORDER);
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

/** The items this year has data for: those whose story step is told. */
export function availableItems(review: YearReview): ReadonlySet<ExportItem> {
  return new Set(itemsOf(storyKinds(review)));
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
