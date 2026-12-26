// -- Framework Imports --
import { useEffect, useRef } from "react";

// -- Component Imports --
import { Cover } from "../../common/Cover/Cover";
import { GenreAdder } from "../../common/GenreAdder";
import { PrimaryButton } from "../../common/PrimaryButton";
import { QuietButton } from "../../common/QuietButton";
import { Tooltip } from "../../common/Tooltip/Tooltip";

// -- Hook Imports --
import { useAlbumCover } from "../useAlbumCover";
import { useWriteGate } from "../../organize/useWriteGate";

// -- State Imports --
import { addGenreName, openGenreTab, useGenreTickStore } from "../../../state/organize/genreTickStore";

// -- Unit Imports --
import {
  bareCount,
  changedRows,
  shownRows,
  tabChanged,
  tabCount,
  tickState,
  toggleBare,
  toggleRows,
} from "../../../state/organize/genreTicks";

// -- Type Imports --
import type { TickDraft } from "../../../state/organize/genreTicks";
import type { AlbumRow, AlbumTrackRow, GenreRow } from "../../../types";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./GenreTickView.module.css";

/**
 * The bar over the ticks: the album with Cancel and Save, or the question asked on leaving in that same
 * line; then a tab per genre and the controls that act on the rows in view.
 */
export function TickBar({
  album,
  draft,
  tracks,
  genres,
  nameOf,
}: {
  album: AlbumRow;
  draft: TickDraft;
  tracks: AlbumTrackRow[];
  genres: GenreRow[];
  nameOf: (key: number) => string;
}) {
  const t = useT();
  const { src } = useAlbumCover(album.id);
  const gate = useWriteGate("albums");
  const asking = useGenreTickStore((s) => s.asking);
  const saving = useGenreTickStore((s) => s.saving);
  const failed = useGenreTickStore((s) => s.failed);
  const { patch, cancel, stay, discard, save } = useGenreTickStore.getState();

  // Focus starts on the open tab, and the question takes it while it is asked.
  const tabsRef = useRef<HTMLDivElement>(null);
  const stayRef = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (asking) stayRef.current?.querySelector("button")?.focus();
    else tabsRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus({ preventScroll: true });
  }, [asking]);

  const changed = changedRows(draft, tracks).length;
  const shown = shownRows(draft, tracks);
  const bare = bareCount(draft, tracks);
  const count = tabCount(draft, tracks, draft.open);
  const drafted = Object.entries(draft.names).map(([key, name]) => ({
    id: Number(key),
    name,
    track_count: 0,
  }));

  const saveButton = (
    <Tooltip label={gate.tip}>
      <PrimaryButton onClick={() => void save()} disabled={changed === 0 || saving || gate.blocked}>
        {t((d) => d.genreTicks.save)}
      </PrimaryButton>
    </Tooltip>
  );

  return (
    <div className={styles.bar}>
      <div className={styles.head}>
        <div className={styles.cover}>
          <Cover src={src} />
        </div>
        {asking ? (
          <>
            <span className={styles.ask} role="status">
              {t((d) => d.genreTicks.askSave, { n: changed })}
            </span>
            <span ref={stayRef} className={styles.answers}>
              <QuietButton onClick={stay}>{t((d) => d.genreTicks.keepEditing)}</QuietButton>
              <QuietButton onClick={discard}>{t((d) => d.genreTicks.discard)}</QuietButton>
              {saveButton}
            </span>
          </>
        ) : (
          <>
            <span className={styles.id}>
              <b>{album.title ?? t((d) => d.albums.untitled)}</b>
              <span aria-live="polite">
                {changed > 0 ? t((d) => d.genreTicks.changed, { n: changed }) : album.album_artist}
              </span>
            </span>
            <QuietButton onClick={cancel} disabled={saving}>
              {t((d) => d.common.cancel)}
            </QuietButton>
            {saveButton}
          </>
        )}
      </div>

      {failed ? (
        <p className={styles.failed} role="alert">
          {t((d) => (failed === "stale" ? d.genreTicks.stale : d.genreTicks.failed))}
        </p>
      ) : null}

      <div className={styles.tabs} ref={tabsRef}>
        <div className={styles.tablist} role="tablist" aria-label={t((d) => d.albums.genres)}>
          {draft.tabs.map((key) => (
            <button
              key={key}
              type="button"
              role="tab"
              className={styles.tab}
              aria-selected={key === draft.open}
              tabIndex={key === draft.open ? 0 : -1}
              onClick={() => openGenreTab(key)}
            >
              {nameOf(key)}
              <span className={styles.tabCount}>{tabCount(draft, tracks, key)}</span>
              {tabChanged(draft, tracks, key) ? <i className={styles.moved} aria-hidden="true" /> : null}
            </button>
          ))}
        </div>
        <div className={styles.adder}>
          <GenreAdder
            genres={[...genres, ...drafted]}
            exclude={draft.tabs}
            onPick={openGenreTab}
            onCreate={addGenreName}
            placeholder={t((d) => d.albums.addGenre)}
          />
        </div>
      </div>

      <div className={styles.tools}>
        <span className={styles.toolCount}>
          {count > 0
            ? t((d) => d.genreTicks.ofTracks, { k: count, n: tracks.length })
            : t((d) => d.genreTicks.whichTracks)}
        </span>
        <QuietButton onClick={() => patch((d) => toggleRows(d, tracks, shownRows(d, tracks)))}>
          {tickState(draft, shown) === true
            ? t((d) => d.genreTicks.clearAll)
            : t((d) => d.genreTicks.selectAll)}
        </QuietButton>
        <span className={styles.grow} />
        {bare > 0 || draft.only ? (
          <QuietButton onClick={() => patch((d) => toggleBare(d, tracks))}>
            {draft.only ? t((d) => d.genreTicks.showAll) : t((d) => d.genreTicks.without, { n: bare })}
          </QuietButton>
        ) : null}
      </div>
    </div>
  );
}
