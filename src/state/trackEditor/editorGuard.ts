/*
 * The editor guard: the one way the Track Editor's file changes. Every door (a row menu, the details
 * panel, Back, the opening Cancel) asks here, and the guard decides: a running write blocks the change,
 * an unsaved hand edit waits on the discard dialog, anything else applies at once. The live body
 * publishes its edit and its running state stamped with the session's `seq`, so a workbench unmounting
 * late never clears what the next session published. Pure over a port, so the rules test without React.
 */

// -- Library Imports --
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import type { StoreApi } from "zustand/vanilla";

// -- State Imports --
import { appLibraryHold } from "../player/appLibraryHold";
import { applyOpenTool } from "../shell/store";
import { rememberOpen } from "./recentsPref";

// -- Type Imports --
import type { EditorSource, ToolSession } from "../shell/store";

/** An unsaved hand edit in the live session: hand-placed cuts, or a changed trim. */
export type EditorEdit = { kind: "cuts"; handCuts: number } | { kind: "trim"; barsMoved: boolean };

/** A write the live session runs: a split, a trim to a new file, or a replace in place or its undo. */
export type EditorRun = "split" | "trim" | "replace";

/** What a door asked for: another file or verb, or the editor closed. */
export type SwitchRequest =
  | { kind: "open"; verb: ToolSession["verb"]; source: EditorSource; focusLane: boolean }
  | { kind: "close" };

/** A request waiting on the discard dialog, with the session and edit it would drop. */
export interface PendingSwitch {
  request: SwitchRequest;
  from: ToolSession;
  edit: EditorEdit;
}

/**
 * A request refused while a write runs. `run` is the live session's own write; `libraryWrite` is a write
 * to a library file in flight, whoever started it.
 */
export interface SwitchBlocked {
  request: SwitchRequest["kind"];
  run: EditorRun | null;
  libraryWrite: boolean;
}

export interface GuardState {
  session: ToolSession | null;
  edit: EditorEdit | null;
  running: EditorRun | null;
  // The live session's first read failed: opening its file again is a fresh mount.
  failed: boolean;
  pending: PendingSwitch | null;
  blocked: SwitchBlocked | null;
}

/**
 * What the guard reads and drives: the library write in flight, and the shell's session. `opened` hears
 * each applied open, never the live session kept.
 */
export interface GuardPort {
  busy: () => boolean;
  apply: (session: ToolSession | null) => void;
  opened?: (session: ToolSession) => void;
}

export interface EditorGuard {
  store: StoreApi<GuardState>;
  /**
   * Opens `source` with `verb`. The live source and verb again keeps the session, taking only a
   * `focusLane` ask; after a failed open it reopens.
   */
  openInEditor: (verb: ToolSession["verb"], source: EditorSource, opts?: { focusLane?: boolean }) => void;
  closeEditor: () => void;
  /** The discard dialog's confirm: applies the waiting request. */
  confirmSwitch: () => void;
  /** The discard dialog's cancel: drops the waiting request. */
  cancelSwitch: () => void;
  dismissBlocked: () => void;
  publishEdit: (seq: number, edit: EditorEdit | null) => void;
  publishRunning: (seq: number, run: EditorRun | null) => void;
  /** The session's first read failed. */
  publishFailed: (seq: number) => void;
  /** A workbench unmounted: clears what it published, only while `seq` is still the live session. */
  release: (seq: number) => void;
}

/** Whether two sources name the same file. */
export function sameSource(a: EditorSource, b: EditorSource): boolean {
  if (a.kind === "track") return b.kind === "track" && a.trackId === b.trackId;
  return b.kind === "file" && a.path === b.path;
}

export function createEditorGuard(port: GuardPort): EditorGuard {
  const store = createStore<GuardState>(() => ({
    session: null,
    edit: null,
    running: null,
    failed: false,
    pending: null,
    blocked: null,
  }));
  let seq = 0;

  const apply = (request: SwitchRequest) => {
    const session: ToolSession | null =
      request.kind === "open"
        ? { verb: request.verb, source: request.source, seq: ++seq, focusLane: request.focusLane }
        : null;
    store.setState({ session, edit: null, running: null, failed: false, pending: null, blocked: null });
    port.apply(session);
    if (session) port.opened?.(session);
  };

  // Refuses `request` while a write runs. True when it did.
  const block = (request: SwitchRequest) => {
    const libraryWrite = port.busy();
    const run = store.getState().running;
    if (!libraryWrite && !run) return false;
    store.setState({ pending: null, blocked: { request: request.kind, run, libraryWrite } });
    return true;
  };

  const ask = (request: SwitchRequest) => {
    const { session, edit } = store.getState();
    if (!session && request.kind === "close") return;
    if (block(request)) return;
    if (session && edit) store.setState({ pending: { request, from: session, edit } });
    else apply(request);
  };

  const live = (stamp: number) => store.getState().session?.seq === stamp;

  return {
    store,
    openInEditor: (verb, source, opts) => {
      const { session, failed } = store.getState();
      const focusLane = opts?.focusLane ?? false;
      if (session && !failed && session.verb === verb && sameSource(session.source, source)) {
        // The live session again: nothing remounts, but the shell still lands on the editor.
        const same = { ...session, focusLane: session.focusLane || focusLane };
        store.setState({ session: same });
        port.apply(same);
        return;
      }
      ask({ kind: "open", verb, source, focusLane });
    },
    closeEditor: () => ask({ kind: "close" }),
    confirmSwitch: () => {
      const pending = store.getState().pending;
      if (!pending) return;
      if (!live(pending.from.seq)) {
        store.setState({ pending: null });
        return;
      }
      if (!block(pending.request)) apply(pending.request);
    },
    cancelSwitch: () => store.setState({ pending: null }),
    dismissBlocked: () => store.setState({ blocked: null }),
    publishEdit: (stamp, edit) => {
      if (live(stamp)) store.setState({ edit });
    },
    publishRunning: (stamp, running) => {
      if (live(stamp)) store.setState({ running });
    },
    publishFailed: (stamp) => {
      if (live(stamp)) store.setState({ failed: true });
    },
    release: (stamp) => {
      if (live(stamp)) store.setState({ edit: null, running: null, failed: false });
    },
  };
}

/** The app's one guard, over the library hold's write and the shell store. */
export const editorGuard = createEditorGuard({
  busy: () => appLibraryHold.busy(),
  apply: (session) => applyOpenTool(session),
  opened: rememberOpen,
});

export const { openInEditor, closeEditor } = editorGuard;

// -- Selectors --

export const usePendingSwitch = (): PendingSwitch | null => useStore(editorGuard.store, (s) => s.pending);
export const useSwitchBlocked = (): SwitchBlocked | null => useStore(editorGuard.store, (s) => s.blocked);
/** Whether the live session runs a write. */
export const useEditorRunning = (): boolean => useStore(editorGuard.store, (s) => s.running != null);
