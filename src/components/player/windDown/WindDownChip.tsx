// -- Icon Imports --
import { Moon } from "lucide-react";

// -- State Imports --
import { useIsStream } from "../../../state/player/store";
import { setWindDown, useWindDownPhase } from "../../../state/player/windDown";

// -- Type Imports --
import type { WindDownPhase } from "../../../state/player/windDownModel";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./WindDown.module.css";

/** The chip's presentation: its label, lit while on or easing. Hidden once rested. */
export function WindDownChipView({
  phase,
  label,
  onToggle,
}: {
  phase: WindDownPhase;
  label: string;
  onToggle: () => void;
}) {
  if (phase === "rested") return null;
  const lit = phase !== "off";
  return (
    <button
      type="button"
      className={lit ? `${styles.chip} ${styles.chipLit}` : styles.chip}
      aria-pressed={lit}
      onClick={onToggle}
    >
      <Moon size={12} strokeWidth={1.8} aria-hidden="true" />
      {label}
    </button>
  );
}

/** The queue header's twin of the moon: "Wind down" while off, "Winding down" while on. Hidden with a stream seated. */
export function WindDownChip() {
  const t = useT();
  const phase = useWindDownPhase();
  const stream = useIsStream();
  if (stream) return null;
  const lit = phase !== "off";
  return (
    <WindDownChipView
      phase={phase}
      label={t((d) =>
        lit ? d.comfort.windDown.winding : d.comfort.windDown.title,
      )}
      onToggle={() => setWindDown(!lit)}
    />
  );
}
