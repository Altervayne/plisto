/*
 * The editor's recent files and last verb, kept in prefs. Every applied open moves its file to the front
 * of the stored list and records its verb. The list is written only once prefs have loaded and its key
 * read cleanly: an unread list parses empty, and writing over it would erase what is stored.
 */

// -- Framework Imports --
import { useMemo } from "react";

// -- State Imports --
import { PREF_KEYS, usePreference, usePreferencesStore } from "../preferences/store";
import { useAppStore } from "../store";

// -- Utils Imports --
import { foldPath } from "../../lib/trimReplace";
import { fileNameOf } from "../plugins/sheet";
import { noteFileLength, parseEditorRecents, pushEditorRecent } from "./editorRecents";

// -- Type Imports --
import type { ToolSession } from "../shell/store";
import type { EditorRecentRef } from "./editorRecents";

type Verb = ToolSession["verb"];

/** The stored verb, or null when absent or unknown. */
export function parseOpenAs(raw: string | undefined): Verb | null {
  return raw === "split" || raw === "trim" ? raw : null;
}

/** A file's name without its extension, and the extension lowercased. */
export function splitFileName(path: string): { name: string; ext: string } {
  const file = fileNameOf(path);
  const dot = file.lastIndexOf(".");
  if (dot <= 0) return { name: file, ext: "" };
  return { name: file.slice(0, dot), ext: file.slice(dot + 1).toLowerCase() };
}

function storedRecents(): EditorRecentRef[] | null {
  const { loaded, failedKeys, values } = usePreferencesStore.getState();
  if (!loaded || failedKeys.has(PREF_KEYS.editorRecent)) return null;
  return parseEditorRecents(values[PREF_KEYS.editorRecent]);
}

function writeRecents(refs: EditorRecentRef[]): void {
  usePreferencesStore.getState().setPreference(PREF_KEYS.editorRecent, JSON.stringify(refs));
}

/** The ref an open session stores. An outside file keeps the length it already had on the list. */
function refOf(session: ToolSession, refs: EditorRecentRef[]): EditorRecentRef {
  const source = session.source;
  if (source.kind === "track") return { kind: "track", id: source.trackId };
  const key = foldPath(source.path);
  const known = refs.find((ref) => ref.kind === "file" && foldPath(ref.path) === key);
  return {
    kind: "file",
    path: source.path,
    ...splitFileName(source.path),
    secs: known?.kind === "file" ? known.secs : null,
  };
}

/** Records an applied open: its verb, and its file at the front of the recents. */
export function rememberOpen(session: ToolSession): void {
  usePreferencesStore.getState().setPreference(PREF_KEYS.editorOpenAs, session.verb);
  const refs = storedRecents();
  if (!refs) return;
  // Track refs prune only once the library has loaded; a cold-start list proves nothing about absence.
  const { booted, tracks } = useAppStore.getState();
  const ids = booted ? new Set(tracks.map((track) => track.id)) : null;
  const stale = (ref: EditorRecentRef) => ref.kind === "track" && ids != null && !ids.has(ref.id);
  writeRecents(pushEditorRecent(refs, refOf(session, refs), stale));
}

/** Fills in an outside file's length once its analysis lands. */
export function rememberFileLength(path: string, secs: number): void {
  const refs = storedRecents();
  if (!refs) return;
  const next = noteFileLength(refs, path, secs);
  if (next !== refs) writeRecents(next);
}

/** The stored recents, parsed. */
export function useEditorRecentRefs(): EditorRecentRef[] {
  const raw = usePreference(PREF_KEYS.editorRecent);
  return useMemo(() => parseEditorRecents(raw), [raw]);
}

/** The verb of the last applied open, or null before any. */
export const useLastOpenAs = (): Verb | null => parseOpenAs(usePreference(PREF_KEYS.editorOpenAs));
