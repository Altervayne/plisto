// -- Icon Imports --
import { Layers } from "lucide-react";

// -- Component Imports --
import { QuietButton } from "../common/QuietButton";

// -- Utils Imports --
import { batchExpiryDays, batchLine, batchState } from "../../lib/keptBatches";
import type { KeptBatch } from "../../lib/keptBatches";

// -- i18n Imports --
import { useLocale, useT } from "../../i18n";

// -- Style Imports --
import styles from "./KeptBackupRow.module.css";

/** A batch this close to expiring reads as a warning. */
const SOON_DAYS = 3;

/**
 * One stamp batch: its name, file count and size, the time left on its earliest file, and Put back and
 * Discard, each behind a confirm. A batch whose originals are all gone can only be discarded, which clears
 * it from the list; one left only on an offline folder cannot be acted on.
 */
export function KeptBatchRow({
  batch,
  nowMs,
  disabled,
  onPutBack,
  onDiscard,
}: {
  batch: KeptBatch;
  nowMs: number;
  disabled: boolean;
  onPutBack: () => void;
  onDiscard: () => void;
}) {
  const t = useT();
  const locale = useLocale();
  const state = batchState(batch);
  const days = batchExpiryDays(batch, nowMs);
  const soon = days != null && days <= SOON_DAYS;

  const meta =
    state === "offline"
      ? t((d) => d.fileWrites.kept.offlinePill)
      : state === "missing"
        ? t((d) => d.fileWrites.kept.missingPill)
        : t((d) => d.fileWrites.kept.batchMeta);
  const expiry =
    state === "missing"
      ? null
      : days == null
        ? t((d) => d.fileWrites.kept.untilDiscard)
        : days === 0
          ? t((d) => d.fileWrites.kept.expiresToday)
          : t((d) => d.fileWrites.kept.expiresIn, { n: days });

  return (
    <div className={`${styles.row} ${styles.batch}`}>
      <span className={styles.icon} aria-hidden="true">
        <Layers size={15} strokeWidth={1.8} />
      </span>
      <div className={styles.text}>
        <span className={styles.title}>{batchLine(t, batch, locale)}</span>
        <span className={styles.meta}>{meta}</span>
      </div>
      <span className={soon ? `${styles.expiry} ${styles.soon}` : styles.expiry}>{expiry}</span>
      <span className={styles.actions}>
        {state === "ready" ? (
          <QuietButton onClick={onPutBack} disabled={disabled}>
            {t((d) => d.fileWrites.kept.putBack)}
          </QuietButton>
        ) : null}
        <QuietButton onClick={onDiscard} disabled={disabled || state === "offline"}>
          {t((d) => d.fileWrites.kept.discard)}
        </QuietButton>
      </span>
    </div>
  );
}
