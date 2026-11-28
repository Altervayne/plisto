// -- Component Imports --
import { QuietButton } from "../../common/QuietButton";
import { Tooltip } from "../../common/Tooltip";

// -- i18n Imports --
import { useLocale, useT } from "../../../i18n";

// -- Style Imports --
import styles from "./OffsetControl.module.css";

/** An offset as the control shows it: signed seconds to the tenth, in the locale's digits. */
export function offsetText(offsetMs: number, locale: string): string {
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
    signDisplay: "exceptZero",
  }).format(offsetMs / 1000);
}

/** "Offset, whole song": steps the file's `[offset:]` line earlier or later by a tenth of a second. */
export function OffsetControl({
  offsetMs,
  disabled,
  onStep,
}: {
  offsetMs: number;
  disabled: boolean;
  onStep: (direction: -1 | 1) => void;
}) {
  const t = useT();
  const locale = useLocale();
  return (
    <span className={styles.offset}>
      <Tooltip label={t((d) => d.lyricsEditor.offsetHint)}>
        <span className={styles.label}>{t((d) => d.lyricsEditor.offsetLabel)}</span>
      </Tooltip>
      <QuietButton
        disabled={disabled}
        aria-label={t((d) => d.lyricsEditor.offsetEarlierLabel)}
        onClick={() => onStep(-1)}
      >
        {t((d) => d.lyricsEditor.offsetEarlier)}
      </QuietButton>
      <b className={`${styles.value} tabular`}>
        {t((d) => d.lyricsEditor.offsetValue, { value: offsetText(offsetMs, locale) })}
      </b>
      <QuietButton
        disabled={disabled}
        aria-label={t((d) => d.lyricsEditor.offsetLaterLabel)}
        onClick={() => onStep(1)}
      >
        {t((d) => d.lyricsEditor.offsetLater)}
      </QuietButton>
    </span>
  );
}
