// -- Icon Imports --
import { ChevronLeft } from "lucide-react";

// -- Component Imports --
import { SpotlightList } from "../../spotlight/SpotlightList";

// -- Type Imports --
import type { PickerStepProps } from "../pickerSteps";

// -- i18n Imports --
import { useT } from "../../../../i18n";

// -- Style Imports --
import styles from "./PinnedStep.module.css";
import spotlight from "./SpotlightStep.module.css";

/**
 * Spotlight's second step: what the box shows, a playlist or an album. There is no name to type, since
 * the box shows its target's own name live; a pick lands the box at once.
 */
export function SpotlightStep({ onBack, onAdd }: PickerStepProps) {
  const t = useT();
  return (
    <div className={styles.form}>
      <button type="button" className={styles.back} aria-label={t((d) => d.home.picker.backLabel)} onClick={onBack}>
        <ChevronLeft size={14} strokeWidth={2} aria-hidden="true" />
        {t((d) => d.home.picker.back)}
      </button>
      <h3 className={styles.heading}>{t((d) => d.home.spotlightLabel)}</h3>
      <p className={spotlight.line}>{t((d) => d.home.spotlight.pickLine)}</p>
      <SpotlightList current={null} onPick={(config) => onAdd({ config })} bodyClassName={spotlight.list} />
    </div>
  );
}
