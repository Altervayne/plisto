// -- Icon Imports --
import { Heart } from "lucide-react";

// -- Component Imports --
import { Cover } from "../common/Cover/Cover";

// -- Hook Imports --
import { useTrackThumb } from "../covers/useTrackThumb";

// -- Type Imports --
import type { TrackRow } from "../../types";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Style Imports --
import styles from "./FavouritesBox.module.css";

/** How many covers the mosaic holds and how many of the latest hearts the box lists. */
const MOSAIC_SLOTS = 4;
const LATEST_ROWS = 3;

function MosaicCover({ track }: { track: TrackRow }) {
  return <Cover src={useTrackThumb(track.id)} alt="" />;
}

/**
 * The Favourites box: a cover mosaic of the newest hearts beside the count and the latest three, with
 * See all opening the list. The rows carry no heart: the box is the list. With none it keeps blank
 * cover slots and one line inviting the first heart.
 */
export function FavouritesBox({
  favourites,
  onSeeAll,
}: {
  favourites: TrackRow[];
  onSeeAll: () => void;
}) {
  const t = useT();
  const empty = favourites.length === 0;

  return (
    <div className={styles.box}>
      <div className={styles.head}>
        <span className={styles.label}>
          <Heart size={12} strokeWidth={2} aria-hidden="true" />
          {t((d) => d.home.favouritesLabel)}
        </span>
        {empty ? null : (
          <button type="button" className={styles.seeAll} data-arrange-hidden="" onClick={onSeeAll}>
            {t((d) => d.home.seeAll)}
          </button>
        )}
      </div>
      <div className={styles.body}>
        <div className={styles.mosaic} data-empty={empty ? "" : undefined} aria-hidden="true">
          {Array.from({ length: MOSAIC_SLOTS }, (_, i) => (
            favourites[i] ? (
              <MosaicCover key={i} track={favourites[i]} />
            ) : (
              <Cover key={i} src={null} alt="" />
            )
          ))}
        </div>
        <div className={styles.list}>
          {empty ? (
            <>
              <span className={styles.count}>{t((d) => d.home.favouritesEmpty)}</span>
              <span className={styles.invite}>{t((d) => d.home.favouritesInvite)}</span>
            </>
          ) : (
            <>
              <span className={styles.count}>
                {t((d) => d.home.favouritesCount, { n: favourites.length })}
              </span>
              {favourites.slice(0, LATEST_ROWS).map((track) => (
                <div key={track.id} className={styles.row}>
                  <span className={styles.title}>
                    {track.title_edit ?? track.raw_title ?? track.filename}
                  </span>
                  <span className={styles.artist}>{track.artist_edit ?? track.raw_artist ?? ""}</span>
                </div>
              ))}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
