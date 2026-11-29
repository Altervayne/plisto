/*
 * The file picker's state and actions: the query, the long-file chip, the keyboard target, the verb to
 * open as, and what a pick or a browse does. Library rows build lazily, only once a query or the chip
 * needs them, so opening the picker on its recents stays cheap on a large library. Outside recents probe
 * their folder once per mount; a row renders at once and dims when the probe answers absent.
 */

// -- Framework Imports --
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

// -- State Imports --
import { useTracks } from "../../../state/store";
import { useAlbumIndex } from "../../../state/organize/store";
import { useFileWritesRunning } from "../../../state/fileWrites/store";
import { openInEditor, useEditorRunning } from "../../../state/trackEditor/editorGuard";
import { resolveEditorRecents } from "../../../state/trackEditor/editorRecents";
import { useEditorRecentRefs, useLastOpenAs } from "../../../state/trackEditor/recentsPref";

// -- IPC Imports --
import { destinationPresent } from "../../../lib/ipc";
import { pickAudioFile } from "../../../lib/dialog";

// -- Utils Imports --
import { canSplice, parentDir } from "../../../lib/splice";
import { foldPath } from "../../../lib/trimReplace";
import { libraryRows, pickerView, recentRows, sourceKey } from "./pickerModel";
import { effectiveTarget } from "./pickerKeys";

// -- Type Imports --
import type { PickerRow, PickerView } from "./pickerModel";
import type { ToolSession } from "../../../state/shell/store";

// -- i18n Imports --
import { useT } from "../../../i18n";

export type Verb = ToolSession["verb"];

/** A line over the list: a write blocks every open, or a browsed file cannot be cut. */
export type PickerNotice = "busy" | "unsupported" | null;

export interface PickerModel {
  query: string;
  setQuery: (query: string) => void;
  long: boolean;
  toggleLong: () => void;
  view: PickerView;
  // The row the keys act on, or -1.
  target: number;
  moveTo: (index: number) => void;
  verb: Verb;
  setVerb: (verb: Verb) => void;
  // The open session's row key, marked Open now.
  openKey: string | null;
  busy: boolean;
  notice: PickerNotice;
  pick: (row: PickerRow) => void;
  browse: () => void;
}

/**
 * The picker over `session`, the live one or null on the idle stage. `onLeave` runs when a pick leaves
 * the picker: before the open is asked, so focus can settle first.
 */
export function usePickerModel(session: ToolSession | null, onLeave: () => void): PickerModel {
  const t = useT();
  const tracks = useTracks();
  const albumIndex = useAlbumIndex();
  const refs = useEditorRecentRefs();
  const lastVerb = useLastOpenAs();
  const running = useEditorRunning();
  const batch = useFileWritesRunning();
  const busy = running || batch != null;

  const [query, setQueryState] = useState("");
  const [long, setLong] = useState(false);
  const [moved, setMoved] = useState<number | null>(null);
  const [chosenVerb, setVerb] = useState<Verb | null>(null);
  const [unsupported, setUnsupported] = useState(false);
  const [absent, setAbsent] = useState<ReadonlySet<string>>(() => new Set());
  const probed = useRef(new Set<string>());

  const byId = useMemo(() => new Map(tracks.map((track) => [track.id, track] as const)), [tracks]);
  const byFoldedPath = useMemo(
    () => new Map(tracks.map((track) => [foldPath(track.source_path), track] as const)),
    [tracks],
  );
  const recents = useMemo(() => resolveEditorRecents(refs, byId, byFoldedPath), [refs, byId, byFoldedPath]);

  // Each outside folder once per mount. Unanswered or failed counts as present.
  useEffect(() => {
    let live = true;
    for (const recent of recents) {
      if (recent.kind !== "file") continue;
      const folder = foldPath(parentDir(recent.ref.path));
      if (probed.current.has(folder)) continue;
      probed.current.add(folder);
      void destinationPresent(parentDir(recent.ref.path))
        .then((present) => {
          if (live && !present) setAbsent((prev) => new Set(prev).add(folder));
        })
        .catch(() => {});
    }
    return () => {
      live = false;
    };
  }, [recents]);

  const recentList = useMemo(
    () => recentRows(recents, albumIndex, (folder) => !absent.has(foldPath(folder))),
    [recents, albumIndex, absent],
  );
  const library = useMemo(() => {
    let rows: PickerRow[] | null = null;
    return () => (rows ??= libraryRows(tracks, albumIndex));
  }, [tracks, albumIndex]);

  const needsLibrary = long || query.trim() !== "";
  const view = useMemo(
    () => pickerView({ rows: needsLibrary ? library() : [], recents: recentList, query, long }),
    [needsLibrary, library, recentList, query, long],
  );

  const setQuery = useCallback((next: string) => {
    setQueryState(next);
    setMoved(null);
  }, []);
  const toggleLong = useCallback(() => {
    setLong((on) => !on);
    setMoved(null);
  }, []);

  const verb = chosenVerb ?? session?.verb ?? lastVerb ?? "split";
  const openKey = session ? sourceKey(session.source) : null;

  // The guard decides what the open file picked again means: kept as is, or reopened after a failed read.
  const open = (source: ToolSession["source"]) => {
    if (busy) return;
    onLeave();
    openInEditor(verb, source, { focusLane: true });
  };

  const pick = (row: PickerRow) => {
    if (row.state === "ok") open(row.source);
  };

  const browse = () => {
    if (busy) return;
    void pickAudioFile({
      audio: t((d) => d.splice.picker.filterAudio),
      all: t((d) => d.splice.picker.filterAll),
    }).then((path) => {
      if (path == null) return;
      // The cutter gate first: a library file it refuses stays out of the editor too.
      if (!canSplice(path)) {
        setUnsupported(true);
        return;
      }
      setUnsupported(false);
      const track = byFoldedPath.get(foldPath(path));
      open(track ? { kind: "track", trackId: track.id } : { kind: "file", path });
    });
  };

  return {
    query,
    setQuery,
    long,
    toggleLong,
    view,
    target: effectiveTarget(moved, view.target, view.rows.length),
    moveTo: setMoved,
    verb,
    setVerb,
    openKey,
    busy,
    notice: busy ? "busy" : unsupported ? "unsupported" : null,
    pick,
    browse,
  };
}
