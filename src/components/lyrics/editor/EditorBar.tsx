// -- Framework Imports --
import type { ReactNode } from "react";

// -- Component Imports --
import { SegmentedControl } from "../../common/SegmentedControl";
import { HoldLine } from "./HoldLine";
import { LyricsTransport } from "./LyricsTransport";

// -- Type Imports --
import type { LyricsTransport as Transport } from "./useLyricsTransport";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./EditorBar.module.css";

export type EditorMode = "text" | "timing";

/**
 * The editor's top: a line with the Text and Timing switch, "Not saved" and what the editor's audio does
 * to the user's music, then the transport across the whole width, or `transportSlot` in its place, so the
 * seek bar is as long as the pane allows. Timing is off until the draft has a line to time. `onResume`
 * hands focus back once "Resume my music" leaves with its button. `loopMark` shades the span a line loop plays.
 */
export function EditorBar({
  mode,
  onMode,
  canTime,
  dirty,
  transport,
  onResume,
  transportSlot,
  onPointerSeek,
  loopMark = null,
}: {
  mode: EditorMode;
  onMode: (mode: EditorMode) => void;
  canTime: boolean;
  dirty: boolean;
  transport: Transport;
  onResume: () => void;
  transportSlot?: ReactNode;
  /** Runs once a pointer seek on the transport ends. */
  onPointerSeek?: () => void;
  /** The looping line's span on the seek bar, in play time ms. */
  loopMark?: { fromMs: number; toMs: number } | null;
}) {
  const t = useT();
  return (
    <div className={styles.top}>
      <div className={styles.bar}>
        <SegmentedControl
          small
          label={t((d) => d.lyricsEditor.modeLabel)}
          value={mode}
          onChange={onMode}
          segments={[
            { value: "text", label: t((d) => d.lyricsEditor.modeText) },
            {
              value: "timing",
              label: t((d) => d.lyricsEditor.modeTiming),
              disabled: !canTime,
              hint: canTime ? undefined : t((d) => d.lyricsEditor.timingNeedsLines),
            },
          ]}
        />
        {dirty ? (
          <span className={styles.dirty}>
            <i aria-hidden="true" />
            {t((d) => d.lyricsEditor.notSaved)}
          </span>
        ) : null}
        <span className={styles.grow} />
        <HoldLine source={transport.source} onResume={onResume} />
      </div>
      {transportSlot ?? <LyricsTransport transport={transport} onPointerSeek={onPointerSeek} mark={loopMark} />}
    </div>
  );
}
