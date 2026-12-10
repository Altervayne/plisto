/*
 * The export sheet's choices over the remembered pref: the layout, its picks, its shape and the look.
 * Every change is stored at once, so the next sheet, next year too, opens where this one was left.
 */

// -- Framework Imports --
import { useMemo } from "react";

// -- State Imports --
import { useSetYearExportPref, useYearExportPref } from "../../../state/year/yearPrefs";

// -- Local Imports --
import { effectivePicks, parseExportChoices, serializeExportChoices, toggleItem } from "./exportChoices";

// -- Type Imports --
import type { ExportChoices, ExportItem, ExportLayout, ExportLook, ExportShape } from "./exportChoices";

export interface ExportSelection {
  layout: ExportLayout;
  picks: ExportItem[];
  shape: ExportShape;
  look: ExportLook;
  setLayout: (layout: ExportLayout) => void;
  toggle: (item: ExportItem) => void;
  setShape: (shape: ExportShape) => void;
  setLook: (look: ExportLook) => void;
}

/** The current choices for a year that has `available` items. */
export function useExportChoices(available: ReadonlySet<ExportItem>): ExportSelection {
  const raw = useYearExportPref();
  const setRaw = useSetYearExportPref();
  const choices = useMemo(() => parseExportChoices(raw), [raw]);
  const { layout, look } = choices;
  const picks = useMemo(() => effectivePicks(choices, layout, available), [choices, layout, available]);
  const store = (next: ExportChoices) => setRaw(serializeExportChoices(next));

  return {
    layout,
    picks,
    shape: choices.shapes[layout],
    look,
    setLayout: (next) => store({ ...choices, layout: next }),
    toggle: (item) =>
      store({ ...choices, picks: { ...choices.picks, [layout]: toggleItem(picks, item, layout, available) } }),
    setShape: (shape) => store({ ...choices, shapes: { ...choices.shapes, [layout]: shape } }),
    setLook: (next) => store({ ...choices, look: next }),
  };
}
