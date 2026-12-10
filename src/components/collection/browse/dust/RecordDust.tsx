// -- Framework Imports --
import { memo, useState } from "react";
import type { CSSProperties } from "react";

// -- Utils Imports --
import { DUST } from "./dustLevel";
import { HEAVY_SPECKS, LIGHT_SPECKS, dustVariant } from "./dustTexture";

// -- Style Imports --
import styles from "./RecordDust.module.css";

/**
 * Dust over a sleeve's art: a faint film and the light specks, with the heavy specks fading in as the
 * level climbs. A wipe lifts the specks off under a passing sheen; a record already wiped when it mounts
 * shows clean straight away, so the sweep plays only on the record Play was pressed on.
 */
export const RecordDust = memo(function RecordDust({
  albumId,
  level,
  wiped,
}: {
  albumId: number;
  /** From `DUST.lightLevel` (light) to 1 (heavy). */
  level: number;
  wiped: boolean;
}) {
  const [dustyAtMount] = useState(!wiped);
  if (!dustyAtMount) return null;
  const { index, mirror } = dustVariant(albumId);
  const heavy = Math.max(0, Math.min(1, (level - DUST.lightLevel) / (1 - DUST.lightLevel)));
  const style = { "--dust": level.toFixed(3), "--heavy": heavy.toFixed(3) } as CSSProperties;

  return (
    <span
      className={styles.dust}
      data-wiped={wiped ? "" : undefined}
      data-mirror={mirror ? "" : undefined}
      style={style}
      aria-hidden="true"
    >
      <span className={styles.film} />
      <span className={styles.specks} style={{ backgroundImage: LIGHT_SPECKS[index] }} />
      {heavy > 0 ? (
        <span className={`${styles.specks} ${styles.heavy}`} style={{ backgroundImage: HEAVY_SPECKS[index] }} />
      ) : null}
      <span className={styles.sheen} />
    </span>
  );
});
