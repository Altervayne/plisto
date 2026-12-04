// -- Framework Imports --
import type { MouseEvent } from "react";

// -- Component Imports --
import { LoopControls } from "./LoopControls";
import { TunerFields } from "./TunerFields";
import { TunerHead } from "./TunerHead";
import { TunerMessage } from "./TunerMessage";
import { TunerStrip } from "./TunerStrip";

// -- Hook Imports --
import { useLinePeaks } from "./useLinePeaks";

// -- Type Imports --
import type { TrackRow } from "../../../../types";
import type { TunerSession } from "./useLineTuner";

// -- Style Imports --
import styles from "./LineTuner.module.css";

/**
 * The tuner docked under the timing list: the strip around the highlighted line, its Start and End fields
 * and the message row, or one bar when folded. A press on anything that is not a field keeps focus on the
 * list, so Enter goes on stamping; a field takes focus when it is pressed.
 */
export function LineTuner({ tuner, track }: { tuner: TunerSession; track: TrackRow | undefined }) {
  const peaks = useLinePeaks(track?.id ?? null, track?.mtime ?? 0, track?.size_bytes ?? 0, !tuner.folded);
  if (!tuner.line) return null;

  const keepFocus = (event: MouseEvent) => {
    if (event.target instanceof HTMLInputElement) return;
    event.preventDefault();
    tuner.refocus();
  };

  return (
    <div className={styles.dock} data-folded={tuner.folded ? "" : undefined} onMouseDown={keepFocus}>
      <div className={styles.tuner}>
        <TunerHead tuner={tuner} />
        {tuner.folded ? null : (
          <>
            <TunerStrip {...tuner.strip} peaks={peaks} />
            <div className={styles.controls}>
              <TunerFields tuner={tuner} />
              <LoopControls loop={tuner.loop} />
            </div>
            <TunerMessage tuner={tuner} />
          </>
        )}
      </div>
    </div>
  );
}
