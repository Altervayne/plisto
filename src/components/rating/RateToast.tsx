// -- Framework Imports --
import { useRef } from "react";

// -- Component Imports --
import { Toast } from "../common/Toast/Toast";

// -- State Imports --
import { undoRated, useRateToast } from "../../state/ratings/rateToast";

// -- Type Imports --
import type { Translate } from "../../i18n";
import type { RateNotice } from "../../state/ratings/rateToast";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Style Imports --
import styles from "./RateToast.module.css";

/** The localized line of a notice. */
function noticeText(t: Translate, notice: RateNotice): string {
  const n = notice.count;
  switch (notice.kind) {
    case "rated":
      return t((d) => d.ratings.toast.rated, { n, stars: t((d) => d.ratings.starsCount, { n: notice.stars }) });
    case "cleared":
      return t((d) => d.ratings.toast.cleared, { n });
    case "favourited":
      return t((d) => d.ratings.toast.favourited, { n });
    case "unfavourited":
      return t((d) => d.ratings.toast.unfavourited, { n });
  }
}

/**
 * The pill after a rating or heart over several tracks: what was written, with an Undo that runs the
 * organize store's undo. It sits above the selection bar, which it would otherwise cover. Mount once near the
 * app's overlays. A ref keeps the last line through the fade.
 */
export function RateToast() {
  const { notice, visible } = useRateToast();
  const t = useT();

  const lastLine = useRef("");
  if (visible) lastLine.current = noticeText(t, notice);

  return (
    <Toast visible={visible} className={styles.raised}>
      <span className={styles.text}>{lastLine.current}</span>
      <button type="button" className={styles.undo} onClick={undoRated}>
        {t((d) => d.common.undo)}
      </button>
    </Toast>
  );
}
