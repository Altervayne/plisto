/*
 * Where the saved layout and the pinned boxes table meet. The table says which boxes exist and the mode
 * each was made for; the layout says where each sits. Reconciling a read layout appends a box of this
 * mode that has no instance (a new box, a restored one, a Reset) and drops an instance whose row is
 * gone, but only once the pins have loaded: a slow or failed read must never strip a layout.
 */

// -- Unit Imports --
import { BOX_CATALOG } from "../boxCatalog";

// -- Type Imports --
import type { BoxSeed } from "../boxCatalog";
import type { PinRow } from "../../../types";
import type { AppMode } from "../../../state/player/store";

const PREFIX = "pinned:";

/** The layout instance id of a pinned box. */
export function pinBoxId(pinId: number): string {
  return `${PREFIX}${pinId}`;
}

/** The pin row id an instance id names, or null for any other box (and for the picker's stand-in id). */
export function pinIdOf(boxId: string): number | null {
  if (!boxId.startsWith(PREFIX)) return null;
  const rest = boxId.slice(PREFIX.length);
  const id = Number(rest);
  return /^\d+$/.test(rest) && id > 0 ? id : null;
}

/**
 * The layout with its pinned instances matched to the table. Before `ready` the layout is returned as
 * read. After it, an instance with no row goes, and a pin of `mode` with no instance is appended at
 * the type's default size and look, in id order.
 */
export function reconcilePins(
  layout: BoxSeed[],
  pins: readonly Pick<PinRow, "id" | "mode">[],
  ready: boolean,
  mode: AppMode,
): BoxSeed[] {
  if (!ready) return layout;
  const known = new Set(pins.map((pin) => pin.id));
  const kept = layout.filter((box) => {
    if (box.type !== "pinned") return true;
    const id = pinIdOf(box.id);
    return id != null && known.has(id);
  });
  const placed = new Set(kept.map((box) => box.id));
  const missing = pins
    .filter((pin) => pin.mode === mode && !placed.has(pinBoxId(pin.id)))
    .sort((a, b) => a.id - b.id)
    .map((pin): BoxSeed => ({ id: pinBoxId(pin.id), type: "pinned", size: BOX_CATALOG.pinned.size }));
  return kept.length === layout.length && missing.length === 0 ? layout : [...kept, ...missing];
}
