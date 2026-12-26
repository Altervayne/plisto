// -- Component Imports --
import { GenreAdder } from "../common/GenreAdder";
import { Tooltip } from "../common/Tooltip/Tooltip";

// -- State Imports --
import { useAlbumTracks, useGenres } from "../../state/organize/store";
import { useGenreTickStore } from "../../state/organize/genreTickStore";

// -- Unit Imports --
import { tally } from "../../state/organize/genreTicks";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Style Imports --
import styles from "./GenrePills.module.css";

/**
 * The album's genres as what its tracks hold: a solid pill when every track has it, with a count when
 * only some do. Nothing here writes: a pill, or a genre picked in the adder, opens the tick view on it.
 */
export function GenrePills({ albumId }: { albumId: number }) {
  const tracks = useAlbumTracks(albumId);
  const genres = useGenres();
  const begin = useGenreTickStore((s) => s.begin);
  const beginName = useGenreTickStore((s) => s.beginName);
  const t = useT();

  const held = tally(tracks);
  const byId = new Map(genres.map((g) => [g.id, g.name]));
  const onAll = held.filter((g) => g.count === tracks.length).map((g) => g.id);

  return (
    <div className={styles.row}>
      {held.map(({ id, count }) => {
        const name = byId.get(id);
        if (name === undefined) return null;
        const partial = count < tracks.length;
        return (
          <Tooltip key={id} label={t((d) => d.genreTicks.ofTracks, { k: count, n: tracks.length })}>
            <button
              type="button"
              className={partial ? `${styles.pill} ${styles.partial}` : styles.pill}
              onClick={() => begin(albumId, id)}
            >
              {name}
              {partial ? <span className={styles.count}>{count}</span> : null}
            </button>
          </Tooltip>
        );
      })}

      {tracks.length > 0 ? (
        <div className={styles.adder}>
          <GenreAdder
            genres={genres}
            exclude={onAll}
            onPick={(id) => begin(albumId, id)}
            onCreate={(name) => beginName(albumId, name)}
            placeholder={t((d) => d.albums.addGenre)}
          />
        </div>
      ) : null}
    </div>
  );
}
