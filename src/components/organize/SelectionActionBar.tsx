// -- Framework Imports --
import { useRef, useState } from "react";

// -- Hook Imports --
import { useMountTransition } from "../../hooks/useMountTransition";
import { useWriteGate } from "./useWriteGate";

// -- Component Imports --
import { FoldedActions } from "../common/ActionFold/FoldedActions";
import { PrimaryButton } from "../common/PrimaryButton";
import { QuietButton } from "../common/QuietButton";
import { Tooltip } from "../common/Tooltip";
import { AlbumPicker } from "./AlbumPicker";
import { PlaylistPicker } from "../playlists/PlaylistPicker";
import { reportPlaylistFailure } from "../playlists/reportPlaylistFailure";
import { ExtractPanel } from "../extract/ExtractPanel";
import { BulkEditPanel } from "./BulkEditPanel";
import { CleanTitlesPanel } from "./CleanTitlesPanel";
import { SelectionRatePopover } from "../rating/SelectionRatePopover";
import { ratingFoldActions } from "../rating/ratingFoldActions";

// -- Hook Imports --
import { useSelectionRating } from "../rating/useSelectionRating";

// -- State Imports --
import { useAppStore, useTracks } from "../../state/store";
import {
  useAlbums,
  useAssignTracks,
  useClearSelection,
  useCreateAlbum,
  useCreateSingle,
  useLoadOrganization,
  useResetHistory,
  useSelection,
} from "../../state/organize/store";
import {
  useAddTracksToPlaylist,
  useCreatePlaylist,
  usePlaylists,
} from "../../state/playlists/store";
import { usePlayerActions, usePlayerEnabled } from "../../state/player/store";
import { announceAfterBlock } from "../../state/player/queueToast";
import { openStampSheet } from "../../state/fileWrites/store";
import { useStampFiles } from "../../state/preferences/store";

// -- Type Imports --
import type { FoldAction } from "../common/ActionFold/FoldedActions";
import type { ExtractTrack } from "../extract/ExtractPanel";

// -- Utils Imports --
import { suggestAlbumFields } from "../../state/organize/suggestFields";
import { isNotReady } from "../../lib/ipc";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Style Imports --
import styles from "./SelectionActionBar.module.css";

/** The bar's exit before it unmounts, matching --dur-fast on the exit keyframe. */
const EXIT_MS = 120;

/** The margin the bar keeps from the content edge, both sides together. */
const BAR_INSET = 48;

/**
 * The floating action bar over a track selection, shown only while tracks are selected: a quiet count at
 * the left, then the actions in hairline-parted groups on one line, the lowest-priority ones folding into a
 * trailing More menu on a narrow window, and Clear always visible. Create seeds the album from the selection's shared raw tags, then clears the selection and hands
 * the new album id up; on failure it keeps the selection and says so. Make single fans the selection out
 * one-to-one - N tracks become N singles - then hands the new ids up. Add-to-album opens a picker. All
 * three reach the backend through the store.
 */
export function SelectionActionBar({
  onCreated,
  onMadeSingles,
}: {
  onCreated: (albumId: number) => void;
  onMadeSingles: (ids: number[]) => void;
}) {
  const selection = useSelection();
  const tracks = useTracks();
  const albums = useAlbums();
  const createAlbum = useCreateAlbum();
  const createSingle = useCreateSingle();
  const assignTracks = useAssignTracks();
  const clearSelection = useClearSelection();
  const loadOrganization = useLoadOrganization();
  const resetHistory = useResetHistory();
  const playlists = usePlaylists();
  const createPlaylist = useCreatePlaylist();
  const addTracksToPlaylist = useAddTracksToPlaylist();
  const { addToQueue, playNext } = usePlayerActions();
  const playerEnabled = usePlayerEnabled();
  const albumsGate = useWriteGate("albums");
  const playlistsGate = useWriteGate("playlists");
  const stampFiles = useStampFiles();
  const rating = useSelectionRating(selection);
  const t = useT();

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [playlistPickerOpen, setPlaylistPickerOpen] = useState(false);
  const [rateOpen, setRateOpen] = useState(false);
  // The extractor opens over a snapshot of the selection, so it holds its result even after the apply
  // clears the selection out from under the bar.
  const [extractTracks, setExtractTracks] = useState<ExtractTrack[] | null>(null);
  // The bulk editor opens over its own snapshot of the selected ids, holding them through the apply
  // that clears the selection.
  const [bulkEditIds, setBulkEditIds] = useState<number[] | null>(null);
  // The title cleaner opens over a snapshot of each selected track's resolved title, so it holds its
  // diff through the apply that clears the selection.
  const [cleanTracks, setCleanTracks] = useState<{ id: number; title: string }[] | null>(null);

  // Hold the bar through its exit after the selection clears, and keep the last count so the fade shows
  // the tally it had rather than a bare zero.
  const bar = useMountTransition(selection.size > 0, EXIT_MS);
  const lastCount = useRef(0);
  if (selection.size > 0) lastCount.current = selection.size;

  // Stays mounted while the extractor, the bulk editor or the title cleaner is open, so the bar itself
  // hides on a cleared selection but the modal keeps its summary.
  if (!bar.mounted && !extractTracks && !bulkEditIds && !cleanTracks) return null;

  const selectedIds = [...selection];

  const onCreate = async () => {
    setError(null);
    setBusy(true);
    try {
      const rows = tracks.filter((t) => selection.has(t.id));
      const albumId = await createAlbum(suggestAlbumFields(rows), selectedIds);
      clearSelection();
      onCreated(albumId);
    } catch (e) {
      // A refusal before the albums loaded is no failure: the control says so on its own.
      if (!isNotReady(e)) setError(t((d) => d.selection.createError));
    } finally {
      setBusy(false);
    }
  };

  const onMakeSingles = async () => {
    setError(null);
    setBusy(true);
    try {
      // One-to-one fan-out: each selected track becomes its own standalone single, in selection order.
      const ids: number[] = [];
      for (const trackId of selectedIds) ids.push(await createSingle(trackId));
      clearSelection();
      onMadeSingles(ids);
    } catch (e) {
      if (!isNotReady(e)) setError(t((d) => d.singles.makeError));
    } finally {
      setBusy(false);
    }
  };

  const onChoose = (albumId: number) => {
    assignTracks(albumId, selectedIds);
    clearSelection();
    setPickerOpen(false);
  };

  // Add the selection to an existing playlist, then clear it. The picker holds a snapshot of the ids, so
  // clearing after does not undo the add.
  const onChoosePlaylist = (playlistId: number) => {
    addTracksToPlaylist(playlistId, selectedIds).catch(reportPlaylistFailure);
    clearSelection();
    setPlaylistPickerOpen(false);
  };

  // Create a playlist from the typed name, add the selection to it, then clear.
  const onCreatePlaylist = async (name: string) => {
    try {
      const playlistId = await createPlaylist(name);
      await addTracksToPlaylist(playlistId, selectedIds);
      clearSelection();
    } catch {
      reportPlaylistFailure();
    }
    setPlaylistPickerOpen(false);
  };

  // Append the selection to the queue in the library's canonical order. The Files surface is a folder
  // browser with no single on-screen order the bar can read, so this ordering is the deterministic one it
  // offers. Hidden while the player is off, like the row menus.
  const onAddToQueue = () => {
    addToQueue(
      tracks.filter((track) => selection.has(track.id)).map((track) => track.id),
      { kind: "files" },
    );
  };

  // The same selection and order, inserted after the playing track.
  const onPlayNext = () => {
    announceAfterBlock(
      playNext(
        tracks.filter((track) => selection.has(track.id)).map((track) => track.id),
        { kind: "files" },
      ),
    );
  };

  // Snapshots the selection into the extractor: each track keyed by id, its display path preferred over
  // the source path for the hover.
  const openExtract = () => {
    setExtractTracks(
      tracks
        .filter((track) => selection.has(track.id))
        .map((track) => ({
          id: track.id,
          filename: track.filename,
          path: track.display_path ?? track.source_path,
        })),
    );
  };

  // Snapshots the selected ids into the bulk editor, so the apply that clears the selection does not
  // pull them out from under the open panel.
  const openBulkEdit = () => {
    setBulkEditIds(selectedIds);
  };

  // Snapshots each selected track's resolved title (edit over raw) into the title cleaner, so the apply
  // that clears the selection does not pull the diff out from under the open panel.
  const openCleanTitles = () => {
    setCleanTracks(
      tracks
        .filter((track) => selection.has(track.id))
        .map((track) => ({ id: track.id, title: track.title_edit ?? track.raw_title ?? "" })),
    );
  };

  // After a bulk apply, pull the fresh tracks and membership so the new tags show, drop the undo stack
  // (the apply wrote outside the command engine, so a stale inverse must never replay), then clear.
  const onExtractApplied = () => {
    void useAppStore.getState().loadTracks();
    void loadOrganization();
    resetHistory();
    clearSelection();
  };

  const createLabel = t((d) => d.selection.createAlbum);
  const playNextLabel = t((d) => d.player.playNext);
  const queueLabel = t((d) => d.player.addToQueue);
  const makeLabel = t((d) => d.singles.make, { n: lastCount.current });
  const addToAlbumLabel = t((d) => d.selection.addToAlbum);
  const addToPlaylistLabel = t((d) => d.playlists.addTo);
  const extractLabel = t((d) => d.extract.action);
  const editTagsLabel = t((d) => d.selection.editTags);
  const cleanLabel = t((d) => d.selection.cleanTitles);
  const writeTagsLabel = t((d) => d.fileWrites.entry.barAction);

  // Opens the tag-write sheet over the selected ids.
  const openWriteTags = () => {
    const trackIds = tracks.filter((track) => selection.has(track.id)).map((track) => track.id);
    openStampSheet({ kind: "tracks", trackIds });
  };

  const openAlbumPicker = () => {
    setPlaylistPickerOpen(false);
    setRateOpen(false);
    setPickerOpen((open) => !open);
  };
  const openPlaylistPicker = () => {
    setPickerOpen(false);
    setRateOpen(false);
    setPlaylistPickerOpen((open) => !open);
  };

  const openRate = () => {
    setPickerOpen(false);
    setPlaylistPickerOpen(false);
    setRateOpen((open) => !open);
  };

  // The bar's actions in display order, grouped for the hairlines; the keep rank says what folds into
  // More last. The player actions drop out while the player is off.
  const actions: FoldAction[] = [
    ...(playerEnabled
      ? [
          {
            id: "next",
            keep: 2,
            group: 1,
            label: playNextLabel,
            onSelect: onPlayNext,
            node: <QuietButton onClick={onPlayNext}>{playNextLabel}</QuietButton>,
          },
          {
            id: "queue",
            keep: 5,
            group: 1,
            label: queueLabel,
            onSelect: onAddToQueue,
            node: <QuietButton onClick={onAddToQueue}>{queueLabel}</QuietButton>,
          },
        ]
      : []),
    {
      id: "create",
      keep: 1,
      group: 2,
      label: createLabel,
      onSelect: () => void onCreate(),
      disabled: busy || albumsGate.blocked,
      node: (
        <Tooltip label={albumsGate.tip}>
          <PrimaryButton onClick={() => void onCreate()} disabled={busy || albumsGate.blocked}>
            {createLabel}
          </PrimaryButton>
        </Tooltip>
      ),
    },
    {
      id: "single",
      keep: 8,
      group: 2,
      label: makeLabel,
      onSelect: () => void onMakeSingles(),
      disabled: busy || albumsGate.blocked,
      node: (
        <Tooltip label={albumsGate.tip}>
          <QuietButton onClick={() => void onMakeSingles()} disabled={busy || albumsGate.blocked}>
            {makeLabel}
          </QuietButton>
        </Tooltip>
      ),
    },
    {
      id: "album",
      keep: 7,
      group: 2,
      label: addToAlbumLabel,
      onSelect: openAlbumPicker,
      disabled: albumsGate.blocked,
      node: (
        <Tooltip label={albumsGate.tip}>
          <QuietButton onClick={openAlbumPicker} disabled={albumsGate.blocked}>
            {addToAlbumLabel}
          </QuietButton>
        </Tooltip>
      ),
    },
    {
      id: "playlist",
      keep: 9,
      group: 3,
      label: addToPlaylistLabel,
      onSelect: openPlaylistPicker,
      disabled: playlistsGate.blocked,
      node: (
        <Tooltip label={playlistsGate.tip}>
          <QuietButton onClick={openPlaylistPicker} disabled={playlistsGate.blocked}>
            {addToPlaylistLabel}
          </QuietButton>
        </Tooltip>
      ),
    },
    {
      id: "extract",
      keep: 10,
      group: 4,
      label: extractLabel,
      onSelect: openExtract,
      node: <QuietButton onClick={openExtract}>{extractLabel}</QuietButton>,
    },
    {
      id: "tags",
      keep: 6,
      group: 4,
      label: editTagsLabel,
      onSelect: openBulkEdit,
      node: <QuietButton onClick={openBulkEdit}>{editTagsLabel}</QuietButton>,
    },
    {
      id: "clean",
      keep: 11,
      group: 4,
      label: cleanLabel,
      onSelect: openCleanTitles,
      node: <QuietButton onClick={openCleanTitles}>{cleanLabel}</QuietButton>,
    },
    ...(stampFiles
      ? [
          {
            id: "stamp",
            keep: 12,
            group: 5,
            label: writeTagsLabel,
            onSelect: openWriteTags,
            node: <QuietButton onClick={openWriteTags}>{writeTagsLabel}</QuietButton>,
          },
        ]
      : []),
    ...ratingFoldActions(t, rating, rateOpen, openRate),
  ];

  return (
    <>
      {bar.mounted ? (
        <>
          {pickerOpen ? (
            <AlbumPicker albums={albums} onChoose={onChoose} onClose={() => setPickerOpen(false)} />
          ) : null}

          {playlistPickerOpen ? (
            <PlaylistPicker
              playlists={playlists}
              onChoose={onChoosePlaylist}
              onCreate={(name) => void onCreatePlaylist(name)}
              onClose={() => setPlaylistPickerOpen(false)}
            />
          ) : null}

          {rateOpen ? (
            <SelectionRatePopover
              tracks={rating.rateable}
              onRate={(stars) => void rating.rate(stars)}
              onClose={() => setRateOpen(false)}
            />
          ) : null}

          <div
            className={styles.bar}
            data-state={bar.state}
            role="toolbar"
            aria-label={t((d) => d.selection.actions)}
          >
            <div className={styles.summary}>
              <span className={styles.count}>{lastCount.current}</span>
              <span className={styles.label}>{t((d) => d.selection.selected)}</span>
            </div>

            {error ? <span className={styles.error}>{error}</span> : null}

            <FoldedActions
              actions={actions}
              trailing={<QuietButton onClick={() => clearSelection()}>{t((d) => d.common.clear)}</QuietButton>}
              separators
              up
              inset={BAR_INSET}
            />
          </div>
        </>
      ) : null}

      {extractTracks ? (
        <ExtractPanel
          tracks={extractTracks}
          onClose={() => setExtractTracks(null)}
          onApplied={onExtractApplied}
        />
      ) : null}

      {bulkEditIds ? (
        <BulkEditPanel
          trackIds={bulkEditIds}
          onClose={() => setBulkEditIds(null)}
          onApplied={onExtractApplied}
        />
      ) : null}

      {cleanTracks ? (
        <CleanTitlesPanel
          tracks={cleanTracks}
          onClose={() => setCleanTracks(null)}
          onApplied={onExtractApplied}
        />
      ) : null}
    </>
  );
}
