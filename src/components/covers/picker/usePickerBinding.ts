// -- Framework Imports --
import { useCallback, useEffect, useState } from "react";

// -- Library Imports --
import { convertFileSrc } from "@tauri-apps/api/core";

// -- IPC Imports --
import { albumCovers, coverState, imageThumb, listCoverCandidates, playlistCover, readCover } from "../../../lib/ipc";

// -- State Imports --
import { useAppStore } from "../../../state/store";
import { useOrganizeStore } from "../../../state/organize/store";

// -- Utils Imports --
import { foldPath } from "../../../lib/trimReplace";

// -- Type Imports --
import type { CoverRef, CoverSource, CoverState, CoverTarget } from "../../../types";

/** The user's own art as the picker shows it: an image, and where it comes from. */
export interface OwnArtView {
  src: string;
  source: CoverSource;
}

export interface PickerBinding {
  /** The target's binding, null until read or when the read failed. */
  state: CoverState | null;
  /** The art of the user's own the item carries, shown or kept, or null when it has none. */
  art: OwnArtView | null;
}

/** Wraps a cache path for the webview, degrading to the raw path outside the desktop shell. */
function toSrc(path: string): string {
  try {
    return convertFileSrc(path);
  } catch {
    return path;
  }
}

// A track whose files carry the target's own art: an album's first member, a set's first track, or a
// track sitting in the folder.
function artTrack(target: CoverTarget): number | null {
  switch (target.kind) {
    case "album":
      return useOrganizeStore.getState().org.membership.find((r) => r.album_id === target.id)?.track_id ?? null;
    case "tracks":
      return target.ids[0] ?? null;
    case "folder": {
      const folder = foldPath(target.path);
      const inside = useAppStore.getState().tracks.find((t) => {
        const path = foldPath(t.source_path);
        return path.slice(0, path.lastIndexOf("/")) === folder;
      });
      return inside?.id ?? null;
    }
    case "playlist":
      return null;
  }
}

// The cover the target shows from its own binding, read the way its surfaces read it.
async function boundArt(target: CoverTarget): Promise<CoverRef | null> {
  switch (target.kind) {
    case "album":
      return (await albumCovers([target.id], "detail"))[0]?.cover ?? null;
    case "playlist":
      return playlistCover(target.id, "detail");
    case "tracks":
      return target.ids[0] != null ? readCover(target.ids[0], "detail") : null;
    case "folder":
      return null;
  }
}

// The art in the item's files: the first candidate, read at detail size when it is a file on disk.
async function fileArt(target: CoverTarget): Promise<OwnArtView | null> {
  const trackId = artTrack(target);
  if (trackId == null) return null;
  const first = (await listCoverCandidates(trackId))[0];
  if (!first) return null;
  const detail = first.origin_path ? await imageThumb(first.origin_path, "detail").catch(() => null) : null;
  return { src: toSrc(detail?.path ?? first.path), source: first.source };
}

async function readArt(target: CoverTarget, state: CoverState): Promise<OwnArtView | null> {
  if (state.kept_art) return { src: toSrc(state.kept_art.path), source: state.kept_art.source };
  if (state.cover_id != null && state.source !== "library") {
    const bound = await boundArt(target);
    return bound ? { src: toSrc(bound.path), source: bound.source } : null;
  }
  return state.own_art ? fileArt(target) : null;
}

/**
 * Reads the picker target's binding and the user's own art it carries, once per target. A failed read
 * leaves the picker with the library alone.
 */
export function usePickerBinding(target: CoverTarget): PickerBinding {
  const [binding, setBinding] = useState<PickerBinding>({ state: null, art: null });
  const key = JSON.stringify(target);

  const load = useCallback(async (): Promise<PickerBinding> => {
    const parsed = JSON.parse(key) as CoverTarget;
    const state = await coverState(parsed);
    const art = await readArt(parsed, state).catch(() => null);
    return { state, art };
  }, [key]);

  useEffect(() => {
    let live = true;
    void load()
      .then((next) => {
        if (live) setBinding(next);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [load]);

  return binding;
}
