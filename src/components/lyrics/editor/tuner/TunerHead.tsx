// -- Framework Imports --
import { useRef } from "react";

// -- Icon Imports --
import { ChevronDown, ChevronUp, Redo2, Undo2 } from "lucide-react";

// -- Component Imports --
import { IconButton } from "../../../common/IconButton";
import { Tooltip } from "../../../common/Tooltip";
import { ZoomControl } from "../../../splice/ZoomControl";

// -- Hook Imports --
import { usePlayFrame } from "../usePlayFrame";

// -- Utils Imports --
import { stampLabel } from "../../../../lib/lyrics/draftModel";

// -- Type Imports --
import type { TunerSession } from "./useLineTuner";

// -- i18n Imports --
import { useT } from "../../../../i18n";

// -- Style Imports --
import styles from "./LineTuner.module.css";

/**
 * The tuner's head row: the bound line, a play-time pill when the file carries an offset, the play head's
 * reading, undo and redo, the zoom and the fold. Folded, it is the whole tuner: one bar naming the line,
 * with the chevron that opens it. Inline in the Words pass the open row above already names the line, so
 * the text and the fold are left out. The head's reading is written straight onto the DOM each frame.
 */
export function TunerHead({ tuner }: { tuner: TunerSession }) {
  const t = useT();
  const { line, folded, edits } = tuner;
  const readRef = useRef<HTMLSpanElement | null>(null);
  usePlayFrame(!folded && tuner.transport.sounding, tuner.transport.positionMs, (pos) => {
    if (readRef.current) readRef.current.textContent = t((d) => d.lyricsEditor.tuneHead, { time: stampLabel(pos) });
  });
  const label = line ? t((d) => d.lyricsEditor.lineLabel, { n: line.n }) : "";
  const text = line ? (line.gap ? t((d) => d.lyricsEditor.gap) : line.text) : "";

  if (folded) {
    return (
      <div className={styles.head}>
        <span className={styles.label}>{t((d) => d.lyricsEditor.tuneTitle)}</span>
        <span className={styles.text} dir="auto">
          {label ? `${label} - ${text}` : ""}
        </span>
        <IconButton tabIndex={-1} aria-label={t((d) => d.lyricsEditor.tuneOpen)} onClick={tuner.toggleFold}>
          <ChevronUp size={16} strokeWidth={1.8} />
        </IconButton>
      </div>
    );
  }

  return (
    <div className={styles.head}>
      <span className={styles.label}>{label}</span>
      <span className={styles.text} dir="auto">
        {tuner.inline ? null : text}
      </span>
      {tuner.offsetMs !== 0 ? (
        <Tooltip label={t((d) => d.lyricsEditor.tunePlayTimeHint)}>
          <span className={styles.pill}>{t((d) => d.lyricsEditor.tunePlayTime)}</span>
        </Tooltip>
      ) : null}
      <span ref={readRef} className={styles.read} aria-hidden="true" />
      <Tooltip label={`${t((d) => d.lyricsEditor.undo)} (Ctrl+Z)`}>
        <IconButton
          tabIndex={-1}
          aria-label={t((d) => d.lyricsEditor.undo)}
          onMouseDown={() => (edits.discard.current = true)}
          aria-disabled={!tuner.canUndo || undefined}
          onClick={() => {
            if (!tuner.canUndo) return;
            edits.undo();
            edits.discard.current = false;
            tuner.refocus();
          }}
        >
          <Undo2 size={14} strokeWidth={1.8} />
        </IconButton>
      </Tooltip>
      <Tooltip label={`${t((d) => d.lyricsEditor.redo)} (Ctrl+Y)`}>
        <IconButton
          tabIndex={-1}
          aria-label={t((d) => d.lyricsEditor.redo)}
          onMouseDown={() => (edits.discard.current = true)}
          aria-disabled={!tuner.canRedo || undefined}
          onClick={() => {
            if (!tuner.canRedo) return;
            edits.redo();
            edits.discard.current = false;
            tuner.refocus();
          }}
        >
          <Redo2 size={14} strokeWidth={1.8} />
        </IconButton>
      </Tooltip>
      <ZoomControl
        state={tuner.zoom}
        untabbable
        fitLabel={t((d) => d.lyricsEditor.tuneFitLine)}
        onZoomIn={() => {
          tuner.zoomIn();
          tuner.refocus();
        }}
        onZoomOut={() => {
          tuner.zoomOut();
          tuner.refocus();
        }}
        onFit={() => {
          tuner.fit();
          tuner.refocus();
        }}
      />
      {tuner.inline ? null : (
        <IconButton tabIndex={-1} aria-label={t((d) => d.lyricsEditor.tuneFold)} onClick={tuner.toggleFold}>
          <ChevronDown size={16} strokeWidth={1.8} />
        </IconButton>
      )}
    </div>
  );
}
