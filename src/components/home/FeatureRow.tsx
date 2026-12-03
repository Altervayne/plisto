// -- Framework Imports --
import { useEffect, useMemo } from "react";

// -- Component Imports --
import { ItemCover } from "./items/ItemCover";

// -- State Imports --
import { useGenres, useLoadGenres } from "../../state/organize/store";

// -- Unit Imports --
import { featureLine, itemLabel } from "./items/homeItem";

// -- Utils Imports --
import { formatDuration, formatTotalLength } from "../../lib/format";

// -- Type Imports --
import type { GenreRow } from "../../types";
import type { HomeItem } from "./items/homeItem";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Style Imports --
import styles from "./FeatureRow.module.css";

// The most genre pills a caption shows before they crowd the row.
const MAX_GENRES = 3;

/**
 * A wide feature row: the cover leads at the left bound to the row height, a rich caption fills the slack
 * - title and artist over a context line and length, with the item's genres anchored to the caption's
 * foot so the space beside a tall cover reads full. The context defaults to the item's own reading: a
 * track's album, a container's kind, count and year. Without `onActivate`, or for a gone item, the cover
 * rests static.
 */
export function FeatureRow({
  item,
  context,
  disc,
  onActivate,
}: {
  item: HomeItem;
  context?: string;
  disc: boolean;
  onActivate?: (item: HomeItem) => void;
}) {
  const t = useT();
  const genres = useGenres();
  const loadGenres = useLoadGenres();
  const live = onActivate != null && !item.gone;

  // Pull the genre vocabulary once in case Organize never opened, then resolve the item's ids to names.
  useEffect(() => {
    void loadGenres();
  }, [loadGenres]);
  const genreNames = useMemo(() => {
    const byId = new Map(genres.map((g) => [g.id, g] as const));
    return item.genreIds
      .map((id) => byId.get(id))
      .filter((g): g is GenreRow => g !== undefined)
      .slice(0, MAX_GENRES)
      .map((g) => g.name);
  }, [genres, item.genreIds]);

  const line = context ?? featureLine(item, t);
  const length =
    item.durationSecs == null
      ? ""
      : item.kind === "album"
        ? formatTotalLength(item.durationSecs, t)
        : formatDuration(item.durationSecs);
  const cover = <ItemCover item={item} variant="feature" disc={disc && live} />;

  return (
    <div className={styles.feature}>
      {live ? (
        <button
          type="button"
          className={styles.coverButton}
          aria-label={itemLabel(item, t)}
          onClick={() => onActivate(item)}
        >
          {cover}
        </button>
      ) : (
        <div className={styles.coverRest}>{cover}</div>
      )}
      <div className={styles.caption}>
        <span className={styles.title}>{item.title}</span>
        {item.artist ? <span className={styles.artist}>{item.artist}</span> : null}
        <div className={styles.meta}>
          {line ? <span className={styles.why}>{line}</span> : null}
          <span className={styles.duration}>{length}</span>
        </div>
        {genreNames.length > 0 ? (
          <div className={styles.genres}>
            {genreNames.map((name) => (
              <span key={name} className={styles.genre}>
                {name}
              </span>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
