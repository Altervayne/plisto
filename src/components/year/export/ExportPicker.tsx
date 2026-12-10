// -- Icon Imports --
import { Check } from "lucide-react";

// -- Component Imports --
import { Tooltip } from "../../common/Tooltip";

// -- Local Imports --
import { chipStates, LAYOUT_LIMITS } from "./exportChoices";

// -- Type Imports --
import type { ExportItem, ExportLayout } from "./exportChoices";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./YearExportModal.module.css";

/**
 * The "On the image" chips in story order, with the count the layout holds. An item the year has nothing
 * for stays dimmed; once the layout is full every unpicked chip dims until one is unpicked. A dimmed chip
 * says why in its tooltip.
 */
export function ExportPicker({
  layout,
  picks,
  available,
  onToggle,
}: {
  layout: ExportLayout;
  picks: readonly ExportItem[];
  available: ReadonlySet<ExportItem>;
  onToggle: (item: ExportItem) => void;
}) {
  const t = useT();
  const chips = chipStates(picks, layout, available);

  return (
    <>
      <div className={styles.chips} role="group" aria-label={t((d) => d.year.export.onImage)}>
        {chips.map(({ item, on, blocked }) => {
          const chip = (
            <button
              key={item}
              type="button"
              className={`${styles.chip} ${on ? styles.on : ""} ${blocked ? styles.blocked : ""}`}
              aria-pressed={on}
              aria-disabled={blocked ? true : undefined}
              onClick={() => {
                if (!blocked) onToggle(item);
              }}
            >
              {on ? <Check size={12} strokeWidth={2.2} aria-hidden="true" /> : null}
              {t((d) => d.year.export.items[item])}
            </button>
          );
          if (!blocked) return chip;
          const hint = blocked === "empty" ? t((d) => d.year.export.emptyHint) : t((d) => d.year.export.fullHint);
          return (
            <Tooltip key={item} label={hint}>
              {chip}
            </Tooltip>
          );
        })}
      </div>
      <span className={styles.helper}>
        {t((d) => d.year.export.count, { n: picks.length, limit: LAYOUT_LIMITS[layout] })}
      </span>
    </>
  );
}
