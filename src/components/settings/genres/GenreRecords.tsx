// -- Component Imports --
import { AlbumTile } from "./AlbumTile";

// -- Utils Imports --
import { trackLabel } from "../../finder/finderIndex";
import { formatCount } from "../../../lib/format";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Type Imports --
import type { GenreRecords as Records } from "../../../state/genres/genreRecords";

// -- Style Imports --
import styles from "./GenreRecords.module.css";

/** Up to this many albums are listed by name; more become a wall of covers. */
const NAMED_MAX = 3;
const WALL_MAX = 15;
const LOOSE_MAX = 4;

/** What a genre is on: its albums, the most tracks first, then the tracks that sit on none. */
export function GenreRecords({ records }: { records: Records }) {
  const t = useT();
  const { albums, loose } = records;
  return (
    <>
      {albums.length > 0 ? <h4 className={styles.label}>{t((d) => d.genres.onAlbums)}</h4> : null}
      {albums.length > NAMED_MAX ? (
        <>
          <div className={styles.wall}>
            {albums.slice(0, WALL_MAX).map(({ album }) => (
              <AlbumTile key={album.id} album={album} />
            ))}
          </div>
          <More n={albums.length - WALL_MAX} />
        </>
      ) : (
        <div className={styles.named}>
          {albums.map(({ album }) => (
            <div key={album.id} className={styles.record}>
              <AlbumTile album={album} />
              <div className={styles.lines}>
                <b>{album.title ?? t((d) => d.albums.untitled)}</b>
                {album.album_artist ? <span>{album.album_artist}</span> : null}
              </div>
            </div>
          ))}
        </div>
      )}
      {loose.length > 0 ? (
        <>
          <h4 className={styles.label}>{t((d) => d.genres.noAlbum)}</h4>
          <div className={styles.loose}>
            {loose.slice(0, LOOSE_MAX).map((track) => (
              <div key={track.id} className={styles.lines}>
                <b>{trackLabel(track)}</b>
                <span>{track.artist_edit ?? track.raw_artist}</span>
              </div>
            ))}
          </div>
          <More n={loose.length - LOOSE_MAX} />
        </>
      ) : null}
    </>
  );
}

function More({ n }: { n: number }) {
  return n > 0 ? <p className={styles.more}>+{formatCount(n)}</p> : null;
}
