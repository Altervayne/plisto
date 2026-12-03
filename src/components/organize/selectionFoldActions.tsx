/*
 * The selection bar's own actions in display order, grouped for the hairlines. The keep rank says what folds
 * into More last; the player actions drop out while the player is off, and Write tags shows only with file
 * stamping on.
 */

// -- Component Imports --
import { PrimaryButton } from "../common/PrimaryButton";
import { QuietButton } from "../common/QuietButton";
import { Tooltip } from "../common/Tooltip";

// -- Type Imports --
import type { FoldAction } from "../common/ActionFold/FoldedActions";
import type { Translate } from "../../i18n";
import type { WriteGate } from "./useWriteGate";

export interface SelectionFoldState {
  /** The tally the Make singles label counts. */
  count: number;
  playerEnabled: boolean;
  stampFiles: boolean;
  busy: boolean;
  albumsGate: WriteGate;
  playlistsGate: WriteGate;
  pinGate: WriteGate;
}

export interface SelectionFoldHandlers {
  playNext: () => void;
  addToQueue: () => void;
  create: () => void;
  makeSingles: () => void;
  openAlbumPicker: () => void;
  openPlaylistPicker: () => void;
  openPinPicker: () => void;
  openExtract: () => void;
  openBulkEdit: () => void;
  openCleanTitles: () => void;
  openWriteTags: () => void;
}

export function selectionFoldActions(
  t: Translate,
  state: SelectionFoldState,
  on: SelectionFoldHandlers,
): FoldAction[] {
  const { albumsGate, playlistsGate, pinGate } = state;
  const createLabel = t((d) => d.selection.createAlbum);
  const playNextLabel = t((d) => d.player.playNext);
  const queueLabel = t((d) => d.player.addToQueue);
  const makeLabel = t((d) => d.singles.make, { n: state.count });
  const addToAlbumLabel = t((d) => d.selection.addToAlbum);
  const addToPlaylistLabel = t((d) => d.playlists.addTo);
  const addToPinLabel = t((d) => d.home.pinned.menuTrack);
  const extractLabel = t((d) => d.extract.action);
  const editTagsLabel = t((d) => d.selection.editTags);
  const cleanLabel = t((d) => d.selection.cleanTitles);
  const writeTagsLabel = t((d) => d.fileWrites.entry.barAction);
  const writeBlocked = state.busy || albumsGate.blocked;

  return [
    ...(state.playerEnabled
      ? [
          {
            id: "next",
            keep: 2,
            group: 1,
            label: playNextLabel,
            onSelect: on.playNext,
            node: <QuietButton onClick={on.playNext}>{playNextLabel}</QuietButton>,
          },
          {
            id: "queue",
            keep: 5,
            group: 1,
            label: queueLabel,
            onSelect: on.addToQueue,
            node: <QuietButton onClick={on.addToQueue}>{queueLabel}</QuietButton>,
          },
        ]
      : []),
    {
      id: "create",
      keep: 1,
      group: 2,
      label: createLabel,
      onSelect: on.create,
      disabled: writeBlocked,
      node: (
        <Tooltip label={albumsGate.tip}>
          <PrimaryButton onClick={on.create} disabled={writeBlocked}>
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
      onSelect: on.makeSingles,
      disabled: writeBlocked,
      node: (
        <Tooltip label={albumsGate.tip}>
          <QuietButton onClick={on.makeSingles} disabled={writeBlocked}>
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
      onSelect: on.openAlbumPicker,
      disabled: albumsGate.blocked,
      node: (
        <Tooltip label={albumsGate.tip}>
          <QuietButton onClick={on.openAlbumPicker} disabled={albumsGate.blocked}>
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
      onSelect: on.openPlaylistPicker,
      disabled: playlistsGate.blocked,
      node: (
        <Tooltip label={playlistsGate.tip}>
          <QuietButton onClick={on.openPlaylistPicker} disabled={playlistsGate.blocked}>
            {addToPlaylistLabel}
          </QuietButton>
        </Tooltip>
      ),
    },
    {
      id: "pin",
      keep: 13,
      group: 3,
      label: addToPinLabel,
      onSelect: on.openPinPicker,
      disabled: pinGate.blocked,
      node: (
        <Tooltip label={pinGate.tip}>
          <QuietButton onClick={on.openPinPicker} disabled={pinGate.blocked}>
            {addToPinLabel}
          </QuietButton>
        </Tooltip>
      ),
    },
    {
      id: "extract",
      keep: 10,
      group: 4,
      label: extractLabel,
      onSelect: on.openExtract,
      node: <QuietButton onClick={on.openExtract}>{extractLabel}</QuietButton>,
    },
    {
      id: "tags",
      keep: 6,
      group: 4,
      label: editTagsLabel,
      onSelect: on.openBulkEdit,
      node: <QuietButton onClick={on.openBulkEdit}>{editTagsLabel}</QuietButton>,
    },
    {
      id: "clean",
      keep: 11,
      group: 4,
      label: cleanLabel,
      onSelect: on.openCleanTitles,
      node: <QuietButton onClick={on.openCleanTitles}>{cleanLabel}</QuietButton>,
    },
    ...(state.stampFiles
      ? [
          {
            id: "stamp",
            keep: 12,
            group: 5,
            label: writeTagsLabel,
            onSelect: on.openWriteTags,
            node: <QuietButton onClick={on.openWriteTags}>{writeTagsLabel}</QuietButton>,
          },
        ]
      : []),
  ];
}
