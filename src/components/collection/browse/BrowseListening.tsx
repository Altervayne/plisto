// -- State Imports --
import { useBrowseSnippetStore } from "../../../state/collection/browseSnippet";

// -- Utils Imports --
import { formatDuration } from "../../../lib/format";
import { LINGER } from "./linger/lingerTiming";

// -- Type Imports --
import type { CSSProperties } from "react";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./BrowseListening.module.css";

/**
 * The listening pill on the focused cover while its snippet sounds: moving bars, the track and where it
 * starts, and a progress line along the cover's foot. Its opacity follows the snippet's envelope through
 * CSS timed from the same tunables. The spoken "Previewing" line lives with the view, outside the listbox.
 * Reduced motion keeps the fades and the progress, and stills the bars.
 */
export function BrowseListening({ albumId }: { albumId: number }) {
  const t = useT();
  const view = useBrowseSnippetStore((s) => (s.view?.albumId === albumId ? s.view : null));
  if (!view) return null;
  const style = {
    "--len": `${view.lengthSecs}s`,
    "--in": `${LINGER.fadeInMs}ms`,
    "--tail": `${Math.min(LINGER.tailMs, view.lengthSecs * 1000)}ms`,
    "--leave": `${LINGER.leaveFadeMs}ms`,
  } as CSSProperties;

  return (
    <span
      key={view.token}
      className={styles.listening}
      data-leaving={view.leaving ? "" : undefined}
      data-reduced-fade=""
      style={style}
      aria-hidden="true"
    >
      <span className={styles.pill} data-reduced-fade="">
        <span className={styles.bars}>
          <i />
          <i />
          <i />
          <i />
        </span>
        <span className={styles.text}>
          {view.number != null ? <span className={styles.no}>{view.number}</span> : null}
          {view.title}
          <span className={styles.from}>
            {t((d) => d.collection.browseListenFrom, { time: formatDuration(view.startSecs) })}
          </span>
        </span>
      </span>
      <span className={styles.progress} data-reduced-fade="" />
    </span>
  );
}
