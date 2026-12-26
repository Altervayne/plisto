/*
 * The pure side of stamp backups on the Kept backups sheet: a batch's files fold into one group, a group
 * reads as ready, missing or offline, and the put-back result becomes one line. A trim backup stays a
 * single row.
 */

// -- Utils Imports --
import { formatBytes, formatShortDate } from "./format";

// -- Type Imports --
import type { Translate } from "../i18n";
import type { Locale } from "../i18n/types";
import type { KeptBackup, KeptPutBackOutcome } from "../types";

/** The files one stamp batch kept: every original written by the same run. */
export interface KeptBatch {
  batchId: number;
  label: string | null;
  backups: KeptBackup[];
  /** Bytes of the originals still on disk. */
  size: number;
  /** When the batch was written, epoch ms: its oldest backup. */
  keptAt: number;
  /** The earliest expiry of its files, epoch ms; null when none expires. */
  expiresAt: number | null;
}

/** A row of the sheet: one trim backup, or one stamp batch. */
export type KeptGroup = { kind: "single"; backup: KeptBackup } | { kind: "batch"; batch: KeptBatch };

/** How a batch stands: some original is on disk, all are gone, or the ones left sit on an offline folder. */
export type KeptBatchState = "ready" | "missing" | "offline";

/** Folds stamp backups into one group per batch, placed where the batch's first file sits. */
export function groupKept(backups: readonly KeptBackup[]): KeptGroup[] {
  const groups: KeptGroup[] = [];
  const open = new Map<number, KeptBatch>();
  for (const backup of backups) {
    if (backup.kind !== "stamp") {
      groups.push({ kind: "single", backup });
      continue;
    }
    let batch = open.get(backup.batchId);
    if (!batch) {
      batch = {
        batchId: backup.batchId,
        label: backup.batchLabel,
        backups: [],
        size: 0,
        keptAt: backup.keptAt,
        expiresAt: null,
      };
      open.set(backup.batchId, batch);
      groups.push({ kind: "batch", batch });
    }
    batch.backups.push(backup);
    if (backup.state !== "missing") batch.size += backup.size;
    batch.keptAt = Math.min(batch.keptAt, backup.keptAt);
    if (backup.expiresAt != null) batch.expiresAt = Math.min(batch.expiresAt ?? backup.expiresAt, backup.expiresAt);
  }
  return groups;
}

/** A batch with any file on disk is ready; with none on disk it is offline if any sits offline, else missing. */
export function batchState(batch: KeptBatch): KeptBatchState {
  if (batch.backups.some((b) => b.state === "kept")) return "ready";
  return batch.backups.some((b) => b.state === "offline") ? "offline" : "missing";
}

/** Whole days until a batch's earliest file expires: null when none expires, 0 when one goes today. */
export function batchExpiryDays(batch: KeptBatch, nowMs: number): number | null {
  if (batch.expiresAt == null) return null;
  return Math.max(0, Math.ceil((batch.expiresAt - nowMs) / 86_400_000));
}

/** The batch's name, or the date it was written when it has none. */
export function batchName(t: Translate, batch: KeptBatch, locale: Locale): string {
  return batch.label ?? t((d) => d.fileWrites.kept.batchFallback, { date: formatShortDate(batch.keptAt / 1000, locale) });
}

/** The batch row's title: its name, file count and size. */
export function batchLine(t: Translate, batch: KeptBatch, locale: Locale): string {
  return t((d) => d.fileWrites.kept.batchLine, {
    label: batchName(t, batch, locale),
    n: batch.backups.length,
    size: formatBytes(batch.size),
  });
}

/** The line left after a put back: what went back, then what was left as it is and what had no backup. */
export function putBackNotice(t: Translate, outcome: KeptPutBackOutcome): string {
  const parts = [
    outcome.restored > 0
      ? t((d) => d.fileWrites.kept.putBackDone, { n: outcome.restored })
      : t((d) => d.fileWrites.kept.putBackNone),
    outcome.changed > 0 ? t((d) => d.fileWrites.kept.putBackChanged, { n: outcome.changed }) : null,
    outcome.missing > 0 ? t((d) => d.fileWrites.kept.putBackMissing, { n: outcome.missing }) : null,
    (outcome.inUse ?? 0) > 0
      ? t((d) => d.fileWrites.kept.putBackInUse, { n: outcome.inUse ?? 0 })
      : null,
    (outcome.failed ?? 0) > 0
      ? t((d) => d.fileWrites.kept.putBackBlocked, { n: outcome.failed ?? 0 })
      : null,
  ];
  return parts.filter((part): part is string => part != null).join(" ");
}
