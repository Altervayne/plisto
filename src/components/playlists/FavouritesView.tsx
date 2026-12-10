// -- Framework Imports --
import { useEffect, useState } from "react";
import type { CSSProperties } from "react";

// -- Component Imports --
import { Breadcrumb } from "../files/Breadcrumb";
import { Resizer } from "../common/Resizer/Resizer";
import { PrimaryButton } from "../common/PrimaryButton";
import { QuietButton } from "../common/QuietButton";
import { TrackGrid } from "../tracks/TrackGrid";
import { TrackDetail } from "../tracks/TrackDetail";
import { ProjectionPending } from "../organize/ProjectionPending";

// -- Icon Imports --
import { Heart, ListPlus, Play, Shuffle } from "lucide-react";

// -- Hook Imports --
import { useDrawerResize } from "../common/Resizer/useDrawerResize";
import { useWriteGate } from "../organize/useWriteGate";
import { reportPlaylistFailure } from "./reportPlaylistFailure";

// -- State Imports --
import {
  useAddTracksToPlaylist,
  useCreatePlaylist,
  useRemovePlaylist,
} from "../../state/playlists/store";
import { usePlaylistsStatus } from "../../state/projectionStatus";
import { usePlayerActions, usePlayerEnabled } from "../../state/player/store";
import {
  playableFavouriteIds,
  saveFavouritesAsPlaylist,
  shuffleStartIndex,
  useFavourites,
} from "../../state/ratings/favourites";

// -- Utils Imports --
import { favouriteColumns } from "../tracks/trackColumns";
import { formatTotalLength, presentSeconds } from "../../lib/format";

// -- Type Imports --
import type { Crumb } from "../../state/files/folderTree";
import type { GridSort } from "../../state/store";
import type { PlaybackSource, PlayFrom } from "../../types";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Style Imports --
import styles from "./FavouritesView.module.css";

const NEWEST_FIRST: GridSort = [{ id: "favourite_at", desc: true }];

// Where a play from Favourites came from, for the play log.
const FAVOURITES_FROM: PlayFrom = { kind: "favourites" };

/**
 * The Favourites list opened like a playlist: a breadcrumb back to the list, a header with Play, Shuffle
 * and Save as playlist, then the hearted tracks newest first on the shared track grid with its peek. The
 * list is derived, so un-hearting a row takes it out. Gone favourites stay listed, dimmed; Play, Shuffle
 * and Save as playlist skip them. Shuffle turns the global shuffle on and starts on a random track. The
 * playback source is a named lone-track source: a new source kind would reach the persisted resume state.
 */
export function FavouritesView({ onBack }: { onBack: () => void }) {
  const t = useT();
  const status = usePlaylistsStatus();
  const favourites = useFavourites();
  const actions = usePlayerActions();
  const playerEnabled = usePlayerEnabled();
  const createPlaylist = useCreatePlaylist();
  const addTracks = useAddTracksToPlaylist();
  const removePlaylist = useRemovePlaylist();
  const gate = useWriteGate("playlists");
  const { width, containerRef, resizer } = useDrawerResize();

  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<GridSort>(NEWEST_FIRST);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  // A saved snapshot goes stale the moment the list changes, so the confirmation clears with it.
  const idsKey = favourites.map((track) => track.id).join(",");
  useEffect(() => setSaved(false), [idsKey]);

  const playableIds = playableFavouriteIds(favourites);
  const seconds = presentSeconds(favourites);
  const nothingToPlay = playableIds.length === 0;
  const empty = favourites.length === 0;
  const selected = favourites.find((track) => track.id === selectedId) ?? null;
  const title = t((d) => d.playlists.favourites.title);
  const crumbs: Crumb[] = [
    { id: "playlists", name: t((d) => d.playlists.nav) },
    { id: "favourites", name: title },
  ];
  const source: PlaybackSource = {
    kind: "single",
    id: playableIds[0] ?? -1,
    label: t((d) => d.playlists.favourites.sourceName),
  };

  const onShuffle = () => {
    actions.setShuffle(true);
    actions.play(playableIds, shuffleStartIndex(playableIds.length), source, undefined, FAVOURITES_FROM);
  };

  const onSave = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const id = await saveFavouritesAsPlaylist(
        favourites,
        title,
        new Date(),
        createPlaylist,
        addTracks,
        removePlaylist,
      );
      setSaved(id != null);
    } catch {
      reportPlaylistFailure();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={styles.view}>
      <div className={styles.crumbs}>
        <Breadcrumb
          crumbs={crumbs}
          atRoot={false}
          onNavigate={(id) => {
            if (id === "playlists") onBack();
          }}
          onUp={onBack}
        />
      </div>

      <div
        className={styles.body}
        ref={containerRef}
        style={{ "--drawer-width": `${width}px` } as CSSProperties}
      >
        <div className={styles.main}>
          <header className={styles.header}>
            <span className={styles.cover} aria-hidden="true">
              <Heart size={52} strokeWidth={1.4} />
            </span>
            <div className={styles.meta}>
              <h1 className={styles.title}>{title}</h1>
              <span className={styles.about}>
                {t((d) => d.playlists.trackCount, { n: favourites.length })}
                {seconds > 0 ? ` \u00b7 ${formatTotalLength(seconds, t)}` : null}
                {". "}
                {empty
                  ? t((d) => d.playlists.favourites.emptyAbout)
                  : t((d) => d.playlists.favourites.about)}
              </span>
              <div className={styles.actions}>
                {playerEnabled ? (
                  <>
                    <PrimaryButton
                      onClick={() => actions.play(playableIds, 0, source, undefined, FAVOURITES_FROM)}
                      disabled={nothingToPlay}
                    >
                      <Play size={15} strokeWidth={2} fill="currentColor" aria-hidden="true" />
                      {t((d) => d.player.play)}
                    </PrimaryButton>
                    <QuietButton onClick={onShuffle} disabled={nothingToPlay}>
                      <Shuffle size={15} strokeWidth={1.8} aria-hidden="true" />
                      {t((d) => d.player.shuffle)}
                    </QuietButton>
                  </>
                ) : null}
                <QuietButton
                  onClick={() => void onSave()}
                  disabled={nothingToPlay || saving || gate.blocked}
                  title={gate.tip}
                >
                  <ListPlus size={15} strokeWidth={1.8} aria-hidden="true" />
                  {saved
                    ? t((d) => d.playlists.favourites.saved)
                    : t((d) => d.playlists.favourites.saveAsPlaylist)}
                </QuietButton>
              </div>
            </div>
          </header>

          {status !== "ready" ? (
            <ProjectionPending state={status} />
          ) : empty ? (
            <div className={styles.empty}>
              <span className={styles.emptyTile} aria-hidden="true">
                <Heart size={34} strokeWidth={1.4} />
              </span>
              <b className={styles.emptyTitle}>{t((d) => d.playlists.favourites.emptyTitle)}</b>
              <span>{t((d) => d.playlists.favourites.emptyLine)}</span>
            </div>
          ) : (
            <TrackGrid
              tracks={favourites}
              columns={favouriteColumns}
              enableFacets={false}
              source={source}
              from={FAVOURITES_FROM}
              sort={sort}
              onSortChange={setSort}
              search={search}
              onSearchChange={setSearch}
              selectedId={selectedId}
              onSelect={(track) => setSelectedId(track.id)}
            />
          )}
        </div>

        {selected ? (
          <div className={styles.panel}>
            <Resizer resizer={resizer} />
            <TrackDetail track={selected} onClose={() => setSelectedId(null)} />
          </div>
        ) : null}
      </div>
    </div>
  );
}
