// -- Component Imports --
import { CoverStrip } from "./AlbumTile";
import { ChangeConfirm, MergeSentence } from "./ChangeConfirm";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Type Imports --
import type { KeyboardEvent } from "react";
import type { GenreRecords } from "../../../state/genres/genreRecords";
import type { GenreRow } from "../../../types";
import type { GenreChangeFlow } from "./useGenreChange";

// -- Style Imports --
import styles from "./GenrePanels.module.css";

/** Two close names side by side with their covers: one is chosen to keep, the other merges into it. */
export function MergeLines({
  flow,
  pair,
  keepId,
  onKeep,
  records,
}: {
  flow: GenreChangeFlow;
  /** The open genre, then the close one. */
  pair: [GenreRow, GenreRow];
  keepId: number;
  onKeep: (id: number) => void;
  records: Map<number, GenreRecords>;
}) {
  const t = useT();
  const [into, from] = pair[0].id === keepId ? pair : [pair[1], pair[0]];

  // With two names every arrow goes to the other one, and the choice follows the focus.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!e.key.startsWith("Arrow")) return;
    e.preventDefault();
    e.currentTarget.querySelector<HTMLElement>('[aria-checked="false"]')?.focus();
    onKeep(from.id);
  };

  return (
    <div className={styles.panel} data-panel="">
      <p className={styles.label}>{t((d) => d.genres.keepName)}</p>
      <div role="radiogroup" aria-label={t((d) => d.genres.keepName)} onKeyDown={onKeyDown}>
        {pair.map((genre) => (
          <button
            key={genre.id}
            type="button"
            role="radio"
            aria-checked={genre.id === keepId}
            tabIndex={genre.id === keepId ? 0 : -1}
            className={styles.keep}
            onClick={() => onKeep(genre.id)}
            disabled={flow.pending}
          >
            <span className={styles.dot} />
            <span className={styles.name}>{genre.name}</span>
            <CoverStrip albums={records.get(genre.id)?.albums ?? []} />
            <span className={styles.count}>{t((d) => d.genres.tracks, { n: genre.track_count })}</span>
          </button>
        ))}
      </div>
      <ChangeConfirm
        flow={flow}
        sentence={<MergeSentence from={from} into={into} tracks={flow.impact?.tracks ?? from.track_count} />}
      />
    </div>
  );
}
