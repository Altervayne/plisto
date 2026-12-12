// -- Framework Imports --
import { useRef } from "react";

// -- Component Imports --
import { Toast } from "../../common/Toast/Toast";

// -- State Imports --
import { undoCover, useCoverToast } from "../../../state/covers/coverToast";

// -- Type Imports --
import type { Translate } from "../../../i18n";
import type { CoverNotice } from "../../../state/covers/coverToast";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./CoverToast.module.css";

/** The localized line of a notice. */
function noticeText(t: Translate, notice: CoverNotice): string {
  switch (notice.kind) {
    case "fromFile":
      return t((d) => d.coverLibrary.toast.fromFile, { file: notice.file });
    case "picked":
      return t((d) => d.coverLibrary.toast.picked, { name: notice.name });
    case "cleared":
      return t((d) => d.coverLibrary.toast.cleared);
    case "artBack":
      return t((d) => d.coverLibrary.toast.artBack);
    case "kept":
      return t((d) => d.coverLibrary.toast.kept[notice.item], { name: notice.name });
  }
}

/**
 * The pill after a cover change: what was set, with an Undo that runs the organize store's undo. Mount
 * once near the app's overlays. A ref keeps the last line through the fade.
 */
export function CoverToast() {
  const { notice, visible } = useCoverToast();
  const t = useT();

  const lastLine = useRef("");
  if (visible) lastLine.current = noticeText(t, notice);

  return (
    <Toast visible={visible}>
      <span className={styles.text}>{lastLine.current}</span>
      <button type="button" className={styles.undo} onClick={undoCover}>
        {t((d) => d.common.undo)}
      </button>
    </Toast>
  );
}
