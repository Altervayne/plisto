/*
 * The app store: the library of roots, the state of a scan, and the indexed rows. Actions own the IPC
 * orchestration so components stay presentational and read narrow slices. A blocking scan runs through
 * one channel/progress/done/error runner; a quiet scan is the backend's background sync, whose events
 * drive the same scan state and patch the rows by id. The grid sorts and filters the rows client-side.
 */

// -- Library Imports --
import { create } from "zustand";

// -- Local Imports --
import {
  addRoot as addRootCmd,
  cancelScan,
  createScanChannel,
  getTracksByIds,
  listRoots,
  listTracks,
  removeMissingTracks as removeMissingTracksCmd,
  removeRoot as removeRootCmd,
  relinkCandidates,
  locateFolder as locateFolderCmd,
  relocateRoot as relocateRootCmd,
  rescanAll as rescanAllCmd,
  rescanLibrary,
  setTrackEdit as setTrackEditCmd,
  setTrackGenres as setTrackGenresCmd,
} from "../lib/ipc";
import { pickFolder } from "../lib/dialog";
import { busyKind } from "../lib/busyError";
import type { BusyKind } from "../lib/busyError";
import { showFileWriteBusy } from "./fileWrites/store";
import { createProjectionLoader } from "./projectionLoad";
import {
  deltaWait,
  keepEqualRows,
  mergeDelta,
  mergeRowsById,
  NO_DELTA,
  offlineRootIds,
  orgNeedsReload,
  PACE_AFTER_IDS,
  summaryFromSync,
} from "./librarySync";
import type { LibrarySummary, PendingDelta } from "./librarySync";
import { reportLibraryChange } from "./plugins/libraryWatch";
import { bestCandidate, needsRelinkCheck } from "./relocate";
import type { LocateFolderResult, RelinkOffer, RelocateResult } from "./relocate";

// -- Type Imports --
import type { GridFacet, GroupDimension } from "../components/tracks/trackFacets";

// -- State Imports --
// The organize store depends on this one (runtime only), and the playlists store depends on the organize
// store, so these back-references are safe cycles: each is touched solely inside actions. The organize
// store mirrors a peek edit into the album membership projection; the purge reloads the playlists so a
// gone track's cascaded slots leave the playlist view too.
import { orgLoader, useOrganizeStore } from "./organize/store";
import { usePinsStore, pinsLoader } from "./pins/store";
import { playlistsLoader, usePlaylistsStore } from "./playlists/store";
// Reaches back here through the player store; boot is its only use, so the cycle stays runtime-only.
import { useVisualizerDefaults } from "./player/visualizerDefaults";

// -- Type Imports --
import type { Channel } from "@tauri-apps/api/core";
import type {
  LibraryDelta,
  LibrarySyncStatus,
  LibrarySyncSummary,
  LibrarySyncTick,
  LocateFolderOutcome,
  PurgeSummary,
  RatingRow,
  Root,
  RootWatchState,
  ScanProgress,
  ScanSummary,
  TrackEditFields,
  TrackRow,
} from "../types";

/** Where a scan is in its life: never started, running, finished, or failed. */
export type ScanStatus = "idle" | "scanning" | "done" | "error";

/**
 * How a scan presents. A blocking scan owns the screen (the first library scan, adding a folder): the
 * gate overlays its progress and replaces the shell on failure. A quiet scan runs behind the shell and
 * reports only through the title bar and Settings.
 */
export type ScanMode = "blocking" | "quiet";

/**
 * A surface that must not see rows shift under it: the albums-from-tags write, the gone-tracks purge
 * (its confirm and its run), a folder locate, a running export, a restore and a tag write (its preview
 * and its run). While any is held, sync deltas gather unapplied.
 */
export type SyncHold = "tagAlbums" | "purgeConfirm" | "purge" | "locate" | "export" | "restore" | "stamp";

/** What the user chose on the relink prompt: move the offline root here, add the folder anew, or neither. */
export type RelinkChoice = "relink" | "asNew" | "cancel";

/** The grid's sort, structurally the table lib's SortingState but without the coupling. */
export type GridSort = { id: string; desc: boolean }[];

/** How the flat file list draws: the dense table or the cover wall. */
export type FilesViewMode = "table" | "cards";

/** The top-bar library label: the sole root's path when there is one, else the folder count. */
export type LibraryLabel =
  | { kind: "single"; path: string }
  | { kind: "many"; count: number };

interface ScanState {
  status: ScanStatus;
  mode: ScanMode;
  progress: ScanProgress | null;
  // The last landed scan's or background session's summary. Kept while the next one runs, so its
  // offline roots stay flagged until a fresh summary replaces them.
  summary: LibrarySummary | null;
  error: string | null;
  // Epoch ms of the last background session's end; null until one has ended.
  checkedAt: number | null;
  // The tracks the last quiet scan added, stamped so the same count twice still reads as a new event.
  added: { n: number; at: number } | null;
}

interface AppStore {
  roots: Root[];
  booted: boolean;
  // The first roots or tracks read is outstanding past the stall threshold; the boot gate stays up.
  bootStalled: boolean;
  scan: ScanState;
  tracks: TrackRow[];
  // Each root's watch mode as the background sync last reported it.
  rootStates: RootWatchState[];
  // The surfaces currently holding sync deltas back, and the deltas gathered meanwhile.
  syncHolds: SyncHold[];
  pendingDelta: PendingDelta;
  // Each flat destination owns its own sort/search so their filters never leak into one another. The
  // library surface (All Tracks) also carries facet chips and a view mode; Files keeps only sort and
  // search. All of it lives here, not in the grid, so a re-scan (which unmounts the grid) does not lose it.
  librarySort: GridSort;
  librarySearch: string;
  libraryFacets: GridFacet[];
  // Narrows All Tracks to the tracks the Home box flags, alongside the facet chips: a track must pass
  // the facets AND be missing metadata. Its own slot so the chip clears apart from the facets.
  libraryMissingMetadata: boolean;
  // Narrows All Tracks to the tracks whose source file is gone from disk (missing_at set), alongside the
  // facet chips: a track must pass the facets AND be gone. Its own slot, parallel to missing-metadata, so
  // its chip clears apart and the purge action keys off it.
  libraryGone: boolean;
  libraryGroupBy: GroupDimension;
  libraryView: FilesViewMode;
  // A track a surface outside All Tracks asked to show: All Tracks opens its peek and scrolls it into
  // view, then clears the request. Null when nothing is pending.
  libraryRevealId: number | null;
  filesSort: GridSort;
  filesSearch: string;
  // A picked folder that looks like a moved root, held while the relink prompt asks what to do.
  relinkOffer: RelinkOffer | null;
  boot: () => Promise<void>;
  retryBoot: () => void;
  loadRoots: () => Promise<boolean>;
  addRoot: () => Promise<void>;
  addRootPath: (path: string) => Promise<boolean>;
  relocateRoot: (rootId: number, path: string) => Promise<RelocateResult>;
  locateFolder: (rootId: number, folder: string, newPath: string) => Promise<LocateFolderResult>;
  resolveRelink: (choice: RelinkChoice) => Promise<RelocateResult | null>;
  removeRoot: (id: number, dropPendingWrites?: boolean) => Promise<void>;
  rescanAll: () => Promise<void>;
  rescanQuiet: (rootId?: number) => Promise<void>;
  cancel: () => Promise<void>;
  loadTracks: () => Promise<boolean>;
  seedSync: (status: LibrarySyncStatus) => void;
  applySyncTick: (tick: LibrarySyncTick) => void;
  applySyncSummary: (summary: LibrarySyncSummary) => void;
  setRootStates: (states: RootWatchState[]) => void;
  queueDelta: (delta: LibraryDelta) => void;
  flushDelta: () => Promise<void>;
  flushDeltaNow: () => void;
  holdSync: (hold: SyncHold) => void;
  releaseSync: (hold: SyncHold) => void;
  purgeGoneTracks: (trackIds: number[]) => Promise<PurgeSummary>;
  editTrack: (trackId: number, fields: TrackEditFields) => Promise<void>;
  setTrackGenres: (trackId: number, genreIds: number[]) => Promise<void>;
  patchTrackRatings: (rows: RatingRow[]) => number[];
  setLibrarySort: (sort: GridSort) => void;
  setLibrarySearch: (search: string) => void;
  setLibraryFacets: (facets: GridFacet[]) => void;
  setLibraryMissingMetadata: (on: boolean) => void;
  setLibraryGone: (on: boolean) => void;
  setLibraryGroupBy: (groupBy: GroupDimension) => void;
  setLibraryView: (view: FilesViewMode) => void;
  revealLibraryTrack: (trackId: number) => void;
  clearLibraryReveal: () => void;
  setFilesSort: (sort: GridSort) => void;
  setFilesSearch: (search: string) => void;
  reset: () => void;
}

const idleScan: ScanState = {
  status: "idle",
  mode: "blocking",
  progress: null,
  summary: null,
  error: null,
  checkedAt: null,
  added: null,
};

// The quiet error when the rows could not be reloaded after a background change. Never shown raw.
const RELOAD_FAILED = "library reload failed";

/** Whether the scan state belongs to a blocking scan still running, which nothing quiet may touch. */
function blockingRun(scan: ScanState): boolean {
  return scan.status === "scanning" && scan.mode === "blocking";
}

/** Whether a background session is running, which paces the deltas it sends. */
function quietRun(scan: ScanState): boolean {
  return scan.status === "scanning" && scan.mode === "quiet";
}

// The ids of every track filed in an album or single.
function filedIds(): Set<number> {
  return new Set(useOrganizeStore.getState().org.membership.map((m) => m.track_id));
}

export const useAppStore = create<AppStore>((set, get) => {
  // Drives the scan state from a blocking job's progress and outcome, over a fresh channel. A
  // cancelled run still resolves with a summary, so it lands in 'done' with the partial index intact.
  // The job may resolve with more than a summary: `summaryOf` reads the summary out of its result, or
  // null when the job was refused and nothing ran, which restores the scan state from before the run.
  // Returns the job's result, or null on a failure, so the caller reloads only on a landed scan.
  const runScanJob = async <T>(
    job: (channel: Channel<ScanProgress>) => Promise<T>,
    summaryOf: (result: T) => ScanSummary | null,
  ): Promise<T | null> => {
    const before = get().scan;
    set({ scan: { ...before, status: "scanning", mode: "blocking", progress: null, error: null } });

    const channel = createScanChannel((progress) => {
      // scanned is monotonic on the backend; guard against an out-of-order tick regressing it.
      const prev = get().scan.progress;
      const scanned = prev ? Math.max(prev.scanned, progress.scanned) : progress.scanned;
      set((s) => ({ scan: { ...s.scan, progress: { ...progress, scanned } } }));
    });

    try {
      const result = await job(channel);
      const summary = summaryOf(result);
      if (!summary) {
        set({ scan: before });
        return result;
      }
      set((s) => ({ scan: { ...s.scan, status: "done", summary: { ...summary, source: "blocking" } } }));
      return result;
    } catch (e) {
      // Background passes yield to this scan, so a busy lock means a user write is mid-flight. That
      // is worth a quiet note, never the full-screen failure.
      const busy = busyKind(e);
      if (busy === "fileWrite") {
        // A file write holds the lock: leave the scan state alone and tell the user why nothing ran.
        set({ scan: before });
        showFileWriteBusy();
        return null;
      }
      if (busy === "scan") {
        set({ scan: { ...before, status: "error", mode: "quiet", error: String(e) } });
        return null;
      }
      set((s) => ({ scan: { ...s.scan, status: "error", error: String(e) } }));
      return null;
    }
  };

  const rootsLoader = createProjectionLoader({
    name: "roots",
    read: () => listRoots(),
    apply: (roots) => set({ roots }),
    onFlags: ({ stalled }) => set({ bootStalled: stalled }),
  });
  const tracksLoader = createProjectionLoader({
    name: "tracks",
    read: async () => (await listTracks({})).rows,
    apply: (tracks) => set((s) => ({ tracks: keepEqualRows(s.tracks, tracks, (r) => r.id) })),
    onFlags: ({ stalled }) => set({ bootStalled: stalled }),
  });
  // A function: the organize store and this one import each other, so its loader may not exist yet here.
  const loaders = () => [rootsLoader, tracksLoader, orgLoader, playlistsLoader, pinsLoader];

  // Reloads the roots, tracks and organization. Each read keeps its current rows on failure; the
  // result says whether all three landed.
  const refreshLibrary = async (): Promise<boolean> => {
    // A tracks or organization read still on its first load is deferred, not failed: its loader refreshes
    // it on landing. Sampled before the call, since the first read may land while it returns.
    const tracksFirst = !tracksLoader.isReady();
    const orgFirst = !orgLoader.isReady();
    const roots = await get().loadRoots();
    const tracks = await get().loadTracks();
    const org = await useOrganizeStore.getState().refreshOrganization();
    return roots && (tracks || tracksFirst) && (org || orgFirst);
  };

  // The library reload plus what a relocate merge repoints outside it: playlist slots and the
  // visualizer defaults keyed on track ids.
  const refreshAfterRelocate = async (): Promise<void> => {
    await refreshLibrary();
    await Promise.all([
      usePlaylistsStore.getState().load(),
      usePinsStore.getState().load(),
      useVisualizerDefaults.getState().load(),
    ]);
  };

  // Scans `path` in as a new root behind the blocking overlay and reloads the roots and rows on success.
  const ingestRoot = async (path: string): Promise<boolean> => {
    const summary = await runScanJob((channel) => addRootCmd(path, channel), (s) => s);
    if (summary) {
      await get().loadRoots();
      await get().loadTracks();
    }
    return summary != null;
  };

  // Marks the last quiet check as failed, unless a blocking scan owns the state.
  const failQuietly = (error: string) => {
    const { scan } = get();
    if (blockingRun(scan)) return;
    set({ scan: { ...scan, status: "error", mode: "quiet", error } });
  };

  // Reloads the organization when the rows that replaced `before` touched a filed track's membership
  // columns; the result says whether it is current.
  const refreshOrgFor = async (before: TrackRow[], fresh: TrackRow[]): Promise<boolean> => {
    if (!orgNeedsReload(before, fresh, filedIds())) return true;
    return useOrganizeStore.getState().refreshOrganization();
  };

  // Applies one batch of gathered deltas: fetch the changed rows and patch them in by id, falling
  // back to a full keep-on-error refresh on a reload or a failed fetch. Album membership rows carry
  // track columns too, so a filed track whose columns changed also refreshes the organization.
  const applyDelta = async ({ ids, reload }: PendingDelta) => {
    // A change event proves the backend is answering: a read still waiting tries again at once.
    for (const loader of loaders()) loader.wake();
    const before = get().tracks;
    if (!reload) {
      const rows = await getTracksByIds(ids).catch(() => null);
      if (rows) {
        set((s) => ({ tracks: mergeRowsById(s.tracks, rows) }));
        if (!(await refreshOrgFor(before, rows))) failQuietly(RELOAD_FAILED);
        return;
      }
    }
    // The full fallback: the organization reloads only when the fresh rows call for it, or when the
    // tracks read failed and nothing says what changed.
    const tracksFirst = !tracksLoader.isReady();
    const orgFirst = !orgLoader.isReady();
    const roots = await get().loadRoots();
    const tracks = await get().loadTracks();
    const org = tracks
      ? await refreshOrgFor(before, get().tracks)
      : await useOrganizeStore.getState().refreshOrganization();
    if (!(roots && (tracks || tracksFirst) && (org || orgFirst))) failQuietly(RELOAD_FAILED);
  };

  // One flush at a time; a delta that lands mid-flush is picked up by the same loop unless a session's
  // pacing defers it to the timer.
  let flushing = false;
  // When the running session last applied a delta, and how many ids it has applied; null and 0
  // outside a session.
  let lastAppliedAt: number | null = null;
  let sessionIds = 0;
  let flushTimer: ReturnType<typeof setTimeout> | null = null;

  const clearFlushTimer = () => {
    if (flushTimer != null) clearTimeout(flushTimer);
    flushTimer = null;
  };

  const waitNow = () => deltaWait(Date.now(), lastAppliedAt, quietRun(get().scan), sessionIds);

  const hasPending = () => {
    const { pendingDelta, syncHolds } = get();
    return syncHolds.length === 0 && (pendingDelta.reload || pendingDelta.ids.length > 0);
  };

  // Applies the gathered deltas now, or once the running session's interval has passed.
  const scheduleFlush = () => {
    const wait = waitNow();
    if (wait === 0) {
      void get().flushDelta();
      return;
    }
    flushTimer ??= setTimeout(() => {
      flushTimer = null;
      void get().flushDelta();
    }, wait);
  };

  return {
    roots: [],
    booted: false,
    bootStalled: false,
    scan: idleScan,
    tracks: [],
    rootStates: [],
    syncHolds: [],
    pendingDelta: NO_DELTA,
    librarySort: [],
    librarySearch: "",
    libraryFacets: [],
    libraryMissingMetadata: false,
    libraryGone: false,
    libraryGroupBy: "none",
    libraryView: "table",
    libraryRevealId: null,
    filesSort: [],
    filesSearch: "",
    relinkOffer: null,

    // The first roots and tracks reads never give up: a failure or a hang holds the loading gate, and
    // never lands on onboarding as an empty library. An empty answer is not a failure, so a genuinely
    // empty library still resolves at once.
    boot: async () => {
      // Not awaited: the stage draws the global pick until the defaults land.
      void useVisualizerDefaults.getState().load();
      await rootsLoader.start();
      // Open into the last index when the library has roots; the background sync runs its own startup
      // pass to catch up on what changed while the app was closed.
      if (get().roots.length > 0) await tracksLoader.start();
      // Not awaited: a hung read must not blank the window. Readers wait on the projection status.
      void orgLoader.start();
      void playlistsLoader.start();
      void pinsLoader.start();
      set({ booted: true });
    },

    // The stalled gate's Try again: asks the folder and track reads for an attempt at once.
    retryBoot: () => {
      rootsLoader.wake();
      tracksLoader.wake();
    },

    // A reload that still fails after its retries keeps the current roots, so a failed reload never
    // drops a stocked library back to onboarding.
    loadRoots: () => rootsLoader.reload(),

    // While a root is offline or all-missing, a picked folder is first checked against it: a likely
    // match parks as an offer for the relink prompt instead of being added. A failed check reads as no
    // match, so the add always goes ahead.
    addRoot: async () => {
      const path = await pickFolder();
      if (!path) return;
      const { roots, rootStates, scan } = get();
      const offline = offlineRootIds(rootStates, scan.summary?.offline_roots ?? []);
      if (needsRelinkCheck(roots, offline)) {
        const candidate = await relinkCandidates(path).then(bestCandidate, () => null);
        if (candidate) {
          set({ relinkOffer: { path, candidate } });
          return;
        }
      }
      await ingestRoot(path);
    },

    // Indexes an already-known folder as a root, the same ingest addRoot runs once a folder is picked.
    // The splicer hands its finished output folder here to bring the fresh cuts into the library.
    addRootPath: ingestRoot,

    // Points a root at a new folder and rescans it behind the blocking overlay. A refusal changed
    // nothing, so it leaves the scan state as it was. A done relocate reloads every projection it
    // touched: roots (paths and counts), tracks, the organize view (a merge can empty albums) and the
    // playlists (a merge repoints slots). A rescan failure after the commit still changed the roots,
    // so it reloads the same way and reports failed; the gate carries the error. A busy refusal is
    // reported inline by the caller, so it leaves the scan state as it was rather than a quiet error.
    relocateRoot: async (rootId, path) => {
      const before = get().scan;
      let busy: BusyKind | null = null;
      const outcome = await runScanJob(
        (channel) =>
          relocateRootCmd(rootId, path, channel).catch((e) => {
            busy = busyKind(e);
            throw e;
          }),
        (o) => (o.kind === "done" ? o.summary : null),
      );
      if (!outcome) {
        if (busy) {
          set({ scan: before });
          return { kind: "busy", by: busy };
        }
        await refreshAfterRelocate();
        return { kind: "failed" };
      }
      if (outcome.kind === "done") {
        await refreshAfterRelocate();
      }
      return outcome;
    },

    // Points the gone tracks under a folder at where they moved to. No scan runs, so there is no overlay.
    // Sync deltas are held from before the write, as for a purge. A done outcome reloads what it touched,
    // the visualizer defaults included (a merge folds a row's pick onto the kept track); a refusal changed
    // nothing, so it reloads nothing. A busy lock is reported to the caller, and so is a second call while
    // one runs: holds dedupe by name, so its release would end the first one's hold early.
    locateFolder: async (rootId, folder, newPath) => {
      if (get().syncHolds.includes("locate")) return { kind: "busy" };
      get().holdSync("locate");
      try {
        let outcome: LocateFolderOutcome;
        try {
          outcome = await locateFolderCmd(rootId, folder, newPath);
        } catch (e) {
          const by = busyKind(e);
          return by ? { kind: "busy", by } : { kind: "failed", message: String(e) };
        }
        if (outcome.kind !== "done") return outcome;
        await get().loadRoots();
        await get().loadTracks();
        await useOrganizeStore.getState().loadOrganization();
        await Promise.all([
          usePlaylistsStore.getState().load(),
          usePinsStore.getState().load(),
          useVisualizerDefaults.getState().load(),
        ]);
        return outcome;
      } finally {
        get().releaseSync("locate");
      }
    },

    // Closes the relink prompt and carries out the choice. Only a relink has a result to report.
    resolveRelink: async (choice) => {
      const offer = get().relinkOffer;
      if (!offer) return null;
      set({ relinkOffer: null });
      if (choice === "relink") return get().relocateRoot(offer.candidate.root_id, offer.path);
      if (choice === "asNew") await ingestRoot(offer.path);
      return null;
    },

    removeRoot: async (id, dropPendingWrites = false) => {
      await removeRootCmd(id, dropPendingWrites);
      await get().loadRoots();
      await get().loadTracks();
      // The removal sweeps emptied albums, the entries that referenced them, and the removed tracks' slots.
      await useOrganizeStore.getState().refreshOrganization();
      await usePlaylistsStore.getState().load();
      await usePinsStore.getState().load();
    },

    // The gate's retry after a failed blocking scan, so it stays blocking. Every other rescan is quiet.
    rescanAll: async () => {
      const summary = await runScanJob((channel) => rescanAllCmd(channel), (s) => s);
      if (summary) await get().loadTracks();
    },

    // The one entry for every quiet rescan: one root when given, else the whole library. It only
    // queues a background pass, joining a running session; progress and results arrive as sync events.
    rescanQuiet: async (rootId) => {
      try {
        await rescanLibrary(rootId);
      } catch (e) {
        failQuietly(String(e));
      }
    },

    cancel: async () => {
      await cancelScan();
    },

    // Like loadRoots, a reload that still fails after its retries keeps the current rows, so a stocked
    // library is never emptied by one failed read.
    loadTracks: () => tracksLoader.reload(),

    // ---- Background sync ----

    // The snapshot read once on subscribe, for whatever the sync sent before anyone listened.
    seedSync: (status) => {
      set({ rootStates: status.roots });
      if (status.running) {
        get().applySyncTick({
          running: true,
          scanned: status.scanned,
          total: status.total,
          deferred: 0,
        });
      }
    },

    // A running session reads as a quiet scan; its last tick ends it. A blocking scan owns the state
    // while it runs, so ticks are ignored until it lands.
    applySyncTick: (tick) => {
      const { scan } = get();
      if (blockingRun(scan)) return;
      if (tick.running) {
        set({
          scan: {
            ...scan,
            status: "scanning",
            mode: "quiet",
            error: null,
            progress: {
              phase: tick.total > 0 ? "reading" : "enumerating",
              scanned: tick.scanned,
              total: tick.total,
              errors: 0,
              done: false,
            },
          },
        });
        return;
      }
      if (scan.status !== "scanning") return;
      set({ scan: { ...scan, status: "done", mode: "quiet", progress: null } });
      // The session is over: what it gathered applies now, and the next one starts unpaced.
      lastAppliedAt = null;
      sessionIds = 0;
      void get().flushDelta();
    },

    // A session's end: its totals become the summary line, it counts as a check, and what it added
    // shows as the passing caption. Unreadable files are reported, not treated as a failed check.
    applySyncSummary: (totals) => {
      const { scan } = get();
      const at = Date.now();
      set({
        scan: {
          ...scan,
          summary: summaryFromSync(totals),
          checkedAt: at,
          added: totals.inserted > 0 ? { n: totals.inserted, at } : scan.added,
        },
      });
      // The roots' track counts are not in the deltas, so read them fresh.
      void get()
        .loadRoots()
        .then((ok) => {
          if (!ok) failQuietly(RELOAD_FAILED);
        });
    },

    setRootStates: (rootStates) => set({ rootStates }),

    // A large running session's deltas gather and apply at most once per interval; its end flushes them.
    queueDelta: (delta) => {
      set((s) => ({ pendingDelta: mergeDelta(s.pendingDelta, delta) }));
      scheduleFlush();
    },

    // Applies the gathered deltas unless a surface holds them back; a release flushes again.
    flushDelta: async () => {
      if (flushing) return;
      flushing = true;
      clearFlushTimer();
      try {
        let first = true;
        while (get().syncHolds.length === 0) {
          const pending = get().pendingDelta;
          if (!pending.reload && pending.ids.length === 0) break;
          if (!first && waitNow() > 0) break;
          first = false;
          set({ pendingDelta: NO_DELTA });
          const running = quietRun(get().scan);
          lastAppliedAt = running ? Date.now() : null;
          // A reload stands for more ids than the cap, so it paces the session at once.
          sessionIds = running ? sessionIds + (pending.reload ? PACE_AFTER_IDS : pending.ids.length) : 0;
          await applyDelta(pending);
        }
      } finally {
        flushing = false;
      }
      // Whatever arrived while this flush ran, or was deferred by the pacing, always has a way out.
      if (hasPending() && flushTimer == null) scheduleFlush();
    },

    // A user's own write reports through the same deltas: its rows apply at once, and so does a delta
    // that lands after the write resolved.
    flushDeltaNow: () => {
      lastAppliedAt = null;
      void get().flushDelta();
    },

    holdSync: (hold) => {
      set((s) => (s.syncHolds.includes(hold) ? s : { syncHolds: [...s.syncHolds, hold] }));
    },

    releaseSync: (hold) => {
      set((s) => ({ syncHolds: s.syncHolds.filter((h) => h !== hold) }));
      void get().flushDelta();
    },

    // Purges the gone tracks in `trackIds` for good, then reloads every projection they touched: the
    // track store (All Tracks, History, Home), the roots (their counts drop), the organize view (an
    // emptied album is swept), and the playlists (a gone track's slots cascade away). The backend guards
    // the DELETE on missing_at, so a present id can never be dropped. Sync deltas wait until it is done.
    purgeGoneTracks: async (trackIds) => {
      get().holdSync("purge");
      try {
        const summary = await removeMissingTracksCmd(trackIds);
        await get().loadRoots();
        await get().loadTracks();
        await useOrganizeStore.getState().loadOrganization();
        await usePlaylistsStore.getState().load();
        await usePinsStore.getState().load();
        return summary;
      } finally {
        get().releaseSync("purge");
      }
    },

    // The Files-view peek edits tags and genres optimistically: patch the row, fire the write, reload
    // from truth on a failed persist. The album drawer edits the same commands through the organize
    // store, so either surface's next reload reconciles the two views.
    editTrack: async (trackId, fields) => {
      set((s) => ({
        tracks: s.tracks.map((r) =>
          r.id === trackId
            ? {
                ...r,
                title_edit: fields.title,
                artist_edit: fields.artist,
                album_edit: fields.album,
                album_artist_edit: fields.album_artist,
                year_edit: fields.year,
                disc_edit: fields.disc_no,
              }
            : r,
        ),
      }));
      // Mirror the edit into the album membership projection so the folder view's row updates with the peek.
      useOrganizeStore.getState().reprojectTrackFromApp(trackId);
      try {
        await setTrackEditCmd(trackId, fields);
        reportLibraryChange({ track_ids: [trackId], albums: false, playlists: false });
      } catch {
        await get().loadTracks();
      }
    },

    setTrackGenres: async (trackId, genreIds) => {
      set((s) => ({
        tracks: s.tracks.map((r) => (r.id === trackId ? { ...r, genre_ids: genreIds } : r)),
      }));
      useOrganizeStore.getState().reprojectTrackFromApp(trackId);
      try {
        await setTrackGenresCmd(trackId, genreIds);
        reportLibraryChange({ track_ids: [trackId], albums: false, playlists: false });
      } catch {
        await get().loadTracks();
      }
    },

    // Writes stored rating rows onto the loaded tracks and returns the ids that changed. A row equal to
    // what the track holds leaves it untouched, so replaying an optimistic patch is free.
    patchTrackRatings: (rows) => {
      const byId = new Map(rows.map((r) => [r.track_id, r]));
      const changed: number[] = [];
      const tracks = get().tracks.map((t) => {
        const r = byId.get(t.id);
        if (
          !r ||
          ((t.stars ?? null) === r.stars &&
            (t.favourite ?? false) === r.favourite &&
            (t.favourite_at ?? null) === r.favourite_at)
        ) {
          return t;
        }
        changed.push(t.id);
        return { ...t, stars: r.stars, favourite: r.favourite, favourite_at: r.favourite_at };
      });
      if (changed.length > 0) set({ tracks });
      return changed;
    },

    setLibrarySort: (librarySort) => set({ librarySort }),
    setLibrarySearch: (librarySearch) => set({ librarySearch }),
    setLibraryFacets: (libraryFacets) => set({ libraryFacets }),
    setLibraryMissingMetadata: (libraryMissingMetadata) => set({ libraryMissingMetadata }),
    setLibraryGone: (libraryGone) => set({ libraryGone }),
    setLibraryGroupBy: (libraryGroupBy) => set({ libraryGroupBy }),
    setLibraryView: (libraryView) => set({ libraryView }),
    revealLibraryTrack: (libraryRevealId) => set({ libraryRevealId }),
    clearLibraryReveal: () => set({ libraryRevealId: null }),
    setFilesSort: (filesSort) => set({ filesSort }),
    setFilesSearch: (filesSearch) => set({ filesSearch }),

    reset: () => {
      for (const loader of loaders()) loader.reset();
      clearFlushTimer();
      lastAppliedAt = null;
      sessionIds = 0;
      set({
        roots: [],
        booted: false,
        bootStalled: false,
        scan: idleScan,
        tracks: [],
        rootStates: [],
        syncHolds: [],
        pendingDelta: NO_DELTA,
        librarySort: [],
        librarySearch: "",
        libraryFacets: [],
        libraryMissingMetadata: false,
        libraryGone: false,
        libraryGroupBy: "none",
        libraryView: "table",
        libraryRevealId: null,
        filesSort: [],
        filesSearch: "",
        relinkOffer: null,
      });
    },
  };
});

// -- Selectors (narrow: each returns one primitive or one stable reference) --

export const useRoots = (): Root[] => useAppStore((s) => s.roots);
export const useBooted = (): boolean => useAppStore((s) => s.booted);
/** True while the first roots or tracks read has been outstanding past the stall threshold. */
export const useBootStalled = (): boolean => useAppStore((s) => s.bootStalled);

/**
 * The top-bar library label from the roots: one root reads as its path, several as a count, null when
 * empty. Built here, not as a store selector, so the fresh object never destabilizes a subscription.
 */
export const useLibraryLabel = (): LibraryLabel | null => {
  const roots = useRoots();
  if (roots.length === 0) return null;
  if (roots.length === 1) return { kind: "single", path: roots[0].path };
  return { kind: "many", count: roots.length };
};

export const useScanStatus = (): ScanStatus => useAppStore((s) => s.scan.status);
export const useScanProgress = (): ScanProgress | null =>
  useAppStore((s) => s.scan.progress);
export const useScanSummary = (): LibrarySummary | null =>
  useAppStore((s) => s.scan.summary);
export const useScanError = (): string | null => useAppStore((s) => s.scan.error);
export const useScanMode = (): ScanMode => useAppStore((s) => s.scan.mode);
export const useScanCheckedAt = (): number | null => useAppStore((s) => s.scan.checkedAt);
export const useScanAdded = (): { n: number; at: number } | null =>
  useAppStore((s) => s.scan.added);

const NO_ROOTS: number[] = [];

/** Whether a blocking scan is running; a quiet one never locks the folder actions. */
export const useBlockingScan = (): boolean => useAppStore((s) => blockingRun(s.scan));

// The offline list of the last two inputs seen. Every caller gets the same array, which the gone
// grouping keys on: a list per component would make each one regroup the library.
let offlineMemo: { states: RootWatchState[]; lastSummary: number[]; ids: number[] } | null = null;

function offlineIds(states: RootWatchState[], lastSummary: number[]): number[] {
  if (offlineMemo?.states !== states || offlineMemo.lastSummary !== lastSummary) {
    offlineMemo = { states, lastSummary, ids: offlineRootIds(states, lastSummary) };
  }
  return offlineMemo.ids;
}

/** The roots to flag offline: unreachable by the sync's latest report, or skipped by the last summary. */
export const useOfflineRoots = (): number[] => {
  const states = useAppStore((s) => s.rootStates);
  const lastSummary = useAppStore((s) => s.scan.summary?.offline_roots ?? NO_ROOTS);
  return offlineIds(states, lastSummary);
};

/** Whether the last quiet scan, or the reload after it, failed. */
export const useQuietCheckFailed = (): boolean =>
  useAppStore((s) => s.scan.status === "error" && s.scan.mode === "quiet");

// The gone count of the last tracks list counted. The selector runs on every store change, scan ticks
// included, so it counts once per list rather than once per call.
let goneMemo: { tracks: TrackRow[]; n: number } | null = null;

function goneCount(tracks: TrackRow[]): number {
  if (goneMemo?.tracks !== tracks) {
    let n = 0;
    for (const r of tracks) if (r.missing_at != null) n += 1;
    goneMemo = { tracks, n };
  }
  return goneMemo.n;
}

/** How many indexed tracks have their source file gone from disk. */
export const useGoneCount = (): number => useAppStore((s) => goneCount(s.tracks));

/** Applies the gathered sync deltas at once, for a caller whose own write just reported through them. */
export function flushLibraryChanges(): void {
  useAppStore.getState().flushDeltaNow();
}

export const useTracks = (): TrackRow[] => useAppStore((s) => s.tracks);

/** How many tracks the library indexes; a re-render follows the count, not every row change. */
export const useTrackCount = (): number => useAppStore((s) => s.tracks.length);

// The rows by id, indexed once per row array for every subscriber that reads one track.
const indexed = new WeakMap<TrackRow[], Map<number, TrackRow>>();

/** The track with this id, without a walk of the library. */
export function trackById(tracks: TrackRow[], id: number): TrackRow | undefined {
  let byId = indexed.get(tracks);
  if (!byId) indexed.set(tracks, (byId = new Map(tracks.map((row) => [row.id, row]))));
  return byId.get(id);
}

/**
 * The live row for one track id, or undefined when it is gone. Returns the stored row reference
 * itself, so a subscriber re-renders only when that row is patched - the detail peek reads through
 * this to see its own optimistic edits, rather than the stale snapshot held at select time.
 */
export const useTrack = (id: number): TrackRow | undefined =>
  useAppStore((s) => trackById(s.tracks, id));

export const useLibrarySort = (): GridSort => useAppStore((s) => s.librarySort);
export const useLibrarySearch = (): string => useAppStore((s) => s.librarySearch);
export const useLibraryFacets = (): GridFacet[] => useAppStore((s) => s.libraryFacets);
export const useLibraryMissingMetadata = (): boolean =>
  useAppStore((s) => s.libraryMissingMetadata);
export const useLibraryGone = (): boolean => useAppStore((s) => s.libraryGone);
export const useLibraryGroupBy = (): GroupDimension => useAppStore((s) => s.libraryGroupBy);
export const useLibraryView = (): FilesViewMode => useAppStore((s) => s.libraryView);
export const useLibraryRevealId = (): number | null => useAppStore((s) => s.libraryRevealId);
export const useFilesSort = (): GridSort => useAppStore((s) => s.filesSort);
export const useFilesSearch = (): string => useAppStore((s) => s.filesSearch);

export const useSetLibrarySort = () => useAppStore((s) => s.setLibrarySort);
export const useSetLibrarySearch = () => useAppStore((s) => s.setLibrarySearch);
export const useSetLibraryFacets = () => useAppStore((s) => s.setLibraryFacets);
export const useSetLibraryMissingMetadata = () => useAppStore((s) => s.setLibraryMissingMetadata);
export const useSetLibraryGone = () => useAppStore((s) => s.setLibraryGone);
export const usePurgeGoneTracks = () => useAppStore((s) => s.purgeGoneTracks);
export const useSetLibraryGroupBy = () => useAppStore((s) => s.setLibraryGroupBy);
export const useSetLibraryView = () => useAppStore((s) => s.setLibraryView);
export const useRevealLibraryTrack = () => useAppStore((s) => s.revealLibraryTrack);
export const useClearLibraryReveal = () => useAppStore((s) => s.clearLibraryReveal);
export const useSetFilesSort = () => useAppStore((s) => s.setFilesSort);
export const useSetFilesSearch = () => useAppStore((s) => s.setFilesSearch);

export const useBoot = () => useAppStore((s) => s.boot);
export const useRetryBoot = () => useAppStore((s) => s.retryBoot);
export const useLoadRoots = () => useAppStore((s) => s.loadRoots);
export const useAddRoot = () => useAppStore((s) => s.addRoot);
export const useAddRootPath = () => useAppStore((s) => s.addRootPath);
export const useRelinkOffer = (): RelinkOffer | null => useAppStore((s) => s.relinkOffer);
export const useResolveRelink = () => useAppStore((s) => s.resolveRelink);
export const useRelocateRoot = () => useAppStore((s) => s.relocateRoot);
export const useLocateFolder = () => useAppStore((s) => s.locateFolder);
/** A folder locate is writing, whichever sheet started it. */
export const useFolderLocating = () => useAppStore((s) => s.syncHolds.includes("locate"));
export const useRemoveRoot = () => useAppStore((s) => s.removeRoot);
export const useRescanAll = () => useAppStore((s) => s.rescanAll);
export const useRescanQuiet = () => useAppStore((s) => s.rescanQuiet);
export const useHoldSync = () => useAppStore((s) => s.holdSync);
export const useReleaseSync = () => useAppStore((s) => s.releaseSync);
export const useCancelScan = () => useAppStore((s) => s.cancel);
export const useEditTrack = () => useAppStore((s) => s.editTrack);
export const useSetTrackGenres = () => useAppStore((s) => s.setTrackGenres);
