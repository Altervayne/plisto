// -- Framework Imports --
import { useCallback, useEffect, useMemo, useState } from "react";
import type { RefObject } from "react";

// -- Component Imports --
import { QuietButton } from "../../common/QuietButton";
import { Tooltip } from "../../common/Tooltip";
import { GenreAddField } from "./GenreAddField";
import { GenreDetail } from "./GenreDetail";
import { GenreIndex } from "./GenreIndex";
import { GenreTools } from "./GenreTools";

// -- Hook Imports --
import { useWriteGate } from "../../organize/useWriteGate";
import { useGenreChange } from "./useGenreChange";
import { usePaneFollow } from "./usePaneFollow";

// -- State Imports --
import { indexSteps, searchGenres, sortGenres } from "../../../state/genres/genreIndex";
import { buildGenreRecords } from "../../../state/genres/genreRecords";
import { useOpenGenre, useOpenGenreId } from "../../../state/genres/store";
import { useAlbums, useMembership, useSingles } from "../../../state/organize/store";
import { useTracks } from "../../../state/store";

// -- Utils Imports --
import { fold } from "../../../lib/fold";
import { neighbourOf } from "./genrePanel";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Type Imports --
import type { GenreSort } from "../../../state/genres/genreIndex";
import type { GenreRecords } from "../../../state/genres/genreRecords";
import type { GenreRow } from "../../../types";
import type { GenreChangeEnd } from "./useGenreChange";

// -- Style Imports --
import styles from "./GenresSection.module.css";

/** A library with fewer genres than this has no search, order or steps: the list reads at a glance. */
const BIG = 20;

/** The view of the index the user set, kept while another section is on show. */
export interface GenreView {
  query: string;
  sort: GenreSort;
}

/**
 * The index beside the genre it has open. The page is the one scroller: the search row sticks to its
 * top and the open genre stays beside the rows in view.
 */
export function GenreBrowser({
  genres,
  view,
  onView,
  viewportRef,
  onAdd,
  onEnd,
}: {
  genres: GenreRow[];
  view: GenreView;
  onView: (view: GenreView) => void;
  viewportRef: RefObject<HTMLDivElement | null>;
  onAdd: (name: string) => void;
  onEnd: (end: GenreChangeEnd) => void;
}) {
  const gate = useWriteGate("albums");
  const t = useT();
  const { query, sort } = view;
  const big = genres.length >= BIG;
  const searching = big && query.trim() !== "";

  const order = big ? sort : "tracks";
  const steps = useMemo(() => (big && !searching ? indexSteps(genres, order) : null), [big, searching, genres, order]);
  const rows = useMemo(
    () => steps?.flatMap((s) => s.genres) ?? searchGenres(sortGenres(genres, order), searching ? query : ""),
    [steps, genres, order, searching, query],
  );

  const heldId = useOpenGenreId();
  const openGenre = useOpenGenre();
  const genre = genres.find((g) => g.id === heldId) ?? sortGenres(genres, "tracks")[0];
  const openId = genre.id;

  const tracks = useTracks();
  const membership = useMembership();
  const albums = useAlbums();
  const singles = useSingles();
  // Until the albums have loaded every track would read as on none.
  const records = useMemo(
    () => (gate.blocked ? new Map<number, GenreRecords>() : buildGenreRecords(tracks, membership, [...albums, ...singles])),
    [gate.blocked, tracks, membership, albums, singles],
  );

  const { browseRef, toolsRef, paneRef, reveal, revealRow, bringUp, toListTop } = usePaneFollow(viewportRef, openId);
  const currentRow = useCallback(
    () => browseRef.current?.querySelector<HTMLElement>("[data-genre][aria-current]"),
    [browseRef],
  );

  const [landed, setLanded] = useState(0);
  const flow = useGenreChange(openId, genres, neighbourOf(openId, rows), (end) => {
    onEnd(end);
    if (end !== "stale") setLanded((n) => n + 1);
  });

  // A list set another way starts from its top, then shows the open genre.
  useEffect(toListTop, [toListTop, query, sort]);
  useEffect(() => revealRow(currentRow()), [revealRow, currentRow, openId, sort]);

  // The buttons of a change are gone once it lands: the focus goes to the genre left open, unless it has
  // already moved elsewhere.
  useEffect(() => {
    const held = document.activeElement;
    if (landed > 0 && (held === document.body || paneRef.current?.contains(held))) {
      currentRow()?.focus({ preventScroll: true });
    }
  }, [landed, currentRow, paneRef]);

  const name = query.trim();
  const fresh = searching && !genres.some((g) => fold(g.name) === fold(name));

  return (
    <div className={styles.browse} ref={browseRef}>
      {big ? (
        <GenreTools
          ref={toolsRef}
          query={query}
          onQuery={(next) => onView({ query: next, sort })}
          sort={sort}
          onSort={(next) => onView({ query, sort: next })}
        />
      ) : null}
      <div className={styles.panes}>
        <GenreIndex
          rows={rows}
          steps={steps}
          sort={sort}
          openId={openId}
          onOpen={openGenre}
          onJump={(mark) => {
            const heading = browseRef.current?.querySelector(`[data-mark="${mark}"]`);
            if (heading) bringUp(heading);
          }}
          foundLine={searching}
          small={!big}
          foot={
            !big ? (
              <GenreAddField onAdd={onAdd} />
            ) : fresh ? (
              <div className={styles.create}>
                <Tooltip label={gate.tip}>
                  <QuietButton disabled={gate.blocked} onClick={() => onAdd(name)}>
                    {t((d) => d.genre.create, { name })}
                  </QuietButton>
                </Tooltip>
              </div>
            ) : null
          }
        />
        <div className={styles.pane} ref={paneRef}>
          <GenreDetail
            genre={genre}
            genres={genres}
            records={records}
            flow={flow}
            onOpen={openGenre}
            onPanel={reveal}
          />
        </div>
      </div>
    </div>
  );
}
