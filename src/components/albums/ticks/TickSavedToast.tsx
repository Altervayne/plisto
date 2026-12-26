// -- Framework Imports --
import { useEffect } from "react";

// -- Component Imports --
import { QuietButton } from "../../common/QuietButton";
import { Toast } from "../../common/Toast/Toast";

// -- State Imports --
import { useGenreTickStore } from "../../../state/organize/genreTickStore";
import { useOrganizeStore, useUndo } from "../../../state/organize/store";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./GenreTickView.module.css";

/** How long the notice stays. */
const SHOW_MS = 6000;

/** "Genres saved" with its Undo, up only while that save is still the step an undo would take back. */
export function TickSavedToast() {
  const t = useT();
  const undo = useUndo();
  const saved = useGenreTickStore((s) => s.saved);
  const clear = useGenreTickStore((s) => s.clearSaved);
  const onTop = useOrganizeStore((s) => saved !== null && s.past[s.past.length - 1] === saved);

  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(clear, SHOW_MS);
    return () => clearTimeout(timer);
  }, [saved, clear]);

  return (
    <Toast visible={onTop} className={styles.toast}>
      <span>{t((d) => d.genreTicks.saved)}</span>
      <QuietButton
        onClick={() => {
          void undo();
          clear();
        }}
      >
        {t((d) => d.common.undo)}
      </QuietButton>
    </Toast>
  );
}
