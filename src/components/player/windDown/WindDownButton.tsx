// -- Framework Imports --
import { useEffect, useRef, useState } from "react";
import type { FocusEvent } from "react";

// -- Icon Imports --
import { Moon } from "lucide-react";

// -- State Imports --
import { useIsStream } from "../../../state/player/store";
import { setWindDown, useWindDownPhase } from "../../../state/player/windDown";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./WindDown.module.css";

/** How long the popover outlives the pointer, so it can be reached across the gap. */
const LINGER_MS = 160;

/**
 * The moon in the transport row's trailing slot. Off, hover or focus opens a small popover that offers
 * the switch; a press on the moon turns it on too. Lit while on or easing, and a press turns it off.
 * Hidden while a stream is seated and once rested, when the end card owns the next step.
 */
export function WindDownButton() {
  const t = useT();
  const phase = useWindDownPhase();
  const stream = useIsStream();
  const [open, setOpen] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  if (stream || phase === "rested") return null;
  const lit = phase !== "off";

  const show = () => {
    window.clearTimeout(timer.current);
    setOpen(true);
  };
  const hide = () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setOpen(false), LINGER_MS);
  };
  const onBlur = (e: FocusEvent<HTMLSpanElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
  };

  return (
    <span
      className={styles.anchor}
      onPointerEnter={show}
      onPointerLeave={hide}
      onFocus={show}
      onBlur={onBlur}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.stopPropagation();
          setOpen(false);
        }
      }}
    >
      <button
        type="button"
        className={lit ? `${styles.moon} ${styles.moonLit}` : styles.moon}
        aria-pressed={lit}
        aria-label={t((d) =>
          lit ? d.comfort.windDown.winding : d.comfort.windDown.title,
        )}
        onClick={() => {
          setWindDown(!lit);
          setOpen(false);
        }}
      >
        <Moon size={18} strokeWidth={1.8} />
      </button>
      {open && !lit ? (
        <div
          className={styles.pop}
          role="group"
          aria-label={t((d) => d.comfort.windDown.title)}
        >
          <h5 className={styles.popTitle}>
            {t((d) => d.comfort.windDown.title)}
          </h5>
          <p className={styles.popLine}>{t((d) => d.comfort.windDown.line)}</p>
          <button
            type="button"
            className={styles.popGo}
            onClick={() => {
              setWindDown(true);
              setOpen(false);
            }}
          >
            {t((d) => d.comfort.windDown.turnOn)}
          </button>
        </div>
      ) : null}
    </span>
  );
}
