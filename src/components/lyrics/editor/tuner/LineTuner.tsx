// -- Framework Imports --
import type { MouseEvent, ReactNode } from "react";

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
import type { StripWords } from "./StripWordLane";
import type { TunerSession } from "./useLineTuner";

// -- Style Imports --
import styles from "./LineTuner.module.css";

/**
 * The line tuner: the strip around the bound line, its Start and End fields and the message row. Docked
 * under the timing list it also carries the loop controls and folds to one bar. Inline in the Words pass's
 * open line it draws `words` over the waveform and `children` (the word chips) under the strip, and leaves
 * out the nudge buttons, the loop and the fold. A press on anything that is not a field keeps focus on the
 * list, so Enter goes on stamping; a field takes focus when it is pressed.
 */
export function LineTuner({
  tuner,
  track,
  words,
  children,
}: {
  tuner: TunerSession;
  track: TrackRow | undefined;
  words?: StripWords;
  children?: ReactNode;
}) {
  const peaks = useLinePeaks(track?.id ?? null, track?.mtime ?? 0, track?.size_bytes ?? 0, !tuner.folded);
  // With no line to bind, the chips still show.
  if (!tuner.line) return <>{children}</>;

  const keepFocus = (event: MouseEvent) => {
    if (event.target instanceof HTMLInputElement) return;
    event.preventDefault();
    tuner.refocus();
  };

  if (tuner.inline) {
    return (
      <div className={styles.inline} onMouseDown={keepFocus}>
        <TunerHead tuner={tuner} />
        <TunerStrip {...tuner.strip} peaks={peaks} words={words} />
        {children}
        <div className={styles.controls}>
          <TunerFields tuner={tuner} nudges={false} />
        </div>
        <TunerMessage tuner={tuner} />
      </div>
    );
  }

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
