// -- Framework Imports --
import type { PointerEvent } from "react";

// -- Utils Imports --
import { stampLabel } from "../../../../lib/lyrics/draftModel";
import { shiftLabel } from "./StripHandle";

// -- i18n Imports --
import { useT } from "../../../../i18n";

// -- Type Imports --
import type { StripWordDrag } from "./StripWordLane";
import type { StripDrag } from "./useStripPointer";

// -- Style Imports --
import styles from "./TunerStrip.module.css";

type Handler = (event: PointerEvent<HTMLDivElement>) => void;

/**
 * The draggable word boundaries through the word lane, each a slider for assistive tech but out of the
 * Tab order: the list keeps Alt+Left and Alt+Right for them. A grip sits under the line handles, so where
 * the two meet the line handle takes the press. While dragged it shows the time and the shift, and turns
 * warn when a bound holds it; a dragged grip stays mounted out of view, so its pointer capture survives.
 */
export function StripWordGrips({
  drag,
  x,
  inView,
  dragging,
  grab,
}: {
  drag: StripWordDrag;
  x: (ms: number) => number;
  inView: (ms: number) => boolean;
  dragging: StripDrag | null;
  grab: (
    b: number,
    at: number,
  ) => Record<"onPointerDown" | "onPointerMove" | "onPointerUp" | "onLostPointerCapture", Handler>;
}) {
  const t = useT();
  return (
    <>
      {drag.grips.map((g) => {
        const from = dragging?.grip === g.b ? dragging.fromMs : null;
        if (from == null && !inView(g.ms)) return null;
        const handlers = grab(g.b, g.ms);
        return (
          <div
            key={g.b}
            className={styles.wordGrip}
            style={{ left: x(g.ms) }}
            data-drag={from != null ? "" : undefined}
            data-stopped={from != null && drag.stop != null ? "" : undefined}
            role="slider"
            tabIndex={-1}
            aria-label={t((d) => d.lyricsEditor.tuneWordStart, { word: g.text })}
            aria-valuemin={g.min}
            aria-valuemax={g.max}
            aria-valuenow={g.ms}
            aria-valuetext={stampLabel(g.ms)}
            {...handlers}
            onPointerCancel={handlers.onPointerUp}
          >
            {from != null ? (
              <span className={styles.chip} aria-hidden="true">
                {`${stampLabel(g.ms)}  ${shiftLabel(g.ms - from)}`}
              </span>
            ) : null}
          </div>
        );
      })}
    </>
  );
}
