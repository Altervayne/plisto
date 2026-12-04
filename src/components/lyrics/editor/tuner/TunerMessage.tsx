// -- Icon Imports --
import { Undo2 } from "lucide-react";

// -- Component Imports --
import { Kbd } from "../Kbd";
import { QuietButton } from "../../../common/QuietButton";

// -- Type Imports --
import type { TunerSession } from "./useLineTuner";

// -- i18n Imports --
import { useT } from "../../../../i18n";

// -- Style Imports --
import styles from "./LineTuner.module.css";

/**
 * The tuner's message row: what the last edit did or why it stopped, an Undo beside a note that changed
 * more than the field (a dropped end), and the field keys. The keys drop out at the minimum window height.
 */
export function TunerMessage({ tuner }: { tuner: TunerSession }) {
  const t = useT();
  const { msg } = tuner.edits;
  return (
    <div className={styles.message}>
      <span className={styles.msg} data-tone={msg?.tone} role="status" aria-live="polite">
        {msg?.text}
        {msg?.undoable ? (
          <QuietButton
            tabIndex={-1}
            onMouseDown={() => (tuner.edits.discard.current = true)}
            onClick={() => {
              tuner.edits.undo();
              tuner.edits.discard.current = false;
              tuner.refocus();
            }}
          >
            <Undo2 size={12} strokeWidth={1.8} />
            {t((d) => d.lyricsEditor.undo)}
          </QuietButton>
        ) : null}
      </span>
      <span className={styles.hints} aria-hidden="true">
        <span>
          <Kbd>{t((d) => d.lyricsEditor.keyUp)}</Kbd>
          <Kbd>{t((d) => d.lyricsEditor.keyDown)}</Kbd>
          10 ms
        </span>
        <span>
          <Kbd>{t((d) => d.lyricsEditor.keyShift)}</Kbd>
          100 ms
        </span>
        <span>
          <Kbd>{t((d) => d.lyricsEditor.keyEnter)}</Kbd>
          {t((d) => d.lyricsEditor.tuneApply)}
        </span>
        <span>
          <Kbd>{t((d) => d.lyricsEditor.keyEscape)}</Kbd>
          {t((d) => d.lyricsEditor.tuneRevert)}
        </span>
      </span>
    </div>
  );
}
