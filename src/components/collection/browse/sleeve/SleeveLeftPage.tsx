// -- Framework Imports --
import type { Ref } from "react";

// -- Icon Imports --
import { Heart, RefreshCw, Star } from "lucide-react";

// -- Component Imports --
import { Cover } from "../../../common/Cover/Cover";

// -- Type Imports --
import type { CreditRow } from "./sleeveCredits";
import type { HistoryRow, SleeveHistoryView } from "./sleeveHistory";

// -- i18n Imports --
import { useT } from "../../../../i18n";

// -- Style Imports --
import styles from "./Sleeve.module.css";

function RowIcon({ icon }: { icon: HistoryRow["icon"] }) {
  if (icon === "heart") {
    return <Heart className={styles.heart} size={12} strokeWidth={2} fill="currentColor" aria-hidden="true" />;
  }
  if (icon === "star") return <Star size={12} strokeWidth={2} fill="currentColor" aria-hidden="true" />;
  return null;
}

/**
 * The left page of the open gatefold: a head with the small cover, the title and "artist - year" and the
 * turn-back button, then Credits and Your history. A credit still being read from the files holds its
 * row with a quiet bar. An album never played shows a kind sentence in place of a table of zeros.
 */
export function SleeveLeftPage({
  title,
  byline,
  coverSrc,
  credits,
  history,
  turnRef,
  onTurnBack,
}: {
  title: string;
  /** "Artist - year", either part dropped when the album does not carry it. */
  byline: string;
  coverSrc: string | null;
  credits: CreditRow[];
  history: SleeveHistoryView;
  turnRef?: Ref<HTMLButtonElement>;
  onTurnBack: () => void;
}) {
  const t = useT();
  return (
    <div className={`${styles.page} ${styles.left}`}>
      <div className={styles.head}>
        <div className={styles.headArt}>
          <Cover src={coverSrc} />
        </div>
        <div className={styles.headText}>
          <h3>{title}</h3>
          {byline ? <p>{byline}</p> : null}
        </div>
        <button
          ref={turnRef}
          type="button"
          className={styles.turn}
          aria-label={t((d) => d.comfort.sleeve.turnBack)}
          onClick={onTurnBack}
        >
          <RefreshCw size={16} strokeWidth={2} />
        </button>
      </div>
      {credits.length > 0 ? (
        <section>
          <h4>{t((d) => d.comfort.sleeve.credits)}</h4>
          <dl>
            {credits.map((row) => (
              <div key={row.key}>
                <dt>{row.label}</dt>
                <dd aria-busy={row.value == null ? true : undefined}>
                  {row.value ?? <span className={styles.pending} />}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}
      <section>
        <h4>{t((d) => d.comfort.sleeve.history)}</h4>
        {history.never ? (
          <div className={styles.kind}>
            <span className={styles.ghostRecord} aria-hidden="true" />
            <b>{t((d) => d.comfort.sleeve.notPlayed)}</b>
            {t((d) => d.comfort.sleeve.notPlayedLine)}
          </div>
        ) : null}
        <dl>
          {history.rows.map((row) => (
            <div key={row.key}>
              <dt>{row.label}</dt>
              <dd>
                <RowIcon icon={row.icon} />
                {row.value}
              </dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
