// -- Framework Imports --
import type { KeyboardEvent, PointerEvent, Ref } from "react";

// -- Icon Imports --
import { Plus } from "lucide-react";

// -- Component Imports --
import { Tooltip } from "../../../common/Tooltip/Tooltip";

// -- Utils Imports --
import { stampLabel } from "../../../../lib/lyrics/draftModel";

// -- i18n Imports --
import { useT } from "../../../../i18n";

// -- Type Imports --
import type { StripEdge } from "./TunerStrip";

// -- Style Imports --
import styles from "./TunerStrip.module.css";

/** Signed seconds to the hundredth, as the drag chip shows a shift: `+0.14 s`. */
export function shiftLabel(ms: number): string {
  return `${ms < 0 ? "-" : "+"}${(Math.abs(ms) / 1000).toFixed(2)} s`;
}

/**
 * One line handle on the strip, a slider for assistive tech. A ghost handle stands where a time would go
 * (a plus on its grip, a press acts at once); a live one drags. While dragged it shows the time and the
 * shift from where the drag began, and turns warn when a bound holds it. `x` null leaves the position to
 * the caller, which paints it outside React.
 */
export function StripHandle({
  edge,
  ms,
  x,
  ghost,
  dragFromMs,
  stopped,
  handleRef,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onLostPointerCapture,
  range,
  onKeyDown,
}: {
  edge: StripEdge;
  ms: number | null;
  x: number | null;
  ghost: boolean;
  /** Where the running drag began, null when this handle is not being dragged. */
  dragFromMs: number | null;
  stopped: boolean;
  handleRef?: Ref<HTMLDivElement>;
  onPointerDown: (event: PointerEvent<HTMLDivElement>) => void;
  onPointerMove: (event: PointerEvent<HTMLDivElement>) => void;
  onPointerUp: (event: PointerEvent<HTMLDivElement>) => void;
  onLostPointerCapture: (event: PointerEvent<HTMLDivElement>) => void;
  /** The range the handle moves in, for assistive tech. */
  range: { min: number; max: number };
  onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
}) {
  const t = useT();
  const label = edge === "start" ? t((d) => d.lyricsEditor.tuneLineStart) : t((d) => d.lyricsEditor.tuneLineEnd);
  const shown = ghost || ms == null ? null : ms;
  const handle = (
    <div
      ref={handleRef}
      className={styles.hd}
      style={x == null ? undefined : { left: x }}
      data-edge={edge}
      data-ghost={ghost ? "" : undefined}
      data-drag={dragFromMs != null ? "" : undefined}
      data-stopped={dragFromMs != null && stopped ? "" : undefined}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={range.min}
      aria-valuemax={range.max}
      aria-valuenow={shown ?? range.min}
      aria-valuetext={shown == null ? t((d) => d.lyricsEditor.tuneNoTime) : stampLabel(shown)}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onLostPointerCapture={onLostPointerCapture}
      onKeyDown={onKeyDown}
    >
      <i className={styles.line} aria-hidden="true" />
      <i className={styles.arm} aria-hidden="true" />
      <span className={styles.hit} aria-hidden="true" />
      <i className={styles.grip} aria-hidden="true">
        {ghost ? <Plus size={10} strokeWidth={2.4} /> : null}
      </i>
      {dragFromMs != null && shown != null ? (
        <span className={styles.chip} aria-hidden="true">
          {`${stampLabel(shown)}  ${shiftLabel(shown - dragFromMs)}`}
        </span>
      ) : null}
    </div>
  );
  if (!ghost) return handle;
  const tip = edge === "start" ? t((d) => d.lyricsEditor.tuneStampHere) : t((d) => d.lyricsEditor.tuneAddEndTip);
  return <Tooltip label={tip}>{handle}</Tooltip>;
}
