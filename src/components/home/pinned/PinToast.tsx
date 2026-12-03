// -- Framework Imports --
import { useRef } from "react";

// -- Component Imports --
import { Toast } from "../../common/Toast/Toast";

// -- State Imports --
import { undoPin, usePinToast } from "../../../state/pins/pinToast";

// -- Type Imports --
import type { Translate } from "../../../i18n";
import type { PinNotice } from "../../../state/pins/pinToast";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./PinToast.module.css";

/** The localized line of a notice. */
export function pinNoticeText(t: Translate, notice: PinNotice): string {
  switch (notice.kind) {
    case "added": {
      const subject = notice.count != null ? t((d) => d.home.pinned.count, { n: notice.count }) : notice.title;
      const line = t((d) => d.home.pinned.toastAdded, { title: subject, box: notice.box });
      const skipped = notice.skipped ?? 0;
      return skipped > 0 ? `${line}. ${t((d) => d.home.pinned.toastSkipped, { n: skipped })}` : line;
    }
    case "already":
      return notice.count != null
        ? t((d) => d.home.pinned.toastAlreadyMany, { n: notice.count, box: notice.box })
        : t((d) => d.home.pinned.toastAlready, { title: notice.title, box: notice.box });
    case "failed":
      return t((d) => d.home.pinned.toastFailed);
    case "removed":
      return t((d) => d.home.pinned.toastRemoved, { title: notice.title, box: notice.box });
    case "copied":
      return t((d) => d.home.pinned.toastCopied, { n: notice.count, playlist: notice.playlist });
    case "addedFrom": {
      const line = t((d) => d.home.pinned.toastAddedFrom, {
        n: notice.count,
        playlist: notice.playlist,
        box: notice.box,
      });
      return notice.skipped > 0 ? `${line} ${t((d) => d.home.pinned.toastSkipped, { n: notice.skipped })}` : line;
    }
    case "allPresent":
      return t((d) => d.home.pinned.toastAllPresent, { playlist: notice.playlist, box: notice.box });
  }
}

/**
 * The pill after a pinned box changes: what was added, removed or copied, with an Undo when the change
 * can be taken back. It sits above the selection bar. Mount once near the app's overlays; a ref keeps the
 * last line through the fade.
 */
export function PinToast() {
  const { notice, visible, undoable } = usePinToast();
  const t = useT();

  const lastLine = useRef("");
  const lastUndo = useRef(false);
  if (visible) {
    lastLine.current = pinNoticeText(t, notice);
    lastUndo.current = undoable;
  }

  return (
    <Toast visible={visible} className={styles.raised}>
      <span className={styles.text}>{lastLine.current}</span>
      {lastUndo.current ? (
        <button type="button" className={styles.undo} onClick={undoPin}>
          {t((d) => d.common.undo)}
        </button>
      ) : null}
    </Toast>
  );
}
