// -- Framework Imports --
import type { ReactNode } from "react";

// -- Icon Imports --
import { Heart } from "lucide-react";

// -- Component Imports --
import { ScrollArea } from "../../../common/ScrollArea/ScrollArea";

// -- Utils Imports --
import { formatDuration } from "../../../../lib/format";

// -- Type Imports --
import type { MemberRating } from "./sleeveHistory";
import type { AlbumTrackRow } from "../../../../types";

// -- i18n Imports --
import { useT } from "../../../../i18n";

// -- Style Imports --
import styles from "./Sleeve.module.css";

/**
 * The right page of the open gatefold: Tracks, numbered through the album, each with its heart and
 * length, scrolling within the page when the album is long; the note sits at its foot.
 */
export function SleeveRightPage({
  tracks,
  ratings,
  note = null,
}: {
  tracks: readonly AlbumTrackRow[];
  /** Each track's heart and stars, in track order; empty until the ratings load. */
  ratings: readonly MemberRating[];
  note?: ReactNode;
}) {
  const t = useT();
  return (
    <div className={`${styles.page} ${styles.right}`}>
      <section className={styles.tracks}>
        <h4>{t((d) => d.comfort.sleeve.tracks)}</h4>
        <ScrollArea className={styles.trackScroll} edgeFade>
          <ol>
            {tracks.map((row, i) => (
              <li key={row.track_id}>
                <span className={styles.no}>{i + 1}</span>
                <span className={styles.name}>{row.title_override ?? row.raw_title ?? row.filename}</span>
                {ratings[i]?.favourite ? (
                  <Heart className={styles.heart} size={12} strokeWidth={2} fill="currentColor" aria-hidden="true" />
                ) : null}
                <span className={styles.length}>{formatDuration(row.duration_secs)}</span>
              </li>
            ))}
          </ol>
        </ScrollArea>
      </section>
      {note}
    </div>
  );
}
