/*
 * The organize store: the album/membership projection plus its session undo stack, kept apart from the
 * scan store so a re-scan never touches editing state. The five in-place edits commit through the pure
 * command engine - capture the prior value, apply optimistically, push onto `past`, clear `future`, and
 * fire the write - so undo/redo is a stack of inverse Commands. Create and delete are structural: they
 * reload from the backend and clear the whole history, since a new or gone album is the natural undo
 * boundary. The albums-from-tags batch and the duplicate merge are the structural writes that do land on
 * the stack: each holds a receipt, so its undo and redo replay against the backend and reload. The album
 * merge is the same, with one entry for a whole batch. A cover change lands already written, and its
 * undo and redo rewrite the bindings and refresh every cover shown.
 * Selection is keyed by track_id so it survives sort and filter, and never lands on the stack.
 */

// -- Library Imports --
import { useMemo } from "react";
import { create } from "zustand";
import { useShallow } from "zustand/react/shallow";

// -- State Imports --
import { useAppStore } from "../store";
import { usePinsStore } from "../pins/store";
import { createProjectionLoader } from "../projectionLoad";
import { keepEqualRows } from "../librarySync";
import { refreshAfterMerge } from "../duplicates/store";
import { usePlaylistsStore } from "../playlists/store";
import { useAlbumTwinsStore } from "../albumTwins/store";
import { useVisualizerDefaults } from "../player/visualizerDefaults";
import { diffOrg, hasLibrarySink, reportLibraryChange } from "../plugins/libraryWatch";
import { refreshCoverSlots } from "../covers/coverRefresh";

// -- Engine Imports --
import {
  AlbumMergeRefusedError,
  applyCommand,
  commandToIpc,
  invertCommand,
  landAlbumMerge,
  replayAlbumMerge,
  replayDuplicateMerge,
} from "./orgCommands";
import { planAssign } from "./assignPlan";
import { inPlayOrder } from "./groupByAlbumTags";

// -- Utils Imports --
import { buildAlbumIndex } from "../../components/tracks/trackAlbum";
import { compareMemberOrder } from "../../components/albums/albumLayout";
import { canRate, changedPriors, rowOnSide } from "../../lib/ratings/ratingRows";
import { invalidateAlbumCover } from "../../components/albums/albumCoverBatch";

// -- IPC Imports --
import {
  addAlbumGenre as ipcAddAlbumGenre,
  createAlbum as ipcCreateAlbum,
  createAlbumsFromTags as ipcCreateAlbumsFromTags,
  createGenre as ipcCreateGenre,
  createSingle as ipcCreateSingle,
  deleteAlbum as ipcDeleteAlbum,
  deleteGenre as ipcDeleteGenre,
  genreRemovalImpact as ipcGenreRemovalImpact,
  isStaleMerge,
  isStaleProposal,
  listGenres as ipcListGenres,
  loadOrganization as ipcLoadOrganization,
  mergeAlbums as ipcMergeAlbums,
  mergeDuplicates as ipcMergeDuplicates,
  mergeGenres as ipcMergeGenres,
  notReadyError,
  removeAlbumCover as ipcRemoveAlbumCover,
  removeAlbumGenre as ipcRemoveAlbumGenre,
  renameGenre as ipcRenameGenre,
  setAlbumCover as ipcSetAlbumCover,
  setTrackGenres as ipcSetTrackGenres,
  setTrackKeepOwnCover as ipcSetTrackKeepOwnCover,
  takePointBefore as ipcTakePointBefore,
} from "../../lib/ipc";

// -- Type Imports --
import type {
  AlbumFields,
  AlbumMergeOutcome,
  AlbumMergeReceipt,
  AlbumMergeRequest,
  AlbumRow,
  AlbumTrackRow,
  GenreRow,
  MergeReceipt,
  RatingPrior,
  TagAlbumPlan,
  TagAlbumReceipt,
  TrackOverride,
  TrackPlacement,
  TrackRow,
} from "../../types";
import type {
  AlbumMerge,
  Command,
  DuplicateMerge,
  OrgState,
  Placement,
  RateTracks,
  SetCover,
  TagBatch,
} from "./orgCommands";

interface OrganizeStore {
  org: OrgState;
  // True once a projection read has landed. An album entry in a playlist reads as loading until then,
  // since an empty projection is indistinguishable from a failed read.
  orgReady: boolean;
  // True while the first read has been outstanding past the stall threshold.
  orgStalled: boolean;
  // The genre vocabulary sits outside the undoable projection: a rename or a merge is not an undo step.
  genres: GenreRow[];
  past: Command[];
  future: Command[];
  selection: Set<number>;
  error: string | null;

  loadOrganization: () => Promise<void>;
  refreshOrganization: () => Promise<boolean>;
  loadGenres: () => Promise<void>;
  clearError: () => void;
  resetHistory: () => void;

  commitAlbumFields: (albumId: number, next: AlbumFields) => void;
  commitTrackOverrides: (albumId: number, trackId: number, next: TrackOverride) => void;
  setAlbumLayout: (albumId: number, nextPlacements: TrackPlacement[]) => void;
  assignTracks: (albumId: number, trackIds: number[]) => void;
  unassignTracks: (albumId: number, trackIds: number[]) => void;

  recordRatings: (priors: RatingPrior[]) => void;
  recordCover: (entry: SetCover) => void;
  // Resolves true once the step is undone; false when the gate, a replay in flight or a failed replay kept it.
  undo: () => Promise<boolean>;
  redo: () => void;

  createAlbum: (fields: AlbumFields, trackIds: number[]) => Promise<number>;
  createAlbumsFromTags: (plans: TagAlbumPlan[]) => Promise<TagAlbumReceipt>;
  mergeDuplicates: (keeperId: number, discardIds: number[]) => Promise<MergeReceipt>;
  mergeAlbums: (requests: AlbumMergeRequest[]) => Promise<AlbumMergeOutcome>;
  createSingle: (trackId: number) => Promise<number>;
  deleteAlbum: (albumId: number) => Promise<void>;
  deleteAlbums: (albumIds: number[]) => Promise<void>;
  setAlbumCover: (albumId: number, srcPath: string) => Promise<void>;
  removeAlbumCover: (albumId: number) => Promise<void>;
  setTrackKeepOwnCover: (albumId: number, trackIds: number[], value: boolean) => Promise<void>;

  createGenre: (name: string) => Promise<number>;
  renameGenre: (id: number, name: string) => Promise<void>;
  deleteGenre: (id: number) => Promise<void>;
  mergeGenres: (sourceId: number, targetId: number) => Promise<void>;
  genreRemovalImpact: (id: number) => Promise<number>;

  addAlbumGenre: (albumId: number, genreId: number) => void;
  removeAlbumGenre: (albumId: number, genreId: number) => void;
  setTrackGenres: (trackId: number, genreIds: number[]) => void;

  // Re-derives a member row's projected tags from the live app-store track. The Files-view peek edits
  // through the app store (`editTrack`/`setTrackGenres`), which the membership projection does not see;
  // the folder view shows both at once, so the peek calls this to keep the drawer row in step.
  reprojectTrackFromApp: (trackId: number) => void;

  toggleSelect: (trackId: number) => void;
  selectOnly: (trackId: number) => void;
  selectRange: (trackIds: number[]) => void;
  addSelection: (trackIds: number[]) => void;
  removeSelection: (trackIds: number[]) => void;
  clearSelection: () => void;
}

const emptyOrg: OrgState = { albums: [], membership: [] };

const SAVE_ERROR = "A change could not be saved. Reloaded from the library.";

/** Tells plugins which tracks carry a renamed genre: their DTO genre names changed with no row replaced. */
function reportGenreRenamed(genreId: number): void {
  const ids = useAppStore.getState().tracks.filter((t) => t.genre_ids.includes(genreId)).map((t) => t.id);
  reportLibraryChange({ track_ids: ids, albums: false, playlists: false });
}

export const useOrganizeStore = create<OrganizeStore>((set, get) => {
  // The write gate: a membership write issued before the albums (or, for a write that also touches
  // playlists, the playlists) have loaded would act on a projection that only looks empty. Reads the live
  // flags, never a captured value. A sync write returns with no effect; an async one rejects.
  const writable = (withPlaylists = false): boolean =>
    get().orgReady && (!withPlaylists || usePlaylistsStore.getState().ready);

  // Resyncs from the DB when a write fails: the optimistic projection is now ahead of it, so a reload
  // is the correct recovery. The undo stack is left intact - a reload is not itself an undo boundary.
  const reloadOnFailure = (): void => {
    void get().loadOrganization();
    set({ error: SAVE_ERROR });
  };

  // True while a batch undo or redo is on the wire, so a second keypress cannot replay out of order.
  let replaying = false;

  // A write that dissolves album entries into track slots changes playlists the stores cannot diff on
  // their own: reload them and tell plugins their playlist tracks moved.
  const reloadPlaylistsAfterDissolve = async (): Promise<void> => {
    await usePlaylistsStore.getState().load();
    await usePinsStore.getState().load();
    reportLibraryChange({ track_ids: [], albums: false, playlists: true });
  };

  // Replays one side of an albums-from-tags batch, then reloads: its rows live in the backend, so the
  // projection is never patched locally. A stale receipt means the library moved on underneath it, so the
  // history resets with the reload; any other failure left the library as it was, so `restore` puts the
  // entry back on the side it came from.
  const replayTagBatch = async (cmd: TagBatch, restore: () => void): Promise<void> => {
    replaying = true;
    // A revert dissolves the entries of the albums it removes, win or lose. Playlists reload first, so no
    // entry is read against a projection that already lost its album.
    const reload = async (): Promise<void> => {
      if (!cmd.applied) await reloadPlaylistsAfterDissolve();
      await get().loadOrganization();
    };
    try {
      await commandToIpc(cmd);
      await reload();
    } catch (e) {
      await reload();
      if (isStaleProposal(e)) set({ past: [], future: [] });
      else restore();
      set({ error: SAVE_ERROR });
    } finally {
      replaying = false;
    }
  };

  // Reloads everything a duplicate merge touches: the projection, plus the slots, plays and dismissed
  // pairs outside it.
  const reloadAfterMerge = (): Promise<unknown> =>
    Promise.all([get().loadOrganization(), refreshAfterMerge()]);

  // Replays one side of a duplicate merge, recovering the way a tag batch does. `entry` is the stack
  // entry the side came from: a redo merges afresh, so that entry takes the new receipt for the next undo.
  const replayMerge = async (
    side: DuplicateMerge,
    entry: DuplicateMerge,
    restore: () => void,
  ): Promise<boolean> => {
    replaying = true;
    try {
      const next = await replayDuplicateMerge(side);
      if (next !== side) set((s) => ({ past: s.past.map((c) => (c === entry ? next : c)) }));
      await reloadAfterMerge();
      return true;
    } catch (e) {
      await reloadAfterMerge();
      if (isStaleMerge(e)) set({ past: [], future: [] });
      else restore();
      set({ error: SAVE_ERROR });
      return false;
    } finally {
      replaying = false;
    }
  };

  // Reloads what an album merge or its undo touched. No track row changes, so tracks stay. Playlists go
  // first so no entry is read against an album that is gone; the projection, visualizer defaults and
  // dismissed pairs follow together. Covers drop last, for the keeper and every twin id.
  const reloadAfterAlbumMerge = async (requests: AlbumMergeRequest[]): Promise<void> => {
    await usePlaylistsStore.getState().load();
    await usePinsStore.getState().load();
    await Promise.all([
      get().loadOrganization(),
      useVisualizerDefaults.getState().load(),
      useAlbumTwinsStore.getState().loadDismissals(),
    ]);
    for (const r of requests) {
      invalidateAlbumCover(r.keeper_id);
      r.twin_ids.forEach((id) => invalidateAlbumCover(id));
    }
  };

  // Replays one side of an album merge, recovering the way a duplicate merge does. A refused redo wrote
  // what passed, so it resets the history like a stale undo.
  const replayAlbumMergeStep = async (
    side: AlbumMerge,
    entry: AlbumMerge,
    restore: () => void,
  ): Promise<boolean> => {
    replaying = true;
    try {
      const next = await replayAlbumMerge(side);
      if (next !== side) set((s) => ({ past: s.past.map((c) => (c === entry ? next : c)) }));
      await reloadAfterAlbumMerge(side.requests);
      return true;
    } catch (e) {
      await reloadAfterAlbumMerge(side.requests);
      if (isStaleMerge(e) || e instanceof AlbumMergeRefusedError) set({ past: [], future: [] });
      else restore();
      set({ error: SAVE_ERROR });
      return false;
    } finally {
      replaying = false;
    }
  };

  // Writes one side of a cover change, then refreshes every cover shown, written or not. A failed write
  // puts the entry back where it came from.
  const replayCover = (side: SetCover, putBack: () => void): void => {
    void commandToIpc(side)
      .catch(() => putBack())
      .finally(() => refreshCoverSlots([...side.next, ...side.prev]));
  };

  // Puts one side of a rating batch on the app store rows and tells plugins which tracks changed. The
  // backend event patches the same rows again, which changes nothing.
  const patchRatingSide = (cmd: RateTracks): void => {
    const app = useAppStore.getState();
    const byId = new Map(app.tracks.map((t) => [t.id, t]));
    const now = Math.floor(Date.now() / 1000);
    const rows = cmd.priors.flatMap((p) => {
      const track = byId.get(p.track_id);
      return track && canRate(track) ? [rowOnSide(track, p, cmd.applied, now)] : [];
    });
    const changed = app.patchTrackRatings(rows);
    if (changed.length > 0) reportLibraryChange({ track_ids: changed, albums: false, playlists: false });
  };

  // Fires a command's write, and on a failed persist resyncs from the DB and surfaces a quiet error.
  const persist = (cmd: Command, before: OrgState): void => {
    const write = commandToIpc(cmd);
    void write.catch(() => {
      if (cmd.kind === "rateTracks") void useAppStore.getState().loadTracks();
      reloadOnFailure();
    });
    reportWhenWritten(before, write);
  };

  // The projection changed before its write landed, so a plugin that re-read on the first report could
  // see the old rows. Reports the same change again once the write has succeeded; a failure reports
  // nothing beyond what its reload does. The diff runs after the write, off the interaction path, and
  // not at all while no watch is listening.
  const reportWhenWritten = (before: OrgState, write: Promise<unknown>): void => {
    if (!hasLibrarySink()) return;
    const after = get().org;
    write.then(
      () => {
        const change = diffOrg(before, after, usePlaylistsStore.getState().albumEntries);
        if (change) reportLibraryChange(change);
      },
      () => {},
    );
  };

  // Fires a genre-assignment write off a projection already patched to `membership`. Genre is a
  // distinct edit that never lands on the undo stack, so this stays off the command engine: patch
  // optimistically, write, and on failure fall back to the same reload recovery.
  const mutateGenres = (membership: AlbumTrackRow[], ipcCall: () => Promise<void>): void => {
    if (!writable()) return;
    const before = get().org;
    set((s) => ({ org: { ...s.org, membership }, error: null }));
    const write = ipcCall();
    void write.catch(reloadOnFailure);
    reportWhenWritten(before, write);
  };

  // Applies a committed edit: optimistic projection, push onto the undo stack, drop the redo branch,
  // then fire the write. An edit that changes an album also bumps that album's updated_at in the
  // projection, mirroring the backend's touch so the "updated since" filter reflects it before the next
  // reload.
  const commit = (cmd: Command): void => {
    if (!writable()) return;
    const before = get().org;
    set((s) => {
      const org = applyCommand(s.org, cmd);
      const touched = touchedAlbumId(cmd);
      const nextOrg =
        touched == null
          ? org
          : {
              ...org,
              albums: org.albums.map((a) =>
                a.id === touched ? { ...a, updated_at: Math.floor(Date.now() / 1000) } : a,
              ),
            };
      return { org: nextOrg, past: [...s.past, cmd], future: [], error: null };
    });
    persist(cmd, before);
  };

  return {
    org: emptyOrg,
    orgReady: false,
    orgStalled: false,
    genres: [],
    past: [],
    future: [],
    selection: new Set<number>(),
    error: null,

    // Before the first read lands this only starts it (or joins it) and returns at once: the projection
    // is never empty and not ready at once. A later reload retries, then keeps the loaded projection
    // when it still fails.
    loadOrganization: async () => {
      await orgLoader.load();
    },

    // The keep-on-error read: a failed snapshot leaves the current projection in place.
    refreshOrganization: () => orgLoader.reload(false),

    // A light vocabulary-only refresh, for a surface that opens without a full org load.
    loadGenres: async () => {
      try {
        set({ genres: await ipcListGenres() });
      } catch {
        set({ genres: [] });
      }
    },

    clearError: () => set({ error: null }),

    // Drops the undo/redo stack, making the current projection the new baseline. A bulk write that
    // lands outside the command engine - the filename extractor's apply - calls this after its reload,
    // the same undo boundary create/delete/cover-set draw, so an undo can never replay a pre-write
    // inverse against rows the extractor has since changed.
    resetHistory: () => set({ past: [], future: [] }),

    commitAlbumFields: (albumId, next) => {
      const album = get().org.albums.find((a) => a.id === albumId);
      if (!album) return;
      const prev: AlbumFields = {
        title: album.title,
        album_artist: album.album_artist,
        year: album.year,
        genre: album.genre,
      };
      if (sameAlbumFields(prev, next)) return;
      commit({ kind: "setAlbumFields", albumId, next, prev });
    },

    // Reflects an app-store track edit into the membership projection: projected title/artist, resolved
    // disc (edit ?? raw), and genres. Not an undo step - it mirrors an edit the app store already
    // committed, so it never touches the command stack.
    reprojectTrackFromApp: (trackId) => {
      const t = useAppStore.getState().tracks.find((r) => r.id === trackId);
      if (!t) return;
      set((s) => {
        if (!s.org.membership.some((r) => r.track_id === trackId)) return s;
        return {
          org: {
            ...s.org,
            membership: s.org.membership.map((r) =>
              r.track_id === trackId
                ? {
                    ...r,
                    title_override: t.title_edit,
                    artist_override: t.artist_edit,
                    disc_no: t.disc_edit ?? t.raw_disc_no,
                    genre_ids: t.genre_ids,
                  }
                : r,
            ),
          },
        };
      });
    },

    commitTrackOverrides: (albumId, trackId, next) => {
      const row = get().org.membership.find(
        (r) => r.album_id === albumId && r.track_id === trackId,
      );
      if (!row) return;
      const prev: TrackOverride = {
        title_override: row.title_override,
        artist_override: row.artist_override,
        track_no: row.track_no,
        disc_no: row.disc_no,
      };
      if (sameOverride(prev, next)) return;
      commit({ kind: "setTrackOverrides", albumId, trackId, next, prev });
    },

    // Captures the album's current placements as `prev`, then commits the disc grouping and per-disc
    // numbering the caller computed. The list routes every within-disc reorder and disc move here, so
    // the stored track_no is always the per-disc position.
    setAlbumLayout: (albumId, nextPlacements) => {
      const prev: TrackPlacement[] = get()
        .org.membership.filter((r) => r.album_id === albumId)
        .map((r) => ({ track_id: r.track_id, disc_no: r.disc_no, track_no: r.track_no }));
      if (sameLayout(prev, nextPlacements)) return;
      commit({ kind: "setAlbumLayout", albumId, next: nextPlacements, prev });
    },

    assignTracks: (albumId, trackIds) => {
      const cmd = planAssign(get().org.membership, useAppStore.getState().tracks, albumId, trackIds);
      if (cmd) commit(cmd);
    },

    unassignTracks: (albumId, trackIds) => {
      const membership = get().org.membership;
      const before: Placement[] = [];
      const after: Placement[] = [];
      const affected: number[] = [];

      for (const trackId of trackIds) {
        const row = membership.find((r) => r.album_id === albumId && r.track_id === trackId);
        if (!row) continue;
        affected.push(trackId);
        before.push({ assigned: true, row });
        after.push({ assigned: false, trackId });
      }

      if (affected.length === 0) return;
      commit({ kind: "unassign", albumId, trackIds: affected, before, after });
    },

    // A multi-track rating write is already on the wire when it lands here, so this only records it.
    recordRatings: (priors) => {
      const changed = changedPriors(priors);
      if (changed.length === 0) return;
      const entry: RateTracks = { kind: "rateTracks", priors: changed, applied: true };
      set((s) => ({ past: [...s.past, entry], future: [], error: null }));
    },

    // A cover change is already written when it lands here, so this only records it.
    recordCover: (entry) => {
      set((s) => ({ past: [...s.past, entry], future: [], error: null }));
    },

    undo: () => {
      const { past } = get();
      if (past.length === 0 || replaying) return Promise.resolve(false);
      const cmd = past[past.length - 1];
      if (!writable(cmd.kind === "duplicateMerge" || cmd.kind === "albumMerge")) return Promise.resolve(false);
      const inverse = invertCommand(cmd);
      const before = get().org;
      set((s) => ({
        org: applyCommand(s.org, inverse),
        past: s.past.slice(0, -1),
        future: [...s.future, cmd],
        error: null,
      }));
      const putBack = () =>
        set((s) => ({ past: [...s.past, cmd], future: s.future.filter((c) => c !== cmd) }));
      if (inverse.kind === "tagBatch") {
        void replayTagBatch(inverse, putBack);
        return Promise.resolve(true);
      }
      if (inverse.kind === "duplicateMerge" && cmd.kind === "duplicateMerge") {
        return replayMerge(inverse, cmd, putBack);
      }
      if (inverse.kind === "albumMerge" && cmd.kind === "albumMerge") {
        return replayAlbumMergeStep(inverse, cmd, putBack);
      }
      if (inverse.kind === "setCover") {
        replayCover(inverse, putBack);
        return Promise.resolve(true);
      }
      if (inverse.kind === "rateTracks") patchRatingSide(inverse);
      persist(inverse, before);
      return Promise.resolve(true);
    },

    redo: () => {
      const { future } = get();
      if (future.length === 0 || replaying) return;
      const cmd = future[future.length - 1];
      if (!writable(cmd.kind === "duplicateMerge" || cmd.kind === "albumMerge")) return;
      const before = get().org;
      set((s) => ({
        org: applyCommand(s.org, cmd),
        future: s.future.slice(0, -1),
        past: [...s.past, cmd],
        error: null,
      }));
      const putBack = () =>
        set((s) => ({ future: [...s.future, cmd], past: s.past.filter((c) => c !== cmd) }));
      if (cmd.kind === "tagBatch") {
        void replayTagBatch(cmd, putBack);
        return;
      }
      if (cmd.kind === "duplicateMerge") {
        void replayMerge(cmd, cmd, putBack);
        return;
      }
      if (cmd.kind === "albumMerge") {
        void replayAlbumMergeStep(cmd, cmd, putBack);
        return;
      }
      if (cmd.kind === "setCover") {
        replayCover(cmd, putBack);
        return;
      }
      if (cmd.kind === "rateTracks") patchRatingSide(cmd);
      persist(cmd, before);
    },

    // The selection is filed in play order, the same order the tag grouping files a proposal in.
    createAlbum: async (fields, trackIds) => {
      if (!writable()) throw notReadyError();
      const ordered = inPlayOrder(trackIds, useAppStore.getState().tracks);
      const row = await ipcCreateAlbum(fields, ordered);
      await get().loadOrganization();
      // A new album is a structural change: past references stay valid, but the future branch cannot.
      set({ past: [], future: [] });
      return row.id;
    },

    // One write for the whole batch, one reload, then the batch lands on the undo stack. Unlike a plain
    // create it keeps the history: its receipt replays under the same album ids, so no entry goes stale.
    createAlbumsFromTags: async (plans) => {
      if (!writable()) throw notReadyError();
      const receipt = await ipcCreateAlbumsFromTags(plans);
      await get().loadOrganization();
      const entry: TagBatch = { kind: "tagBatch", receipt, applied: true };
      set((s) => ({ past: [...s.past, entry], future: [], error: null }));
      return receipt;
    },

    // A refused merge rejects to the caller with nothing changed. A landed one reloads, then goes on the
    // stack like a tag batch.
    mergeDuplicates: async (keeperId, discardIds) => {
      if (!writable(true)) throw notReadyError();
      const receipt = await ipcMergeDuplicates(keeperId, discardIds);
      await reloadAfterMerge();
      const entry: DuplicateMerge = {
        kind: "duplicateMerge",
        keeperId,
        discardIds,
        receipt,
        applied: true,
      };
      set((s) => ({ past: [...s.past, entry], future: [], error: null }));
      return receipt;
    },

    // A refused group is reported in the outcome and written nowhere. The landed groups reload, then go on
    // the stack as one entry; a batch where every group was refused pushes nothing.
    mergeAlbums: async (requests) => {
      if (!writable(true)) throw notReadyError();
      const outcome = await ipcMergeAlbums(requests);
      if (outcome.receipts.length === 0) return outcome;
      const landed = new Set(outcome.receipts.map((r) => r.keeper_id));
      const merged = requests.filter((r) => landed.has(r.keeper_id));
      await reloadAfterAlbumMerge(merged);
      const albums = get().org.albums;
      const entry = landAlbumMerge(merged, outcome.receipts, (id) => albums.find((a) => a.id === id)?.created_at);
      set((s) => ({ past: [...s.past, entry], future: [], error: null }));
      return outcome;
    },

    createSingle: async (trackId) => {
      if (!writable()) throw notReadyError();
      const row = await ipcCreateSingle(trackId);
      await get().loadOrganization();
      // Promoting a loose track is structural, same as create: the future branch cannot survive it.
      set({ past: [], future: [] });
      return row.id;
    },

    deleteAlbum: async (albumId) => {
      if (!writable()) throw notReadyError();
      await ipcDeleteAlbum(albumId);
      // The delete dissolved the album's entries into track slots in every playlist; they reload first
      // so no entry points at a gone album.
      await reloadPlaylistsAfterDissolve();
      await get().loadOrganization();
      // A gone album could leave the stack pointing at absent rows, so clear the whole history.
      set({ past: [], future: [] });
    },

    // Bulk delete: fire each removal in turn, then reload once and clear history - the same structural
    // undo boundary a single delete draws, paid once for the whole set rather than reloading per id. A
    // mid-loop failure aborts the rest but still resyncs and clears history in the finally, so the
    // projection never drifts from the DB, and surfaces a quiet error like the other structural writes.
    deleteAlbums: async (albumIds) => {
      if (!writable()) throw notReadyError();
      if (albumIds.length === 0) return;
      // One restore point for the whole set; a failed point never blocks the delete.
      if (albumIds.length > 1) {
        await ipcTakePointBefore("delete_albums").catch((e) =>
          console.warn("Restore point before delete failed:", e),
        );
      }
      // A restore may have begun while the point was saved: its album ids are not these.
      if (!writable()) throw notReadyError();
      try {
        for (const albumId of albumIds) {
          if (!writable()) throw notReadyError();
          await ipcDeleteAlbum(albumId);
        }
      } catch {
        set({ error: "Some items could not be deleted." });
      } finally {
        await reloadPlaylistsAfterDissolve();
        await get().loadOrganization();
        set({ past: [], future: [] });
      }
    },

    setAlbumCover: async (albumId, srcPath) => {
      if (!writable()) throw notReadyError();
      await ipcSetAlbumCover(albumId, srcPath);
      await get().loadOrganization();
    },

    removeAlbumCover: async (albumId) => {
      if (!writable()) throw notReadyError();
      await ipcRemoveAlbumCover(albumId);
      await get().loadOrganization();
    },

    // Keep-own-cover is an album_tracks flag, not an undoable projection edit: fire the write, then
    // reload so the membership rows carry the fresh flag for the peek and bulk bar to read.
    setTrackKeepOwnCover: async (albumId, trackIds, value) => {
      if (!writable()) throw notReadyError();
      await ipcSetTrackKeepOwnCover(albumId, trackIds, value);
      await get().loadOrganization();
    },

    // Vocabulary edits are structural, like create/delete album: hit the backend, then resync. Create
    // and rename touch only the vocabulary, so a genre refresh is enough. Delete and merge also rewrite
    // membership genre_ids, so they reload the whole projection to keep the drawer rows true.
    createGenre: async (name) => {
      if (!writable()) throw notReadyError();
      try {
        const row = await ipcCreateGenre(name);
        await get().loadGenres();
        return row.id;
      } catch (e) {
        set({ error: "A genre could not be added." });
        throw e;
      }
    },

    renameGenre: async (id, name) => {
      if (!writable()) throw notReadyError();
      try {
        await ipcRenameGenre(id, name);
        reportGenreRenamed(id);
      } catch {
        // A rename onto another genre's folded key is rejected: surface it and reload to drop the
        // optimistic name the field showed.
        set({ error: "That genre name is already in use." });
      }
      await get().loadGenres();
    },

    deleteGenre: async (id) => {
      if (!writable()) throw notReadyError();
      try {
        await ipcDeleteGenre(id);
        await get().loadOrganization();
      } catch {
        set({ error: "A genre could not be removed." });
      }
    },

    mergeGenres: async (sourceId, targetId) => {
      if (!writable()) throw notReadyError();
      try {
        await ipcMergeGenres(sourceId, targetId);
        await get().loadOrganization();
      } catch {
        set({ error: "Those genres could not be merged." });
      }
    },

    genreRemovalImpact: async (id) => {
      const impact = await ipcGenreRemovalImpact(id);
      return impact.tracks;
    },

    // Bulk add to all: append the genre to every member missing it, preserving each row's order.
    addAlbumGenre: (albumId, genreId) => {
      const membership = get().org.membership.map((r) =>
        r.album_id === albumId && !r.genre_ids.includes(genreId)
          ? { ...r, genre_ids: [...r.genre_ids, genreId] }
          : r,
      );
      mutateGenres(membership, () => ipcAddAlbumGenre(albumId, genreId));
    },

    // Bulk remove from all: drop the genre off every member that carries it.
    removeAlbumGenre: (albumId, genreId) => {
      const membership = get().org.membership.map((r) =>
        r.album_id === albumId && r.genre_ids.includes(genreId)
          ? { ...r, genre_ids: r.genre_ids.filter((id) => id !== genreId) }
          : r,
      );
      mutateGenres(membership, () => ipcRemoveAlbumGenre(albumId, genreId));
    },

    // Replaces one track's whole genre list, for the per-track editor.
    setTrackGenres: (trackId, genreIds) => {
      const membership = get().org.membership.map((r) =>
        r.track_id === trackId ? { ...r, genre_ids: genreIds } : r,
      );
      mutateGenres(membership, () => ipcSetTrackGenres(trackId, genreIds));
    },

    toggleSelect: (trackId) =>
      set((s) => {
        const selection = new Set(s.selection);
        if (!selection.delete(trackId)) selection.add(trackId);
        return { selection };
      }),

    selectOnly: (trackId) => set({ selection: new Set([trackId]) }),

    selectRange: (trackIds) => set({ selection: new Set(trackIds) }),

    // Union in, leaving selections held elsewhere untouched - a scoped select-all only adds its view.
    addSelection: (trackIds) =>
      set((s) => {
        const selection = new Set(s.selection);
        for (const id of trackIds) selection.add(id);
        return { selection };
      }),

    // Difference out, leaving selections held elsewhere untouched - a scoped clear only drops its view.
    removeSelection: (trackIds) =>
      set((s) => {
        const selection = new Set(s.selection);
        for (const id of trackIds) selection.delete(id);
        return { selection };
      }),

    clearSelection: () => set({ selection: new Set<number>() }),
  };
});

/** The projection read: `boot()` starts it, and every later load joins or follows it. */
export const orgLoader = createProjectionLoader({
  name: "organization",
  read: () => ipcLoadOrganization(),
  // Unchanged rows keep their references, so a reload that changed nothing re-renders nothing.
  apply: (snapshot) => {
    const { org, genres } = useOrganizeStore.getState();
    const albums = keepEqualRows(org.albums, snapshot.albums, (a) => a.id);
    const membership = keepEqualRows(org.membership, snapshot.membership, (m) => `${m.album_id}:${m.track_id}`);
    useOrganizeStore.setState({
      org: albums === org.albums && membership === org.membership ? org : { albums, membership },
      genres: keepEqualRows(genres, snapshot.genres, (g) => g.id),
    });
  },
  onFlags: ({ ready, stalled }) => useOrganizeStore.setState({ orgReady: ready, orgStalled: stalled }),
});

/**
 * The album a committed edit bumps the updated_at of, mirroring the backend's `touch_album`, or null
 * when the edit does not change an album's own row. Field edits, membership moves and layout changes
 * touch their album; a per-track override does not.
 */
function touchedAlbumId(cmd: Command): number | null {
  switch (cmd.kind) {
    case "setAlbumFields":
    case "assign":
    case "unassign":
    case "setAlbumLayout":
      return cmd.albumId;
    default:
      return null;
  }
}

// Two album-field sets are equal when every editable column matches.
function sameAlbumFields(a: AlbumFields, b: AlbumFields): boolean {
  return (
    a.title === b.title &&
    a.album_artist === b.album_artist &&
    a.year === b.year &&
    a.genre === b.genre
  );
}

// Two override sets are equal when every override and numbering column matches.
function sameOverride(a: TrackOverride, b: TrackOverride): boolean {
  return (
    a.title_override === b.title_override &&
    a.artist_override === b.artist_override &&
    a.track_no === b.track_no &&
    a.disc_no === b.disc_no
  );
}

// Two layouts are equal when every track lands on the same disc and per-disc position. Keyed by
// track_id, not position, so a pure re-sort with no real move is recognised as a no-op.
function sameLayout(a: TrackPlacement[], b: TrackPlacement[]): boolean {
  if (a.length !== b.length) return false;
  const byId = new Map(a.map((p) => [p.track_id, p]));
  return b.every((p) => {
    const prev = byId.get(p.track_id);
    return prev != null && prev.disc_no === p.disc_no && prev.track_no === p.track_no;
  });
}

// -- Selectors (narrow: each returns one primitive or one stable/shallow-stable reference) --

export const useAlbums = (): AlbumRow[] =>
  useOrganizeStore(useShallow((s) => s.org.albums.filter((a) => a.kind === "album")));

/** One album by id, across both kinds, or undefined when it is gone. */
export const useAlbum = (id: number): AlbumRow | undefined =>
  useOrganizeStore((s) => s.org.albums.find((a) => a.id === id));

export const useSingles = (): AlbumRow[] =>
  useOrganizeStore(useShallow((s) => s.org.albums.filter((a) => a.kind === "single")));

export const useMembership = (): AlbumTrackRow[] =>
  useOrganizeStore(useShallow((s) => s.org.membership));

/**
 * The loose tracks: every scanned row with no album or single membership, in scan order. Reads the
 * shallow-stable tracks and membership references, then derives the filtered list with useMemo - the
 * fresh array each run would churn under useShallow alone, so the derivation hangs off stable inputs.
 * The Unsorted workspace reads this, and it shrinks as tracks are organized.
 */
export const useUnsortedTracks = (): TrackRow[] => {
  const tracks = useAppStore((s) => s.tracks);
  const membership = useOrganizeStore(useShallow((s) => s.org.membership));
  return useMemo(() => {
    const assigned = new Set(membership.map((r) => r.track_id));
    return tracks.filter((t) => !assigned.has(t.id));
  }, [tracks, membership]);
};

/**
 * How many tracks are loose. The count is the selected value, so a row change that leaves it the same
 * re-renders nothing; the counter remembers its last tracks list, as the selector runs on every change.
 */
export const useUnsortedCount = (): number => {
  const membership = useOrganizeStore(useShallow((s) => s.org.membership));
  const count = useMemo(() => {
    const assigned = new Set(membership.map((r) => r.track_id));
    let last: TrackRow[] | null = null;
    let n = 0;
    return (tracks: TrackRow[]): number => {
      if (tracks !== last) {
        last = tracks;
        n = 0;
        for (const t of tracks) if (!assigned.has(t.id)) n += 1;
      }
      return n;
    };
  }, [membership]);
  return useAppStore((s) => count(s.tracks));
};

/**
 * The track-to-album index: every membership row mapped to its AlbumRow, so a member resolves its album's
 * title, album-artist, and year. Reads the shallow-stable membership and the raw all-albums slice - not
 * the kind-filtered useAlbums, since a single's member needs its single's title - then derives the Map
 * with useMemo, so it holds one stable reference rebuilt only when membership or albums change.
 */
export const useAlbumIndex = (): Map<number, AlbumRow> => {
  const membership = useOrganizeStore(useShallow((s) => s.org.membership));
  const albums = useOrganizeStore(useShallow((s) => s.org.albums));
  return useMemo(() => buildAlbumIndex(membership, albums), [membership, albums]);
};

/** Whether the projection has loaded at least once since launch or since its last failed read. */
export const useOrgReady = (): boolean => useOrganizeStore((s) => s.orgReady);

export const useGenres = (): GenreRow[] => useOrganizeStore(useShallow((s) => s.genres));

/** One pill of the album genre aggregate: a vocabulary genre, its member count, and whether all carry it. */
export interface GenreAggregateEntry {
  genre: GenreRow;
  count: number;
  onAll: boolean;
}

/**
 * The album's genre pills: the union of its members' genres, each with how many members carry it and
 * whether that is every member. Ordered by first appearance walking members in track order, so the row
 * holds steady as pills are added. `memberCount` feeds the "on k of n" partial text.
 */
export const useAlbumGenreAggregate = (
  albumId: number,
): { entries: GenreAggregateEntry[]; memberCount: number } => {
  // Select the raw inputs at shallow-stable identity, then derive the pills with useMemo: the fresh
  // nested `entries` array each run would churn under useShallow alone, so deriving off stable inputs
  // breaks the re-render loop.
  const members = useOrganizeStore(
    useShallow((s) => s.org.membership.filter((r) => r.album_id === albumId)),
  );
  const genres = useOrganizeStore(useShallow((s) => s.genres));
  return useMemo(() => {
    const ordered = [...members].sort((a, b) => (a.track_no ?? 0) - (b.track_no ?? 0));
    const byId = new Map(genres.map((g) => [g.id, g] as const));
    const counts = new Map<number, number>();
    const order: number[] = [];
    for (const row of ordered) {
      for (const id of row.genre_ids) {
        if (!counts.has(id)) order.push(id);
        counts.set(id, (counts.get(id) ?? 0) + 1);
      }
    }
    const entries: GenreAggregateEntry[] = [];
    for (const id of order) {
      const genre = byId.get(id);
      if (!genre) continue;
      const count = counts.get(id) ?? 0;
      entries.push({ genre, count, onAll: count === ordered.length });
    }
    return { entries, memberCount: ordered.length };
  }, [members, genres]);
};

/** One track's genres resolved to vocabulary rows, in stored position order. */
export const useTrackGenres = (trackId: number): GenreRow[] =>
  useOrganizeStore(
    useShallow((s) => {
      const row = s.org.membership.find((r) => r.track_id === trackId);
      if (!row) return [];
      const byId = new Map(s.genres.map((g) => [g.id, g] as const));
      return row.genre_ids
        .map((id) => byId.get(id))
        .filter((g): g is GenreRow => g !== undefined);
    }),
  );

export const useAlbumTracks = (albumId: number): AlbumTrackRow[] =>
  useOrganizeStore(
    useShallow((s) =>
      s.org.membership
        .filter((r) => r.album_id === albumId)
        .sort(compareMemberOrder),
    ),
  );

export const useSelection = (): Set<number> => useOrganizeStore((s) => s.selection);
export const useCanUndo = (): boolean => useOrganizeStore((s) => s.past.length > 0);
export const useCanRedo = (): boolean => useOrganizeStore((s) => s.future.length > 0);

/** True while the given albums-from-tags batch is the latest undo step, so undo would revert it. */
export const useIsLatestTagBatch = (receipt: TagAlbumReceipt | null): boolean =>
  useOrganizeStore((s) => {
    const top = s.past[s.past.length - 1];
    return receipt != null && top?.kind === "tagBatch" && top.receipt === receipt;
  });

/** True while the given duplicate merge is the latest undo step, so undo would revert it. */
export const useIsLatestMerge = (receipt: MergeReceipt | null): boolean =>
  useOrganizeStore((s) => {
    const top = s.past[s.past.length - 1];
    return receipt != null && top?.kind === "duplicateMerge" && top.receipt === receipt;
  });

/** True while the given album merge is the latest undo step, so undo would revert it. */
export const useIsLatestAlbumMerge = (receipts: AlbumMergeReceipt[] | null): boolean =>
  useOrganizeStore((s) => {
    const top = s.past[s.past.length - 1];
    return receipts != null && top?.kind === "albumMerge" && top.receipts.some((r) => receipts.includes(r));
  });
export const useOrgError = (): string | null => useOrganizeStore((s) => s.error);

export const useLoadOrganization = () => useOrganizeStore((s) => s.loadOrganization);
export const useResetHistory = () => useOrganizeStore((s) => s.resetHistory);
export const useLoadGenres = () => useOrganizeStore((s) => s.loadGenres);
export const useClearError = () => useOrganizeStore((s) => s.clearError);
export const useCommitAlbumFields = () => useOrganizeStore((s) => s.commitAlbumFields);
export const useCommitTrackOverrides = () => useOrganizeStore((s) => s.commitTrackOverrides);
export const useSetAlbumLayout = () => useOrganizeStore((s) => s.setAlbumLayout);
export const useAssignTracks = () => useOrganizeStore((s) => s.assignTracks);
export const useUnassignTracks = () => useOrganizeStore((s) => s.unassignTracks);
export const useRecordRatings = () => useOrganizeStore((s) => s.recordRatings);
export const useUndo = () => useOrganizeStore((s) => s.undo);
export const useRedo = () => useOrganizeStore((s) => s.redo);
export const useCreateAlbum = () => useOrganizeStore((s) => s.createAlbum);
export const useCreateAlbumsFromTags = () => useOrganizeStore((s) => s.createAlbumsFromTags);
export const useMergeDuplicates = () => useOrganizeStore((s) => s.mergeDuplicates);
export const useMergeAlbums = () => useOrganizeStore((s) => s.mergeAlbums);
export const useCreateSingle = () => useOrganizeStore((s) => s.createSingle);
export const useDeleteAlbum = () => useOrganizeStore((s) => s.deleteAlbum);
export const useDeleteAlbums = () => useOrganizeStore((s) => s.deleteAlbums);
export const useSetAlbumCover = () => useOrganizeStore((s) => s.setAlbumCover);
export const useRemoveAlbumCover = () => useOrganizeStore((s) => s.removeAlbumCover);
export const useSetTrackKeepOwnCover = () => useOrganizeStore((s) => s.setTrackKeepOwnCover);
export const useCreateGenre = () => useOrganizeStore((s) => s.createGenre);
export const useRenameGenre = () => useOrganizeStore((s) => s.renameGenre);
export const useDeleteGenre = () => useOrganizeStore((s) => s.deleteGenre);
export const useMergeGenres = () => useOrganizeStore((s) => s.mergeGenres);
export const useGenreRemovalImpact = () => useOrganizeStore((s) => s.genreRemovalImpact);
export const useAddAlbumGenre = () => useOrganizeStore((s) => s.addAlbumGenre);
export const useRemoveAlbumGenre = () => useOrganizeStore((s) => s.removeAlbumGenre);
export const useSetTrackGenres = () => useOrganizeStore((s) => s.setTrackGenres);
export const useToggleSelect = () => useOrganizeStore((s) => s.toggleSelect);
export const useSelectOnly = () => useOrganizeStore((s) => s.selectOnly);
export const useSelectRange = () => useOrganizeStore((s) => s.selectRange);
export const useAddSelection = () => useOrganizeStore((s) => s.addSelection);
export const useRemoveSelection = () => useOrganizeStore((s) => s.removeSelection);
export const useClearSelection = () => useOrganizeStore((s) => s.clearSelection);
