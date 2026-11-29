/*
 * The selection bar's writes: create an album seeded from the shared raw tags, fan the selection out into
 * singles, file it into an album or a playlist, queue it, and refresh after a bulk panel applies. A failed
 * create or fan-out keeps the selection and sets the bar's error line; a refusal before the albums loaded
 * stays silent, since the gated control already says so.
 */

// -- Framework Imports --
import { useState } from "react";

// -- State Imports --
import { useAppStore, useTracks } from "../../state/store";
import {
  useAssignTracks,
  useClearSelection,
  useCreateAlbum,
  useCreateSingle,
  useLoadOrganization,
  useResetHistory,
} from "../../state/organize/store";
import { useAddTracksToPlaylist, useCreatePlaylist } from "../../state/playlists/store";
import { usePlayerActions } from "../../state/player/store";
import { announceAfterBlock } from "../../state/player/queueToast";
import { openStampSheet } from "../../state/fileWrites/store";

// -- Component Imports --
import { reportPlaylistFailure } from "../playlists/reportPlaylistFailure";

// -- Utils Imports --
import { suggestAlbumFields } from "../../state/organize/suggestFields";
import { isNotReady } from "../../lib/ipc";

// -- i18n Imports --
import { useT } from "../../i18n";

export interface SelectionWritesOptions {
  onCreated: (albumId: number) => void;
  onMadeSingles: (ids: number[]) => void;
  closeAlbumPicker: () => void;
  closePlaylistPicker: () => void;
}

export function useSelectionWrites(selection: ReadonlySet<number>, opts: SelectionWritesOptions) {
  const tracks = useTracks();
  const createAlbum = useCreateAlbum();
  const createSingle = useCreateSingle();
  const assignTracks = useAssignTracks();
  const clearSelection = useClearSelection();
  const loadOrganization = useLoadOrganization();
  const resetHistory = useResetHistory();
  const createPlaylist = useCreatePlaylist();
  const addTracksToPlaylist = useAddTracksToPlaylist();
  const { addToQueue, playNext } = usePlayerActions();
  const t = useT();

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The queue and stamp actions take the library's canonical order: the Files surface is a folder browser
  // with no single on-screen order the bar can read. The other writes keep selection order.
  const libraryOrder = () => tracks.filter((track) => selection.has(track.id)).map((track) => track.id);

  const create = async () => {
    setError(null);
    setBusy(true);
    try {
      const rows = tracks.filter((t) => selection.has(t.id));
      const albumId = await createAlbum(suggestAlbumFields(rows), [...selection]);
      clearSelection();
      opts.onCreated(albumId);
    } catch (e) {
      if (!isNotReady(e)) setError(t((d) => d.selection.createError));
    } finally {
      setBusy(false);
    }
  };

  // One-to-one fan-out: each selected track becomes its own standalone single, in selection order.
  const makeSingles = async () => {
    setError(null);
    setBusy(true);
    try {
      const ids: number[] = [];
      for (const trackId of [...selection]) ids.push(await createSingle(trackId));
      clearSelection();
      opts.onMadeSingles(ids);
    } catch (e) {
      if (!isNotReady(e)) setError(t((d) => d.singles.makeError));
    } finally {
      setBusy(false);
    }
  };

  const chooseAlbum = (albumId: number) => {
    assignTracks(albumId, [...selection]);
    clearSelection();
    opts.closeAlbumPicker();
  };

  // The ids are read before the clear, so clearing does not undo the add.
  const choosePlaylist = (playlistId: number) => {
    addTracksToPlaylist(playlistId, [...selection]).catch(reportPlaylistFailure);
    clearSelection();
    opts.closePlaylistPicker();
  };

  const createPlaylistFrom = async (name: string) => {
    try {
      const playlistId = await createPlaylist(name);
      await addTracksToPlaylist(playlistId, [...selection]);
      clearSelection();
    } catch {
      reportPlaylistFailure();
    }
    opts.closePlaylistPicker();
  };

  const queue = () => {
    addToQueue(libraryOrder(), { kind: "files" });
  };

  const queueNext = () => {
    announceAfterBlock(playNext(libraryOrder(), { kind: "files" }));
  };

  const writeTags = () => {
    openStampSheet({ kind: "tracks", trackIds: libraryOrder() });
  };

  // A bulk panel wrote outside the command engine: reload tracks and membership so the new tags show, and
  // drop the undo stack so a stale inverse never replays.
  const applied = () => {
    void useAppStore.getState().loadTracks();
    void loadOrganization();
    resetHistory();
    clearSelection();
  };

  return {
    busy,
    error,
    create,
    makeSingles,
    chooseAlbum,
    choosePlaylist,
    createPlaylist: createPlaylistFrom,
    queue,
    queueNext,
    writeTags,
    applied,
  };
}
