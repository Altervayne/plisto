/*
 * The Track Editor's recent files: a small JSON list in a pref, each entry a library track or a file
 * outside the library. The stored list is untrusted input, so parsing keeps only well-formed refs. A
 * track ref drops only once tracks have loaded, since a cold-start list proves nothing about absence.
 */

// -- Utils Imports --
import { foldPath } from "../../lib/trimReplace";

// -- Type Imports --
import type { TrackRow } from "../../types";

/** An outside file as remembered. `secs` is null until its analysis reports a length. */
export interface FileRecentRef {
  kind: "file";
  path: string;
  name: string;
  ext: string;
  secs: number | null;
}

export type EditorRecentRef = { kind: "track"; id: number } | FileRecentRef;

/** A ref after resolving: a library track, or an outside file still outside. */
export type ResolvedRecent = { kind: "track"; track: TrackRow } | { kind: "file"; ref: FileRecentRef };

/** How many recents are stored, and how many the picker shows. */
export const KEEP = 8;
export const SHOW = 5;

function isRef(value: unknown): value is EditorRecentRef {
  if (typeof value !== "object" || value == null) return false;
  const v = value as Record<string, unknown>;
  if (v.kind === "track") return typeof v.id === "number" && Number.isFinite(v.id);
  if (v.kind !== "file") return false;
  return (
    typeof v.path === "string" &&
    v.path !== "" &&
    typeof v.name === "string" &&
    typeof v.ext === "string" &&
    (v.secs === null || (typeof v.secs === "number" && Number.isFinite(v.secs)))
  );
}

/**
 * The stored list, or an empty one when the pref is absent or malformed. Entries that name the same
 * file keep the first. Callers must not push before prefs have loaded: an unloaded pref parses to [],
 * and a push would overwrite the stored list.
 */
export function parseEditorRecents(raw: string | undefined): EditorRecentRef[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const refs: EditorRecentRef[] = [];
    for (const item of parsed) {
      if (isRef(item) && !refs.some((ref) => sameRef(ref, item))) refs.push(item);
    }
    return refs.slice(0, KEEP);
  } catch {
    return [];
  }
}

function sameRef(a: EditorRecentRef, b: EditorRecentRef): boolean {
  if (a.kind === "track" || b.kind === "track") {
    return a.kind === b.kind && (a as { id: number }).id === (b as { id: number }).id;
  }
  return foldPath(a.path) === foldPath(b.path);
}

/**
 * The list with `ref` moved to the front, duplicates dropped, capped at the keep limit. `stale` names
 * refs to prune on the way; it must answer false for every track until tracks have loaded.
 */
export function pushEditorRecent(
  refs: EditorRecentRef[],
  ref: EditorRecentRef,
  stale: (ref: EditorRecentRef) => boolean = () => false,
): EditorRecentRef[] {
  const rest = refs.filter((other) => !sameRef(other, ref) && !stale(other));
  return [ref, ...rest].slice(0, KEEP);
}

/**
 * The refs as the picker lists them, in order. A file whose path now matches a library track resolves
 * to that track. A track ref missing from the store drops from the view only; the stored list is not
 * touched. A track met twice keeps its first place.
 */
export function resolveEditorRecents(
  refs: EditorRecentRef[],
  byId: ReadonlyMap<number, TrackRow>,
  byFoldedPath: ReadonlyMap<string, TrackRow>,
): ResolvedRecent[] {
  const out: ResolvedRecent[] = [];
  const seen = new Set<number>();
  const seenPaths = new Set<string>();
  for (const ref of refs) {
    const track = ref.kind === "track" ? byId.get(ref.id) : byFoldedPath.get(foldPath(ref.path));
    if (track) {
      if (seen.has(track.id)) continue;
      seen.add(track.id);
      out.push({ kind: "track", track });
    } else if (ref.kind === "file") {
      const key = foldPath(ref.path);
      if (seenPaths.has(key)) continue;
      seenPaths.add(key);
      out.push({ kind: "file", ref });
    }
  }
  return out;
}

/**
 * The list with the file's length filled in once its analysis lands. The same list comes back when the
 * file is absent or already has that length.
 */
export function noteFileLength(refs: EditorRecentRef[], path: string, secs: number): EditorRecentRef[] {
  const key = foldPath(path);
  let changed = false;
  const next = refs.map((ref) => {
    if (ref.kind !== "file" || foldPath(ref.path) !== key || ref.secs === secs) return ref;
    changed = true;
    return { ...ref, secs };
  });
  return changed ? next : refs;
}
