/*
 * The Home bento's layout engine: the pure rules that turn a saved layout string into a validated box
 * list and the mutations arrange applies. Framework-free and deterministic, so the hook and the tests
 * read one source. Every box is addressed by its instance id: a single-instance type's id is its type,
 * a multi type's id carries its type as a prefix. Parsing is defensive and backfills older shapes on
 * read (no id, no layout, letter sizes) without rewriting the stored string: a stale or hand-edited pref
 * never renders a broken Home, it falls back to the mode's seed.
 */

// -- Unit Imports --
import { BOX_CATALOG, LAYOUT_FIT, SIZE_SPAN, seedLayout } from "./boxCatalog";

// -- Type Imports --
import type { BoxConfig, BoxSeed, BoxSize, BoxType, LayoutKind } from "./boxCatalog";
import type { AppMode } from "../../state/player/store";

/** Whether a string names a real box type in the catalog. Own keys only, so "toString" is no type. */
function isBoxType(value: unknown): value is BoxType {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(BOX_CATALOG, value);
}

/** A box's size clamped to the ones its type allows: an out-of-range size lands on the type's default. */
function clampSize(type: BoxType, size: unknown): BoxSize {
  const spec = BOX_CATALOG[type];
  return spec.allowedSizes.includes(size as BoxSize) ? (size as BoxSize) : spec.size;
}

/** Whether a type offers a layout. */
function offersLayout(type: BoxType, layout: unknown): layout is LayoutKind {
  return BOX_CATALOG[type].layouts?.includes(layout as LayoutKind) ?? false;
}

// Old single-letter size codes, mapped to their footprint so a layout saved before the cols x rows
// system reads back at the same shape. clampSize then enforces each box's own legality on the result.
const LEGACY_SIZE: Record<string, BoxSize> = { S: "1x1", M: "2x1", T: "2x2", L: "2x2" };

/**
 * The instance id a stored entry of `type` reads as, or null when it has no valid one. A single-instance
 * type is always its type, whatever was stored. A multi type needs `<type>:<suffix>`, since a bare or
 * foreign id could never be told apart from another instance.
 */
export function instanceId(type: BoxType, raw: unknown): string | null {
  if (!BOX_CATALOG[type].multi) return type;
  const prefix = `${type}:`;
  return typeof raw === "string" && raw.length > prefix.length && raw.startsWith(prefix) ? raw : null;
}

/** One stored entry read as a box, or null when it cannot be placed. */
function readEntry(entry: unknown): BoxSeed | null {
  if (typeof entry !== "object" || entry === null) return null;
  const fields = entry as Record<string, unknown>;
  if (!isBoxType(fields.type)) return null;
  const type = fields.type;
  const id = instanceId(type, fields.id);
  if (id == null) return null;

  const rawSize = fields.size;
  const size = typeof rawSize === "string" && rawSize in LEGACY_SIZE ? LEGACY_SIZE[rawSize] : rawSize;
  const box: BoxSeed = { id, type, size: clampSize(type, size) };
  // A layout the type does not offer reads as none: the box draws its default.
  if (offersLayout(type, fields.layout)) box.layout = fields.layout;

  const parseConfig = BOX_CATALOG[type].parseConfig;
  if (parseConfig) {
    const config = parseConfig(fields.config);
    if (config === null) return null;
    if (config !== undefined) box.config = config;
  }
  return box;
}

/**
 * The saved layout for a mode, validated. An absent or unparseable string falls back to the mode's seed.
 * A parsed list is filtered against the catalog: unknown types drop, a repeated id keeps only its first
 * placement, and a size the type disallows clamps to its default. A stored EMPTY list is a deliberate
 * clear and stays empty - the user removed every box. An all-invalid list (entries that every one fail
 * validation, a stale or corrupt pref) does fall back to the seed, so a broken pref never strands the Home.
 */
export function parseLayout(json: string | undefined, mode: AppMode): BoxSeed[] {
  if (!json) return seedLayout(mode);

  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return seedLayout(mode);
  }
  if (!Array.isArray(raw)) return seedLayout(mode);
  // A deliberately-cleared layout stands; only a broken pref (entries that all fail validation, below)
  // re-seeds. Without this an empty layout can never persist - it re-seeds itself on the next read.
  if (raw.length === 0) return [];

  const seen = new Set<string>();
  const layout: BoxSeed[] = [];
  for (const entry of raw) {
    const box = readEntry(entry);
    if (!box || seen.has(box.id)) continue;
    seen.add(box.id);
    layout.push(box);
  }

  return layout.length > 0 ? layout : seedLayout(mode);
}

/** The layout as its persisted string. */
export function serializeLayout(layout: BoxSeed[]): string {
  return JSON.stringify(layout);
}

/** Moves box `fromId` to box `toId`'s position, sliding the rest along: a forward move lands after the
 *  target, a backward move on it, so a drop lands where the pointer left it. A no-op when either is absent. */
export function reorderLayout(layout: BoxSeed[], fromId: string, toId: string): BoxSeed[] {
  const from = layout.findIndex((box) => box.id === fromId);
  const to = layout.findIndex((box) => box.id === toId);
  if (from < 0 || to < 0 || from === to) return [...layout];

  // Insert at the target's original index. Once the box is pulled out, a forward target has shifted back
  // one, so this seats it after the target; a backward target is untouched, so it seats before it.
  const next = [...layout];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

/** Sets a box's size, clamped to the sizes its type allows. A no-op when the id is absent. */
export function resizeLayout(layout: BoxSeed[], id: string, size: BoxSize): BoxSeed[] {
  return layout.map((box) => (box.id === id ? { ...box, size: clampSize(box.type, size) } : box));
}

/** Drops a box from the layout. */
export function removeBox(layout: BoxSeed[], id: string): BoxSeed[] {
  return layout.filter((box) => box.id !== id);
}

/** What a new box starts with: a multi instance's id (a pinned box names its row) and its config. */
export interface BoxInit {
  id?: string;
  config?: BoxConfig;
}

/** A fresh `<type>:<base36>` id that no box in the layout holds. */
function freshInstanceId(layout: BoxSeed[], type: BoxType): string {
  const taken = new Set(layout.map((box) => box.id));
  let id: string;
  do {
    id = `${type}:${Math.floor(Math.random() * 36 ** 8).toString(36)}`;
  } while (taken.has(id));
  return id;
}

/**
 * A config about to be written, read through the parser its type loads with, so a write never stores
 * what the next read would drop. Null refuses it: the type reads no config, or its parser rejects this
 * one. Undefined stores none.
 */
function writableConfig(type: BoxType, config: BoxConfig): BoxConfig | null | undefined {
  const parseConfig = BOX_CATALOG[type].parseConfig;
  return parseConfig ? parseConfig(config) : null;
}

/**
 * Appends a box at its default size and returns the layout with the id it placed. A single type already
 * placed is a no-op that returns its id. A multi type takes `init.id` when it is a valid instance id,
 * else a fresh one; an id already placed is a no-op as well. A config the type refuses places nothing
 * and returns a null id.
 */
export function addBox(
  layout: BoxSeed[],
  type: BoxType,
  init: BoxInit = {},
): { layout: BoxSeed[]; id: string | null } {
  const spec = BOX_CATALOG[type];
  const id = spec.multi ? (instanceId(type, init.id) ?? freshInstanceId(layout, type)) : type;
  if (layout.some((box) => box.id === id)) return { layout: [...layout], id };

  const box: BoxSeed = { id, type, size: spec.size };
  if (init.config !== undefined) {
    const config = writableConfig(type, init.config);
    if (config === null) return { layout: [...layout], id: null };
    if (config !== undefined) box.config = config;
  }
  return { layout: [...layout, box], id };
}

/**
 * Switches a box to a layout and gives it that layout's footprint, snapped to the sizes the type allows.
 * A no-op when the id is absent or the type does not offer the layout.
 */
export function switchLayout(layout: BoxSeed[], id: string, kind: LayoutKind): BoxSeed[] {
  return layout.map((box) => {
    if (box.id !== id || !offersLayout(box.type, kind)) return box;
    const fit = SIZE_SPAN[LAYOUT_FIT[kind]];
    return { ...box, layout: kind, size: nearestAllowedSize(box.type, fit.cols, fit.rows) };
  });
}

/** Replaces a box's config with what its parser keeps. A no-op when the id is absent or the type refuses
 *  the config, so a bad write never costs the box on the next read. */
export function configureBox(layout: BoxSeed[], id: string, config: BoxConfig): BoxSeed[] {
  return layout.map((box) => {
    if (box.id !== id) return box;
    const kept = writableConfig(box.type, config);
    if (kept === null) return box;
    const next: BoxSeed = { ...box };
    if (kept === undefined) delete next.config;
    else next.config = kept;
    return next;
  });
}

/**
 * The allowed size whose footprint sits closest to a target column and row count, by squared span
 * distance. A drag-resize reads its target cells from the pointer, then snaps here so the box always
 * lands on a size the grid can place.
 */
export function nearestAllowedSize(type: BoxType, cols: number, rows: number): BoxSize {
  const allowed = BOX_CATALOG[type].allowedSizes;
  let best = allowed[0];
  let bestDist = Infinity;
  for (const size of allowed) {
    const span = SIZE_SPAN[size];
    const dist = (span.cols - cols) ** 2 + (span.rows - rows) ** 2;
    if (dist < bestDist) {
      bestDist = dist;
      best = size;
    }
  }
  return best;
}

/** The size after a box's current one in its allowed range, wrapping past the last back to the first. */
export function cycleSize(layout: BoxSeed[], id: string): BoxSeed[] {
  const box = layout.find((entry) => entry.id === id);
  if (!box) return [...layout];
  const allowed = BOX_CATALOG[box.type].allowedSizes;
  const next = allowed[(allowed.indexOf(box.size) + 1) % allowed.length];
  return resizeLayout(layout, id, next);
}
