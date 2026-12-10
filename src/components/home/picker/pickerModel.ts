/*
 * The box picker's pure model: which boxes a mode offers, grouped by section in the picker's own order,
 * narrowed by the filter, and marked On Home or Many against the current layout. Also the listbox's
 * arrow step and the focus return on close. Framework-free so the sheet and the tests read one source.
 */

// -- Unit Imports --
import { BOX_CATALOG, PICKER_ORDER, boxListed, sectionOrder } from "../boxCatalog";
import { searchFold } from "../../../lib/fold";

// -- Type Imports --
import type { BoxSection, BoxSeed, BoxType } from "../boxCatalog";
import type { AppMode } from "../../../state/player/store";

/** One picker row: a box type, how many sit on Home, and whether it can still be added. */
export interface PickerRow {
  type: BoxType;
  /** Placed any number of times; never reads On Home. */
  many: boolean;
  /** Instances of the type on the layout. */
  count: number;
  /** A single-instance type already placed: dimmed, still focusable, its Add disabled. */
  onHome: boolean;
}

/** A section of the picker and its rows, never empty. */
export interface PickerGroup {
  section: BoxSection;
  rows: PickerRow[];
}

/** The row for one type against the layout. */
export function pickerRow(type: BoxType, layout: readonly BoxSeed[]): PickerRow {
  const many = BOX_CATALOG[type].multi === true;
  const count = layout.filter((box) => box.type === type).length;
  return { type, many, count, onHome: !many && count > 0 };
}

/** What the picker lists by the calendar and the settings: the date, and whether Year in Plisto is on. */
export interface PickerOffer {
  now: Date;
  yearOn: boolean;
}

/**
 * The sections a mode lists, each holding the offered boxes whose name matches the filter, in the
 * picker's order. A section left with no row drops out. The match ignores case and accents.
 */
export function pickerGroups(
  mode: AppMode,
  layout: readonly BoxSeed[],
  name: (type: BoxType) => string,
  query: string,
  offer: PickerOffer,
): PickerGroup[] {
  const q = searchFold(query);
  return sectionOrder(mode)
    .map((section) => ({
      section,
      rows: PICKER_ORDER.filter(
        (type) =>
          BOX_CATALOG[type].section === section &&
          boxListed(type, mode, offer.now, offer.yearOn) &&
          (!q || searchFold(name(type)).includes(q)),
      ).map((type) => pickerRow(type, layout)),
    }))
    .filter((group) => group.rows.length > 0);
}

/** The rows top to bottom, across sections. */
export function pickerRows(groups: readonly PickerGroup[]): PickerRow[] {
  return groups.flatMap((group) => group.rows);
}

/** The row the preview opens on: the first that can still be added, else the first, else none. */
export function firstFree(rows: readonly PickerRow[]): BoxType | null {
  return (rows.find((row) => !row.onHome) ?? rows[0])?.type ?? null;
}

/** The row an arrow lands on from `current`, wrapping at both ends. From no row, Down enters at the top. */
export function stepRow(rows: readonly PickerRow[], current: BoxType | null, dir: 1 | -1): BoxType | null {
  if (rows.length === 0) return null;
  const index = rows.findIndex((row) => row.type === current);
  if (index < 0) return rows[dir === 1 ? 0 : rows.length - 1].type;
  return rows[(index + dir + rows.length) % rows.length].type;
}

/** The parts of the control that opened the sheet that a focus return reads. */
interface Opener {
  isConnected: boolean;
  focus: () => void;
}

/** Puts focus back on the opener while it is still in the document. Returns whether it did. */
export function returnFocus(opener: Opener | null): boolean {
  if (!opener?.isConnected) return false;
  opener.focus();
  return true;
}
