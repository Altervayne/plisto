// -- Icon Imports --
import { Heart, Pin } from "lucide-react";

// -- State Imports --
import { useFavourites } from "../../state/ratings/favourites";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Style Imports --
import styles from "./FavouritesRow.module.css";

/**
 * The Favourites list pinned first in Playlists: a heart tile, the name over a line saying it follows
 * the hearts, and the pinned track count. It is derived, so it has no rename, delete or menu. With no
 * favourites the line invites the first heart, so the list is discoverable before it has anything in it.
 */
export function FavouritesRow({ onOpen }: { onOpen: () => void }) {
  const t = useT();
  const count = useFavourites().length;

  return (
    <div className={styles.row}>
      <span className={styles.tile} aria-hidden="true">
        <Heart size={20} strokeWidth={1.8} />
      </span>
      <div className={styles.main}>
        <button type="button" className={styles.name} onClick={onOpen}>
          {t((d) => d.playlists.favourites.title)}
        </button>
        <span className={styles.caption}>
          {count === 0
            ? t((d) => d.playlists.favourites.emptyCaption)
            : t((d) => d.playlists.favourites.caption)}
        </span>
      </div>
      <span className={styles.count}>
        <Pin size={12} strokeWidth={1.8} aria-hidden="true" />
        {t((d) => d.playlists.trackCount, { n: count })}
      </span>
    </div>
  );
}
