// -- Component Imports --
import { QuietButton } from "../common/QuietButton";

// -- State Imports --
import { useSetLyricsFiles } from "../../state/preferences/store";

// -- Hook Imports --
import { useLyricsShift } from "./useLyricsShift";

// -- Type Imports --
import type { ShiftFailure } from "../../lib/lyricsShift";
import type { Translate } from "../../i18n";

// -- i18n Imports --
import { useLocale, useT } from "../../i18n";

// -- Style Imports --
import styles from "./TrimStage.module.css";

type Why = "changed" | "denied" | "busy" | "offline" | "missing" | "unavailable" | "other";

// The refusal's reason, folding the kinds the lyrics write never reports into `other`.
function whyOf(failure: ShiftFailure): Why {
  switch (failure) {
    case "changed":
    case "denied":
    case "offline":
    case "missing":
    case "unavailable":
      return failure;
    case "busy":
    case "scan":
    case "fileWrite":
      return "busy";
    default:
      return "other";
  }
}

function whyText(t: Translate, failure: ShiftFailure): string {
  const why = whyOf(failure);
  return t((d) => d.fileWrites.trim.shift.why[why]);
}

/**
 * The trim receipt's lyrics shift: after a trim that cut `headSecs` from the start, a synced lyrics file
 * beside the track can move back by the same amount. Shows nothing when there is no such file. A
 * refusal says why on the receipt; with the Lyrics files switch off it offers "Allow and shift".
 */
export function LyricsShiftOffer({ trackId, headSecs }: { trackId: number; headSecs: number }) {
  const t = useT();
  const locale = useLocale();
  const enable = useSetLyricsFiles();
  const ms = Math.max(0, Math.round(headSecs * 1000));
  const { state, shift, undo, reread } = useLyricsShift(trackId, ms);
  if (state.phase === "hidden") return null;
  const undoFailure = state.phase === "shifted" ? state.undoFailure : null;
  const n = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(ms / 1000);

  return (
    <div className={styles.shift}>
      {state.phase === "offer" ? (
        <p className={`${styles.line} ${styles.dim}`}>{t((d) => d.fileWrites.trim.shift.hint, { n })}</p>
      ) : null}
      {state.phase === "running" ? (
        <p className={`${styles.line} ${styles.dim}`}>{t((d) => d.fileWrites.trim.shift.running)}</p>
      ) : null}
      {state.phase === "shifted" ? (
        <p className={styles.line}>{t((d) => d.fileWrites.trim.shift.done, { n })}</p>
      ) : null}
      {state.phase === "shifted" && state.reencoded ? (
        <p className={`${styles.line} ${styles.dim}`}>{t((d) => d.fileWrites.trim.shift.reencoded)}</p>
      ) : null}
      {undoFailure ? (
        <p className={styles.warn}>
          {t((d) => d.fileWrites.trim.shift.undoFailed, {
            reason: whyText(t, undoFailure),
          })}
        </p>
      ) : null}
      {state.phase === "failed" ? (
        <p className={styles.warn}>
          {state.failure === "off"
            ? t((d) => d.fileWrites.trim.shift.off)
            : t((d) => d.fileWrites.trim.shift.failed, {
                reason: whyText(t, state.failure),
              })}
        </p>
      ) : null}
      <div className={styles.actions}>
        {state.phase === "offer" ? (
          <QuietButton onClick={() => void shift()}>{t((d) => d.fileWrites.trim.shift.offer, { n })}</QuietButton>
        ) : null}
        {state.phase === "failed" && state.failure === "off" ? (
          <QuietButton onClick={() => void shift(enable)}>{t((d) => d.fileWrites.trim.shift.allow)}</QuietButton>
        ) : null}
        {state.phase === "failed" && state.failure !== "off" && state.failure !== "changed" ? (
          <QuietButton onClick={() => void shift()}>{t((d) => d.fileWrites.trim.shift.offer, { n })}</QuietButton>
        ) : null}
        {state.phase === "failed" && state.failure === "changed" ? (
          <QuietButton onClick={() => void reread()}>{t((d) => d.fileWrites.trim.shift.reread)}</QuietButton>
        ) : null}
        {state.phase === "shifted" ? (
          <QuietButton onClick={() => void undo()}>{t((d) => d.fileWrites.trim.shift.undo)}</QuietButton>
        ) : null}
      </div>
    </div>
  );
}
