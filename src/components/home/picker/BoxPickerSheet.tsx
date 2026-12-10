// -- Framework Imports --
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";

// -- Icon Imports --
import { X } from "lucide-react";

// -- Component Imports --
import { IconButton } from "../../common/IconButton";
import { PickerList } from "./PickerList";
import { PickerPreview } from "./PickerPreview";

// -- Unit Imports --
import { BOX_LABEL } from "../boxLabels";
import { firstFree, pickerGroups, pickerRows } from "./pickerModel";
import { PICKER_STEPS } from "./pickerSteps";

// -- Hook Imports --
import { useMountTransition } from "../../../hooks/useMountTransition";

// -- State Imports --
import { useAppMode } from "../../../state/player/store";
import { yearNow } from "../../../state/year/yearClock";
import { useYearEnabled } from "../../../state/year/yearPrefs";

// -- Type Imports --
import type { BoxSeed, BoxType } from "../boxCatalog";
import type { BoxInit } from "../homeLayout";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./Picker.module.css";

/** The card's exit before it unmounts, matching --dur-soft on the exit keyframe. */
const EXIT_MS = 200;

/**
 * The add-box sheet: the mode's boxes listed by section on the left, the shown one drawn on the right
 * with its line, footprint and layouts. Hover, focus or the arrows choose what the preview shows; Enter
 * or Add lands the box at the end of the layout and closes. A type with a second step swaps the sheet
 * to it instead. Portals to the body and closes on Escape, the backdrop, or the close button.
 */
export function BoxPickerSheet({
  layout,
  cellWidth,
  onAdd,
  onClose,
}: {
  layout: BoxSeed[];
  cellWidth: number;
  onAdd: (type: BoxType, init?: BoxInit) => void;
  onClose: () => void;
}) {
  const t = useT();
  const mode = useAppMode();
  const yearOn = useYearEnabled();
  const [query, setQuery] = useState("");
  // The row the preview shows; null falls back to the first match.
  const [picked, setPicked] = useState<BoxType | null>(null);
  const [step, setStep] = useState<BoxType | null>(null);

  const [open, setOpen] = useState(true);
  const card = useMountTransition(open, EXIT_MS);
  const requestClose = useCallback(() => setOpen(false), []);
  useEffect(() => {
    if (!card.mounted) onClose();
  }, [card.mounted, onClose]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") requestClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [requestClose]);

  if (!card.mounted) return null;

  const groups = pickerGroups(mode, layout, (type) => t(BOX_LABEL[type]), query, { now: yearNow(), yearOn });
  const rows = pickerRows(groups);
  const filtered = query.trim() !== "";
  // A filter shows its first match; the open list shows the first box that can still be added.
  const fallback = filtered ? (rows[0]?.type ?? null) : firstFree(rows);
  const shownType = rows.some((row) => row.type === picked) ? picked : fallback;
  const shownRow = rows.find((row) => row.type === shownType) ?? null;

  const land = (type: BoxType, init?: BoxInit) => {
    onAdd(type, init);
    requestClose();
  };
  const choose = (type: BoxType) => {
    if (PICKER_STEPS[type]) setStep(type);
    else land(type);
  };

  const Step = step ? PICKER_STEPS[step] : undefined;
  const title = t((d) => d.home.picker.title);

  return createPortal(
    <div className={styles.overlay} data-state={card.state}>
      <div className={styles.backdrop} onClick={requestClose} aria-hidden="true" />

      <div
        className={`${styles.panel} ${Step ? styles.stepPanel : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        {Step && step ? (
          <Step onBack={() => setStep(null)} onAdd={(init) => land(step, init)} />
        ) : (
          <>
            <div className={styles.header}>
              <div className={styles.heading}>
                <h2 className={styles.title}>{title}</h2>
                <p className={styles.modeLine}>{t((d) => d.home.picker.modeLine[mode])}</p>
              </div>
              <IconButton aria-label={t((d) => d.common.close)} onClick={requestClose}>
                <X size={16} strokeWidth={2} />
              </IconButton>
            </div>
            <div className={styles.panes}>
              <PickerList
                groups={groups}
                shown={shownRow?.type ?? null}
                query={query}
                onQuery={(next) => {
                  setQuery(next);
                  setPicked(null);
                }}
                onShow={setPicked}
                onChoose={choose}
              />
              <PickerPreview
                row={shownRow}
                cellWidth={cellWidth}
                filtered={filtered}
                onChoose={choose}
              />
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
