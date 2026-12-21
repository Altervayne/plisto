// -- Component Imports
import { Tooltip } from "../../common/Tooltip/Tooltip";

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

/** The chip's presentation: an icon-only moon named by its label, lit while on or easing. Hidden once rested. */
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
    <Tooltip label={label}>
      <button
        type="button"
        className={lit ? `${styles.chip} ${styles.chipLit}` : styles.chip}
        aria-pressed={lit}
        aria-label={label}
        onClick={onToggle}
      >
        <Moon size={14} strokeWidth={1.8} fill={lit ? "currentColor" : "none"} aria-hidden="true" />
      </button>
    </Tooltip>
  );
}

/** The queue header's twin of the moon: "Wind down" while off, "Winding down" while on. Hidden with a stream seated. */
export function WindDownChip() {
  const t = useT();
  const phase = useWindDownPhase();
  const stream = useIsStream();
  if (stream) return null;
  const lit = phase !== "off";
  const label = t((d) =>
    lit ? d.comfort.windDown.winding : d.comfort.windDown.title,
  );
  return (
    <WindDownChipView
      phase={phase}
      label={label}
      onToggle={() => setWindDown(!lit)}
    />
  );
}
