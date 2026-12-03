// -- Framework Imports --
import { useMemo, useState } from "react";

// -- Icon Imports --
import { Check, Minus, Pin, Plus } from "lucide-react";

// -- Component Imports --
import { NewPinPrompt } from "./NewPinPrompt";

// -- Unit Imports --
import { pinPanelRows } from "./pinMenuModel";

// -- State Imports --
import { addPicksToPin } from "../../../state/pins/actions";
import { announcePin } from "../../../state/pins/pinToast";
import { usePinsStore } from "../../../state/pins/store";
import { useAppMode } from "../../../state/player/store";

// -- Type Imports --
import type { PinPick } from "../../../state/pins/pinPicks";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./PinMenuPanel.module.css";

/**
 * The side panel of an "Add to pinned box" row: every pinned box, in every mode, with its item count and
 * a check where it already holds the pick, then "New pinned box..." last, which asks for a name and makes
 * the box in the current mode. Choosing a box adds what is missing and closes the menu. `title` names a
 * lone pick in the toast that follows.
 */
export function PinMenuPanel({
  picks,
  title,
  close,
}: {
  picks: PinPick[];
  title: string;
  close: () => void;
}) {
  const t = useT();
  const mode = useAppMode();
  const pins = usePinsStore((s) => s.pins);
  const items = usePinsStore((s) => s.items);
  const [naming, setNaming] = useState(false);
  const [busy, setBusy] = useState(false);
  const rows = useMemo(() => pinPanelRows(pins, items, picks), [pins, items, picks]);

  const choose = (id: number) => {
    const pin = pins.find((row) => row.id === id);
    if (pin) void addPicksToPin(pin, picks, title);
    close();
  };

  const create = async (name: string) => {
    setBusy(true);
    try {
      const row = await usePinsStore.getState().create(name, mode);
      await addPicksToPin(row, picks, title);
    } catch (error) {
      console.error("Creating a pinned box failed", error);
      announcePin({ kind: "failed" });
      void usePinsStore.getState().load();
    }
    close();
  };

  if (naming) return <NewPinPrompt busy={busy} onCreate={(name) => void create(name)} onCancel={() => setNaming(false)} />;

  return (
    <div className={styles.panel}>
      <div className={styles.head}>{t((d) => d.home.pinned.submenuTitle)}</div>
      {rows.length > 0 ? (
        <div className={styles.list}>
          {rows.map((row) => (
            <button
              key={row.id}
              type="button"
              className={styles.row}
              data-hold={row.hold}
              onClick={() => choose(row.id)}
            >
              <Pin size={16} strokeWidth={1.8} aria-hidden="true" />
              <span className={styles.label}>{row.label}</span>
              <span className={styles.count}>{row.count}</span>
              <span className={styles.mark} aria-hidden="true">
                {row.hold === "all" ? <Check size={14} strokeWidth={2} /> : null}
                {row.hold === "some" ? <Minus size={14} strokeWidth={2} /> : null}
              </span>
            </button>
          ))}
        </div>
      ) : null}
      {rows.length > 0 ? <div className={styles.gap} role="separator" /> : null}
      <button type="button" className={styles.row} onClick={() => setNaming(true)}>
        <Plus size={16} strokeWidth={1.8} aria-hidden="true" />
        <span className={styles.label}>{t((d) => d.home.pinned.newBox)}</span>
      </button>
    </div>
  );
}
