// -- Component Imports --
import { useAlbumCover } from "../../albums/useAlbumCover";
import { Cover } from "../../common/Cover/Cover";
import { Tooltip } from "../../common/Tooltip";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Type Imports --
import type { AlbumRow } from "../../../types";
import type { GenreRecords } from "../../../state/genres/genreRecords";

// -- Style Imports --
import styles from "./GenreRecords.module.css";

/** An album's cover alone, named on hover. */
export function AlbumTile({ album }: { album: AlbumRow }) {
  const { src } = useAlbumCover(album.id, "thumb");
  const t = useT();
  const title = album.title ?? t((d) => d.albums.untitled);
  const name = album.album_artist ? `${title} - ${album.album_artist}` : title;
  return (
    <Tooltip label={name}>
      <div>
        <Cover src={src} alt={name} />
      </div>
    </Tooltip>
  );
}

const STRIP_MAX = 3;

/** The first covers of a genre in one small line, albums before singles, to tell two close names apart. */
export function CoverStrip({ records }: { records: GenreRecords | undefined }) {
  const albums = records ? [...records.albums, ...records.singles] : [];
  return (
    <div className={styles.strip}>
      {albums.slice(0, STRIP_MAX).map(({ album }) => (
        <AlbumTile key={album.id} album={album} />
      ))}
    </div>
  );
}
