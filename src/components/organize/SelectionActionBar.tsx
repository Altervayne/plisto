// -- Framework Imports --
import { useRef, useState } from "react";

// -- Hook Imports --
import { useMountTransition } from "../../hooks/useMountTransition";
import { useWriteGate } from "./useWriteGate";
import { useSelectionWrites } from "./useSelectionWrites";
import { useSelectionPopovers } from "./useSelectionPopovers";
import { useSelectionPanels } from "./useSelectionPanels";
import { useSelectionRating } from "../rating/useSelectionRating";
import { usePinGate } from "../home/pinned/pinMenuEntry";

// -- Component Imports --
import { FoldedActions } from "../common/ActionFold/FoldedActions";
import { QuietButton } from "../common/QuietButton";
import { AlbumPicker } from "./AlbumPicker";
import { PlaylistPicker } from "../playlists/PlaylistPicker";
import { PinPicker } from "../home/pinned/PinPicker";
import { ExtractPanel } from "../extract/ExtractPanel";
import { BulkEditPanel } from "./BulkEditPanel";
import { CleanTitlesPanel } from "./CleanTitlesPanel";
import { SelectionRatePopover } from "../rating/SelectionRatePopover";
import { ratingFoldActions } from "../rating/ratingFoldActions";
import { selectionFoldActions } from "./selectionFoldActions";

// -- State Imports --
import { useAlbums, useClearSelection, useSelection } from "../../state/organize/store";
import { usePlaylists } from "../../state/playlists/store";
import { usePlayerEnabled } from "../../state/player/store";
import { useStampFiles } from "../../state/preferences/store";
import { useTracks } from "../../state/store";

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
 * trailing More menu on a narrow window, and Clear always visible. Create hands the new album id up and
 * Make single the new single ids; the pickers, the panels and the rate popover hang off the same bar.
 */
export function SelectionActionBar({
  onCreated,
  onMadeSingles,
}: {
  onCreated: (albumId: number) => void;
  onMadeSingles: (ids: number[]) => void;
}) {
  const selection = useSelection();
  const albums = useAlbums();
  const playlists = usePlaylists();
  const clearSelection = useClearSelection();
  const playerEnabled = usePlayerEnabled();
  const albumsGate = useWriteGate("albums");
  const playlistsGate = useWriteGate("playlists");
  const pinGate = usePinGate();
  const [pinOpen, setPinOpen] = useState(false);
  const tracks = useTracks();
  const stampFiles = useStampFiles();
  const rating = useSelectionRating(selection);
  const popovers = useSelectionPopovers();
  const panels = useSelectionPanels(selection);
  const writes = useSelectionWrites(selection, {
    onCreated,
    onMadeSingles,
    closeAlbumPicker: popovers.closeAlbum,
    closePlaylistPicker: popovers.closePlaylist,
  });
  const t = useT();

  // Hold the bar through its exit after the selection clears, and keep the last count so the fade shows
  // the tally it had rather than a bare zero.
  const bar = useMountTransition(selection.size > 0, EXIT_MS);
  const lastCount = useRef(0);
  if (selection.size > 0) lastCount.current = selection.size;

  // An open panel keeps this mounted, so the bar hides on a cleared selection but the modal stays.
  if (!bar.mounted && !panels.anyOpen) return null;

  // Names a lone selected track in the toast; read only while the picker is up.
  const picked = pinOpen && selection.size === 1 ? tracks.find((track) => selection.has(track.id)) : undefined;
  const pinTitle = picked ? (picked.title_edit ?? picked.raw_title ?? picked.filename) : "";

  const actions = [
    ...selectionFoldActions(
      t,
      { count: lastCount.current, playerEnabled, stampFiles, busy: writes.busy, albumsGate, playlistsGate, pinGate },
      {
        playNext: writes.queueNext,
        addToQueue: writes.queue,
        create: () => void writes.create(),
        makeSingles: () => void writes.makeSingles(),
        openAlbumPicker: popovers.toggleAlbum,
        openPlaylistPicker: popovers.togglePlaylist,
        openPinPicker: () => setPinOpen((open) => !open),
        openExtract: panels.openExtract,
        openBulkEdit: panels.openBulkEdit,
        openCleanTitles: panels.openCleanTitles,
        openWriteTags: writes.writeTags,
      },
    ),
    ...ratingFoldActions(t, rating, popovers.rateOpen, popovers.toggleRate),
  ];

  return (
    <>
      {bar.mounted ? (
        <>
          {popovers.albumOpen ? (
            <AlbumPicker albums={albums} onChoose={writes.chooseAlbum} onClose={popovers.closeAlbum} />
          ) : null}

          {popovers.playlistOpen ? (
            <PlaylistPicker
              playlists={playlists}
              onChoose={writes.choosePlaylist}
              onCreate={(name) => void writes.createPlaylist(name)}
              onClose={popovers.closePlaylist}
            />
          ) : null}

          {pinOpen ? (
            <PinPicker
              picks={[...selection].map((id) => ({ kind: "track", id }))}
              title={pinTitle}
              onClose={() => setPinOpen(false)}
            />
          ) : null}

          {popovers.rateOpen ? (
            <SelectionRatePopover
              tracks={rating.rateable}
              onRate={(stars) => void rating.rate(stars)}
              onClose={popovers.closeRate}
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

            {writes.error ? <span className={styles.error}>{writes.error}</span> : null}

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

      {panels.extractTracks ? (
        <ExtractPanel tracks={panels.extractTracks} onClose={panels.closeExtract} onApplied={writes.applied} />
      ) : null}

      {panels.bulkEditIds ? (
        <BulkEditPanel trackIds={panels.bulkEditIds} onClose={panels.closeBulkEdit} onApplied={writes.applied} />
      ) : null}

      {panels.cleanTracks ? (
        <CleanTitlesPanel tracks={panels.cleanTracks} onClose={panels.closeCleanTitles} onApplied={writes.applied} />
      ) : null}
    </>
  );
}
