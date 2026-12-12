/*
 * The cover picker's targets for each kind of item, built in one place so every way in agrees on the
 * title, the subtitle and the id the picker keys on, plus the binding target the same item resolves to.
 */

// -- Type Imports --
import type { PickerTarget } from "../../state/covers/pickerStore";
import type { AlbumRow, CoverTarget } from "../../types";

/** An album or a single: the item is the album row. */
export function albumPickerTarget(
  album: Pick<AlbumRow, "id" | "kind" | "title" | "album_artist">,
  untitled: string,
): PickerTarget {
  return {
    kind: album.kind === "single" ? "single" : "album",
    id: album.id,
    title: album.title ?? untitled,
    subtitle: album.album_artist ?? "",
  };
}

export function playlistPickerTarget(id: number, title: string, subtitle: string): PickerTarget {
  return { kind: "playlist", id, title, subtitle };
}

export function trackPickerTarget(id: number, title: string, subtitle: string): PickerTarget {
  return { kind: "track", id, title, subtitle };
}

/** A selection of tracks that each take the cover as their own. */
export function tracksPickerTarget(trackIds: number[]): PickerTarget {
  return { kind: "tracks", id: trackIds.join(","), title: "", subtitle: "", count: trackIds.length, trackIds };
}

/** `foldedPath` is the folder's folded path, the id the picker seeds its covers with. */
export function folderPickerTarget(foldedPath: string, name: string, subtitle: string): PickerTarget {
  return { kind: "folder", id: foldedPath, title: name, subtitle };
}

/** The binding target of a picker target; a folder id is the path the backend folds itself. */
export function coverTargetOf(target: PickerTarget): CoverTarget {
  switch (target.kind) {
    case "album":
    case "single":
      return { kind: "album", id: Number(target.id) };
    case "playlist":
      return { kind: "playlist", id: Number(target.id) };
    case "track":
      return { kind: "tracks", ids: [Number(target.id)] };
    case "tracks":
      return { kind: "tracks", ids: target.trackIds ?? [] };
    case "folder":
      return { kind: "folder", path: String(target.id) };
  }
}

/**
 * What a track's "Set cover..." acts on: a track filed into an album wears the album's cover, so the
 * row targets the album (`ofAlbum`); a single's member sets the single itself; a loose track sets its own.
 */
export function trackCoverItem(
  trackId: number,
  title: string,
  subtitle: string,
  album: Pick<AlbumRow, "id" | "kind" | "title" | "album_artist"> | undefined,
  untitled: string,
): { target: PickerTarget; ofAlbum: boolean } {
  if (!album) return { target: trackPickerTarget(trackId, title, subtitle), ofAlbum: false };
  return { target: albumPickerTarget(album, untitled), ofAlbum: album.kind === "album" };
}
