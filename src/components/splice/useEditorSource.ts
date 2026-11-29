/*
 * Resolves an editor session's source to what the workbench reads: a library track through the store,
 * or a file outside the library from its path alone. An outside file has no track row and the track id -1,
 * which the replace rules already read as ad hoc.
 */

// -- State Imports --
import { useTrack } from "../../state/store";

// -- Utils Imports --
import { fileNameOf } from "../../state/plugins/sheet";

// -- Type Imports --
import type { TrackRow } from "../../types";
import type { EditorSource } from "../../state/shell/store";

/** The open file as the workbench sees it. `path` is empty until a library track resolves. */
export interface EditorFile {
  trackId: number;
  track: TrackRow | undefined;
  path: string;
  filename: string;
  ext: string;
  outside: boolean;
}

/** The extension of a filename without its dot, lowercased; empty when it has none. */
function extOf(filename: string): string {
  const dot = filename.lastIndexOf(".");
  return dot > 0 ? filename.slice(dot + 1).toLowerCase() : "";
}

export function useEditorSource(source: EditorSource): EditorFile {
  const trackId = source.kind === "track" ? source.trackId : -1;
  const track = useTrack(trackId);
  if (source.kind === "file") {
    const filename = fileNameOf(source.path);
    return { trackId: -1, track: undefined, path: source.path, filename, ext: extOf(filename), outside: true };
  }
  return {
    trackId,
    track,
    path: track?.source_path ?? "",
    filename: track?.filename ?? "",
    ext: track?.ext ?? "",
    outside: false,
  };
}
