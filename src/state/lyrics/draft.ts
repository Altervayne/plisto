/*
 * The lyrics editor's draft: the selected track's lyrics as read, the text model being edited, and how
 * the last save or undo went. It follows begin / patch / save / discard and is never persisted. A save
 * hands back the hashes the draft began from (the lyrics file and the tag source), so a file changed
 * meanwhile is refused rather than overwritten; after a save or an undo the view is read again, so the
 * next save carries the new hashes. Every way off a dirty draft (another track, leaving Lyrics, Escape, a door) goes through
 * `requestExit`, which asks "Discard changes?" first; a quit asks too, as the back end is told whenever
 * the draft gains or loses unsaved edits.
 */

// -- Library Imports --
import { create } from "zustand";

// -- IPC Imports --
import { lyricsForTrack, lyricsSave, lyricsUndo, setSetting, setUnsavedLyrics } from "../../lib/ipc";

// -- State Imports --
import { forgetLyrics } from "../player/useLyrics";
import { PREF_KEYS } from "../preferences/store";
import { flushLibraryChanges } from "../store";
import { useLyricsWorkspace } from "./workspace";

// -- Utils Imports --
import { draftOf, isDirty, isSynced, newDoc, rowLines, seedLines, toDoc } from "../../lib/lyrics/draftModel";
import { trimFailureOf } from "../../lib/trimReplace";

// -- Type Imports --
import type { DraftModel } from "../../lib/lyrics/draftModel";
import type { TrimFailureInfo } from "../../lib/trimReplace";
import type { LyricsFilter } from "./listModel";
import type { LyricsDoc, LyricsView, LyricsWritten } from "../../types";

/** A refused save or undo: the back end's reason, or what holds the library lock. */
export interface LyricsFailure {
  kind: TrimFailureInfo["kind"] | "off" | "format";
  code: string | null;
}

/**
 * How the last save or undo went. `saved` carries the handle of its one undo, and why the last try of
 * that undo was refused while it can still be tried again, and `wrote` where the save landed; `undoRefused` is an undo that can no longer
 * run. `optIn` is a save refused because the Lyrics files switch is off, answered by "Allow and save".
 */
export type DraftOutcome =
  | {
      kind: "saved";
      undoHandle: string;
      reencoded: boolean;
      wrote: LyricsWritten[];
      undoFailure: LyricsFailure | null;
    }
  | { kind: "undone" }
  | { kind: "optIn" }
  | { kind: "refused"; failure: LyricsFailure }
  | { kind: "undoRefused"; failure: LyricsFailure };

export type DraftPhase = "idle" | "loading" | "ready" | "failed";

interface DraftStore {
  trackId: number | null;
  phase: DraftPhase;
  view: LyricsView | null;
  // The encoding label the view was read under, null for the detected one.
  encoding: string | null;
  model: DraftModel | null;
  outcome: DraftOutcome | null;
  // A save, an undo or the read after one is running; the text is read-only meanwhile.
  busy: boolean;
  // The file changed under Plisto's own write and could not be read back: the draft holds the old
  // hash, so it must be read again before another save.
  needsReload: boolean;
  // The exit waiting on "Discard changes?"; the dialog shows while it is set.
  pendingExit: (() => void) | null;
  begin: (trackId: number, encoding?: string | null) => Promise<void>;
  reload: () => Promise<void>;
  patch: (edit: (model: DraftModel) => DraftModel) => void;
  save: () => Promise<void>;
  allowAndSave: (enable: (on: boolean) => void) => Promise<void>;
  undoSave: () => Promise<void>;
  dismissOutcome: () => void;
  startFromTags: () => void;
  discard: () => void;
  requestExit: (proceed: () => void) => void;
  confirmExit: () => void;
  cancelExit: () => void;
  reset: () => void;
}

const FRESH = {
  trackId: null,
  phase: "idle",
  view: null,
  encoding: null,
  model: null,
  outcome: null,
  busy: false,
  needsReload: false,
  pendingExit: null,
} as const;

// Reads after a write that are tried before the draft is marked as needing a reload.
const REREAD_TRIES = 3;

// Grows with every read, so an answer for a track the user already left is dropped.
let readSeq = 0;

/**
 * The document a draft edits: the lyrics file when there is one, shown or not (a file holding only tag
 * lines keeps them), else a new empty file.
 */
export function baseOf(view: LyricsView): LyricsDoc {
  if (view.source?.kind === "sidecar" && view.doc) return view.doc;
  return view.sidecar_doc ?? newDoc();
}

/**
 * Whether the shown lyrics file can be saved unchanged to convert it to UTF-8: a legacy or re-picked
 * encoding. A file the view does not show converts only with an edit, never on its own.
 */
export function convertibleOf(view: LyricsView | null): boolean {
  if (view?.source?.kind !== "sidecar" || !view.doc) return false;
  return view.doc.encoding.toLowerCase() !== "utf-8" || view.doc.encoding_origin === "forced";
}

/** The lyrics file's own document, whether the view shows it or another source; null when there is none. */
export function sidecarDocOf(view: LyricsView | null): LyricsDoc | null {
  if (!view) return null;
  return view.source?.kind === "sidecar" ? view.doc : (view.sidecar_doc ?? null);
}

/** The lyrics the file's tags hold, offered as a start for a new lyrics file; null when there are none. */
export function tagsDocOf(view: LyricsView | null): LyricsDoc | null {
  if (!view?.doc || view.source?.kind !== "tags" || view.doc.kind === "none") return null;
  return view.doc;
}

/**
 * Reads a rejected save or undo. `off` is the Lyrics files switch and `format` a file that cannot hold
 * lyrics; the rest read as the trim's.
 */
export function lyricsFailureOf(error: unknown): LyricsFailure {
  const kind = error != null && typeof error === "object" && "kind" in error ? (error as { kind: unknown }).kind : null;
  if (kind === "off" || String(error).trim() === "off") return { kind: "off", code: null };
  if (kind === "format" || /^format\b/.test(String(error).trim())) return { kind: "format", code: null };
  return trimFailureOf(error);
}

// The chip a saved draft now belongs under.
function kindOf(model: DraftModel): LyricsFilter {
  if (isSynced(model)) return "synced";
  return rowLines(model).some((l) => l.text.trim() !== "") ? "plain" : "none";
}

export const useLyricsDraft = create<DraftStore>((set, get) => {
  /**
   * Reads the track's lyrics again and starts a clean draft on them, keeping `outcome`. After a write
   * the read is retried; if it never answers, the draft is marked as needing a reload.
   */
  const reread = async (trackId: number, encoding: string | null, afterWrite = false): Promise<void> => {
    const seq = ++readSeq;
    for (let tries = afterWrite ? REREAD_TRIES : 1; tries > 0; tries -= 1) {
      try {
        const view = await lyricsForTrack(trackId, encoding ?? undefined);
        if (seq !== readSeq) return;
        set({ view, encoding, model: draftOf(baseOf(view)), phase: "ready", busy: false, needsReload: false });
        return;
      } catch {
        if (seq !== readSeq) return;
      }
    }
    set({ phase: get().model ? "ready" : "failed", busy: false, needsReload: afterWrite });
  };

  return {
    ...FRESH,

    begin: async (trackId, encoding = null) => {
      set({ ...FRESH, trackId, encoding, phase: "loading" });
      await reread(trackId, encoding);
    },

    reload: async () => {
      const { trackId, encoding, busy, outcome } = get();
      if (trackId == null || busy) return;
      // A refusal is answered by the reload; a save keeps its Undo.
      set({ busy: true, outcome: outcome?.kind === "saved" || outcome?.kind === "undone" ? outcome : null });
      await reread(trackId, encoding, true);
    },

    patch: (edit) => {
      const { model, busy } = get();
      if (!model || busy) return;
      set({ model: edit(model) });
    },

    save: async () => {
      const { trackId, model, view, busy, needsReload } = get();
      if (trackId == null || !model || !view || busy || needsReload) return;
      set({ busy: true, outcome: null });
      let result;
      try {
        result = await lyricsSave(trackId, toDoc(model), {
          sidecarHash: view.sidecar_hash,
          tagHash: view.tag_hash ?? null,
        }).finally(flushLibraryChanges);
      } catch (error) {
        if (get().trackId !== trackId) return;
        const failure = lyricsFailureOf(error);
        set({ busy: false, outcome: failure.kind === "off" ? { kind: "optIn" } : { kind: "refused", failure } });
        return;
      }
      forgetLyrics(trackId);
      if (get().trackId !== trackId) return;
      // A track saved out of the active chip keeps its row until the selection moves.
      const filter = useLyricsWorkspace.getState().filter;
      if (filter != null && kindOf(model) !== filter) useLyricsWorkspace.getState().holdSaved(trackId);
      set({
        outcome: {
          kind: "saved",
          undoHandle: result.undoHandle,
          reencoded: result.reencoded,
          // A backend that predates the field answers without it; that save was the lyrics file.
          wrote: result.wrote ?? ["sidecar"],
          undoFailure: null,
        },
      });
      // The file is UTF-8 now, so it is read again with the detected encoding.
      await reread(trackId, null, true);
    },

    allowAndSave: async (enable) => {
      enable(true);
      // The switch is read by the back end at the save, so the write lands before the save is asked.
      await setSetting(PREF_KEYS.lyricsFiles, "1").catch(() => {});
      await get().save();
    },

    undoSave: async () => {
      const { trackId, outcome, busy } = get();
      if (trackId == null || outcome?.kind !== "saved" || busy) return;
      set({ busy: true });
      try {
        await lyricsUndo(outcome.undoHandle).finally(flushLibraryChanges);
      } catch (error) {
        if (get().trackId !== trackId) return;
        // Only a file changed since the save ends the undo; any other refusal may pass, so it stays.
        const failure = lyricsFailureOf(error);
        set({
          busy: false,
          outcome:
            failure.kind === "changed" ? { kind: "undoRefused", failure } : { ...outcome, undoFailure: failure },
        });
        return;
      }
      forgetLyrics(trackId);
      if (get().trackId !== trackId) return;
      set({ outcome: { kind: "undone" } });
      await reread(trackId, null, true);
    },

    dismissOutcome: () => set({ outcome: null }),

    startFromTags: () => {
      const { model, view } = get();
      const tags = tagsDocOf(view);
      if (!model || !tags) return;
      get().patch((m) => seedLines(m, tags));
    },

    discard: () => {
      const { model, outcome } = get();
      if (!model) return;
      const kept = outcome?.kind === "saved" || outcome?.kind === "undone" ? outcome : null;
      set({ model: draftOf(model.base), outcome: kept, pendingExit: null });
    },

    requestExit: (proceed) => {
      const { model } = get();
      if (model && isDirty(model)) set({ pendingExit: proceed });
      else proceed();
    },

    confirmExit: () => {
      const proceed = get().pendingExit;
      get().discard();
      set({ pendingExit: null });
      proceed?.();
    },

    cancelExit: () => set({ pendingExit: null }),

    reset: () => {
      readSeq += 1;
      set({ ...FRESH });
    },
  };
});

// A draft read back after a save that could not be read is on disk already, so it is not unsaved.
function unsavedOf(s: DraftStore): boolean {
  return s.model != null && !s.needsReload && isDirty(s.model);
}

useLyricsDraft.subscribe((s, prev) => {
  const unsaved = unsavedOf(s);
  if (unsaved !== unsavedOf(prev)) setUnsavedLyrics(unsaved).catch(() => {});
});

/** Selects another track in the workspace, asking first when the draft has unsaved edits. */
export function selectGuarded(id: number, then?: () => void): void {
  useLyricsDraft.getState().requestExit(() => {
    useLyricsWorkspace.getState().select(id);
    then?.();
  });
}

/** Changes the shell's destination, asking first when it leaves Lyrics with unsaved edits. */
export function guardModeChange(from: string, to: string, apply: () => void): void {
  if (from === "lyrics" && to !== "lyrics") useLyricsDraft.getState().requestExit(apply);
  else apply();
}

// -- Selectors --

export const useDraftPhase = (): DraftPhase => useLyricsDraft((s) => s.phase);
export const useDraftModel = (): DraftModel | null => useLyricsDraft((s) => s.model);
export const useDraftView = (): LyricsView | null => useLyricsDraft((s) => s.view);
export const useDraftOutcome = (): DraftOutcome | null => useLyricsDraft((s) => s.outcome);
export const useDraftBusy = (): boolean => useLyricsDraft((s) => s.busy);
export const useDraftNeedsReload = (): boolean => useLyricsDraft((s) => s.needsReload);
export const useDraftDirty = (): boolean => useLyricsDraft((s) => (s.model ? isDirty(s.model) : false));
export const useDraftExitPending = (): boolean => useLyricsDraft((s) => s.pendingExit != null);
