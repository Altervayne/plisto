// -- Framework Imports --
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

// -- Library Imports --
import { convertFileSrc } from "@tauri-apps/api/core";

// -- Local Imports --
import {
  importTrackCover,
  listCoverCandidates,
  readCover,
  removeTrackCover,
  saveTrackCover,
  trackCoverExt,
} from "../../lib/ipc";
import { reportLibraryChange } from "../../state/plugins/libraryWatch";
import { pickCoverSavePath, pickImageFile } from "../../lib/dialog";
import {
  autoCoverEpoch,
  autoCoverResets,
  subscribeAutoCoverEpoch,
} from "../covers/library/autoCoverEpoch";

// -- Type Imports --
import type { CoverRef, CoverSource } from "../../types";

/** The resolved cover for a track, its cache path already wrapped for the webview. */
export interface CoverView {
  src: string;
  source: CoverSource;
  width: number;
  height: number;
}

/** One selectable art source, its thumbnail path wrapped and its on-disk origin kept for binding. */
export interface CandidateView {
  src: string;
  source: CoverSource;
  originPath: string | null;
  width: number;
  height: number;
}

/** What a track's cover surface reads and can do. Loading and errors are surfaced, not thrown. */
export interface TrackCover {
  cover: CoverView | null;
  // The track whose completed load produced `cover`; null before the first load lands.
  coverFor: number | null;
  candidates: CandidateView[];
  loading: boolean;
  // True only while a cover assign/remove for the shown track is in flight - drives the over-cover spinner.
  assigning: boolean;
  error: string | null;
  importFromDisk: () => Promise<void>;
  // Binds an already-known on-disk image as the track's cover, without the disk dialog - the peek's
  // pick-from-folder path.
  assignFromPath: (path: string) => Promise<void>;
  applyCandidate: (candidate: CandidateView) => Promise<void>;
  remove: () => Promise<void>;
  saveToDisk: (nameFor: (ext: string) => string, failMessage: string) => Promise<void>;
}

/** Wraps a cache path for the webview, degrading to the raw path outside the desktop shell. */
function toSrc(path: string): string {
  try {
    return convertFileSrc(path);
  } catch {
    return path;
  }
}

/**
 * Owns a track's cover: loads its resolved art and every candidate source on trackId change, and
 * exposes the import/use/remove actions, each reloading afterwards. All IPC lives here so the
 * cover surface stays presentational. A stale load from a fast track switch is discarded. `rev` reloads
 * the art when it changes under the same id, as a plugin stream's artwork does mid-item. A landed automatic
 * cover reloads a track showing none, quietly, and a change of the automatic cover settings reloads any.
 */
export function useTrackCover(trackId: number, keepOwn = false, rev = 0): TrackCover {
  const [cover, setCover] = useState<CoverView | null>(null);
  const [coverFor, setCoverFor] = useState<number | null>(null);
  const [candidates, setCandidates] = useState<CandidateView[]>([]);
  // Start loading: a load always fires on mount, so the surface never flashes "no cover" first.
  const [loading, setLoading] = useState(true);
  const [assigning, setAssigning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);
  // The track the hook is currently showing, read at apply-time. A slow assign started on one track must
  // never paint its result onto another after the peek moves on, so every mutation checks this ref before
  // it touches state.
  const latestTrackId = useRef(trackId);
  latestTrackId.current = trackId;
  const epoch = useSyncExternalStore(subscribeAutoCoverEpoch, autoCoverEpoch);
  const shown = useRef<CoverView | null>(null);
  shown.current = cover;

  // A quiet load keeps the loading flag down, so a reread of a missing cover does not flash the surface.
  const load = useCallback(async (quiet = false): Promise<void> => {
    const id = ++requestId.current;
    if (!quiet) setLoading(true);
    setError(null);
    try {
      const [ref, cands] = await Promise.all([
        // keepOwn mirrors the membership flag: a flagged track resolves its own art here, not the
        // shared folder cover, so toggling keep-own reloads and the peek shows the track's own art.
        readCover(trackId, "detail", keepOwn),
        listCoverCandidates(trackId),
      ]);
      // Drop the result if a newer load started while this one was in flight.
      if (id !== requestId.current) return;
      setCover(
        ref
          ? { src: toSrc(ref.path), source: ref.source, width: ref.width, height: ref.height }
          : null,
      );
      setCoverFor(trackId);
      setCandidates(
        cands.map((c) => ({
          src: toSrc(c.path),
          source: c.source,
          originPath: c.origin_path,
          width: c.width,
          height: c.height,
        })),
      );
    } catch {
      // A passive load failure stays quiet: the cover simply does not show. Only the explicit
      // import/use/remove actions surface a message.
      if (id !== requestId.current) return;
      setCover(null);
      setCoverFor(trackId);
      setCandidates([]);
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [trackId, keepOwn]);

  useEffect(() => {
    void load();
  }, [load, rev]);

  const seen = useRef({ epoch, resets: autoCoverResets() });
  useEffect(() => {
    const was = seen.current;
    seen.current = { epoch, resets: autoCoverResets() };
    if (epoch === was.epoch) return;
    if (shown.current === null || seen.current.resets !== was.resets) void load(true);
  }, [epoch, load]);

  // Switching tracks abandons any assign spinner from the previous one - the flag is hook-wide, so it must
  // not bleed onto the newly shown track.
  useEffect(() => {
    setAssigning(false);
  }, [trackId]);

  // Applies a freshly-bound cover from the command's own return - no second read_cover round-trip, and,
  // crucially, no shared `load()` whose request-id would outrace the new track's load and paint stale art.
  const applyBound = useCallback((id: number, ref: CoverRef): void => {
    if (id !== latestTrackId.current) return;
    setCover({ src: toSrc(ref.path), source: ref.source, width: ref.width, height: ref.height });
    setCoverFor(id);
  }, []);

  const importFromDisk = useCallback(async (): Promise<void> => {
    const path = await pickImageFile();
    if (!path) return;
    setAssigning(true);
    try {
      applyBound(trackId, await importTrackCover([trackId], path));
      reportLibraryChange({ track_ids: [trackId], albums: false, playlists: false });
    } catch (e) {
      if (trackId === latestTrackId.current) setError(String(e));
    } finally {
      if (trackId === latestTrackId.current) setAssigning(false);
    }
  }, [trackId, applyBound]);

  const assignFromPath = useCallback(
    async (path: string): Promise<void> => {
      setAssigning(true);
      try {
        applyBound(trackId, await importTrackCover([trackId], path));
        reportLibraryChange({ track_ids: [trackId], albums: false, playlists: false });
      } catch (e) {
        if (trackId === latestTrackId.current) setError(String(e));
      } finally {
        if (trackId === latestTrackId.current) setAssigning(false);
      }
    },
    [trackId, applyBound],
  );

  const applyCandidate = useCallback(
    async (candidate: CandidateView): Promise<void> => {
      // Only an adjacent image is a real file on disk to bind; the embedded source is intrinsic.
      if (candidate.source !== "adjacent" || !candidate.originPath) return;
      setAssigning(true);
      try {
        applyBound(trackId, await importTrackCover([trackId], candidate.originPath));
        reportLibraryChange({ track_ids: [trackId], albums: false, playlists: false });
      } catch (e) {
        if (trackId === latestTrackId.current) setError(String(e));
      } finally {
        if (trackId === latestTrackId.current) setAssigning(false);
      }
    },
    [trackId, applyBound],
  );

  const remove = useCallback(async (): Promise<void> => {
    setAssigning(true);
    try {
      await removeTrackCover([trackId]);
      reportLibraryChange({ track_ids: [trackId], albums: false, playlists: false });
      if (trackId !== latestTrackId.current) return;
      // Re-resolve the fallback (folder / keep-own / embedded) now the assigned cover is gone.
      const ref = await readCover(trackId, "detail", keepOwn);
      if (trackId !== latestTrackId.current) return;
      setCover(
        ref ? { src: toSrc(ref.path), source: ref.source, width: ref.width, height: ref.height } : null,
      );
      setCoverFor(trackId);
    } catch (e) {
      if (trackId === latestTrackId.current) setError(String(e));
    } finally {
      if (trackId === latestTrackId.current) setAssigning(false);
    }
  }, [trackId, keepOwn]);

  const saveToDisk = useCallback(
    // The message is passed in localized: the surface holds the translator, this hook only the IPC.
    // The name builder gets the art's real extension so the dialog defaults to the true format; a
    // failed sniff falls back to jpg rather than blocking the save.
    async (nameFor: (ext: string) => string, failMessage: string): Promise<void> => {
      let ext = "jpg";
      try {
        ext = (await trackCoverExt(trackId)) ?? "jpg";
      } catch {
        // Keep the safe default and carry on to the picker.
      }
      const path = await pickCoverSavePath(nameFor(ext));
      if (!path) return;
      try {
        await saveTrackCover(trackId, path);
      } catch {
        setError(failMessage);
      }
    },
    [trackId],
  );

  return {
    cover,
    coverFor,
    candidates,
    loading,
    assigning,
    error,
    importFromDisk,
    assignFromPath,
    applyCandidate,
    remove,
    saveToDisk,
  };
}
