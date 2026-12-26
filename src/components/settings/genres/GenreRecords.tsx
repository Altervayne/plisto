// -- Component Imports --
import { AlbumTile } from "./AlbumTile";

// -- Utils Imports --
import { trackLabel } from "../../finder/finderIndex";
import { formatCount } from "../../../lib/format";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Type Imports --
import type { GenreAlbum, GenreRecords as Records } from "../../../state/genres/genreRecords";

// -- Style Imports --
import styles from "./GenreRecords.module.css";

/** Up to this many records are listed by name; more become a wall of covers. */
const NAMED_MAX = 3;
const WALL_MAX = 15;
const LOOSE_MAX = 4;

/** What a genre is on: its albums and its singles, the most tracks first, then the tracks on neither. */
export function GenreRecords({ records }: { records: Records }) {
  const t = useT();
  const { albums, singles, loose } = records;
  return (
    <>
      <Shelf label={t((d) => d.genres.onAlbums)} items={albums} />
      <Shelf label={t((d) => d.genres.onSingles)} items={singles} />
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

/** One kind of record under its heading; nothing when there is none. */
function Shelf({ label, items }: { label: string; items: GenreAlbum[] }) {
  const t = useT();
  if (items.length === 0) return null;
  return (
    <>
      <h4 className={styles.label}>{label}</h4>
      {items.length > NAMED_MAX ? (
        <>
          <div className={styles.wall}>
            {items.slice(0, WALL_MAX).map(({ album }) => (
              <AlbumTile key={album.id} album={album} />
            ))}
          </div>
          <More n={items.length - WALL_MAX} />
        </>
      ) : (
        <div className={styles.named}>
          {items.map(({ album }) => (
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
    </>
  );
}

function More({ n }: { n: number }) {
  return n > 0 ? <p className={styles.more}>+{formatCount(n)}</p> : null;
}
