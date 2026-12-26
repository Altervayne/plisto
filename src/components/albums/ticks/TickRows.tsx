// -- Framework Imports --
import { Fragment } from "react";

// -- State Imports --
import { useGenreTickStore } from "../../../state/organize/genreTickStore";

// -- Utils Imports --
import { groupByDisc } from "../albumLayout";
import { formatDuration } from "../../../lib/format";

// -- Unit Imports --
import {
  genresAfter,
  isTicked,
  shownRows,
  tickRow,
  tickState,
  toggleRows,
} from "../../../state/organize/genreTicks";

// -- Type Imports --
import type { TickDraft } from "../../../state/organize/genreTicks";
import type { AlbumTrackRow } from "../../../types";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./GenreTickView.module.css";

/**
 * The album's tracks as checkboxes for the open genre, a disc heading ticking its disc. Under each title
 * stand the genres the track will hold, an added one in the accent and a removed one struck through.
 */
export function TickRows({
  draft,
  tracks,
  nameOf,
}: {
  draft: TickDraft;
  tracks: AlbumTrackRow[];
  nameOf: (key: number) => string;
}) {
  const t = useT();
  const patch = useGenreTickStore((s) => s.patch);
  const shown = new Set(shownRows(draft, tracks));
  const discs = groupByDisc(tracks);

  const held = (row: AlbumTrackRow) => {
    const after = genresAfter(draft, row);
    const parts = [
      ...row.genre_ids.map((id) =>
        after.includes(id) ? <span key={id}>{nameOf(id)}</span> : <s key={id}>{nameOf(id)}</s>,
      ),
      ...after
        .filter((id) => !row.genre_ids.includes(id))
        .map((id) => <ins key={id}>{nameOf(id)}</ins>),
    ];
    if (parts.length === 0) return <em>{t((d) => d.genreTicks.noGenre)}</em>;
    return parts.map((part, i) => (
      <Fragment key={part.key}>
        {i > 0 ? ", " : null}
        {part}
      </Fragment>
    ));
  };

  return (
    <div className={styles.list} role="group" aria-label={nameOf(draft.open)}>
      {discs.map(({ disc, rows }) => {
        const listed = rows.filter((r) => shown.has(r));
        if (listed.length === 0) return null;
        return (
          <Fragment key={disc}>
            {discs.length > 1 ? (
              <button
                type="button"
                role="checkbox"
                aria-checked={tickState(draft, listed)}
                className={styles.disc}
                data-tick-item=""
                onClick={() => patch((d) => toggleRows(d, tracks, listed))}
              >
                <span className={styles.box} aria-hidden="true" />
                {t((d) => d.albums.discLabel, { n: disc })}
              </button>
            ) : null}
            {listed.map((row) => (
              <button
                key={row.track_id}
                type="button"
                role="checkbox"
                aria-checked={isTicked(draft, row)}
                className={styles.row}
                data-tick-item=""
                onClick={(e) => {
                  const { shiftKey } = e;
                  patch((d) => tickRow(d, tracks, row.track_id, shiftKey));
                }}
              >
                <span className={styles.box} aria-hidden="true" />
                <span className={styles.no}>{rows.indexOf(row) + 1}</span>
                <span className={styles.main}>
                  <b>{row.title_override ?? row.raw_title ?? row.filename}</b>
                  <span className={styles.held}>{held(row)}</span>
                </span>
                <span className={styles.time}>{formatDuration(row.duration_secs)}</span>
              </button>
            ))}
          </Fragment>
        );
      })}
    </div>
  );
}
