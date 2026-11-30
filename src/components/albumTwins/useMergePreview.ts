// -- Framework Imports --
import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";

// -- State Imports --
import { PREF_KEYS, usePreferencesStore } from "../../state/preferences/store";
import { mergeExportTargets } from "../../state/albumTwins/exportTargets";

// -- IPC Imports --
import { albumMergeExportNotes, previewAlbumMerges } from "../../lib/ipc";

// -- Utils Imports --
import { parseSetups } from "../export/exportSetup";
import { requestFor } from "./reviewModel";

// -- Type Imports --
import type { TwinGroup } from "../../state/albumTwins/findAlbumTwins";
import type { AlbumMergeExportLine, AlbumMergePreview, AlbumMergeRequest } from "../../types";

const NO_LINES: AlbumMergeExportLine[] = [];

/**
 * The merge previews of the shown groups, keyed by group key. One batch on open and again whenever the
 * groups are derived anew, which a reload of the albums does. Each preview holds a plan per candidate
 * keeper, so a keeper switch reads another plan with no round trip. A failed read leaves the previews
 * as they were; the card then shows no lines and Merge still works.
 */
export function useMergePreview(groups: TwinGroup[]): Map<string, AlbumMergePreview> {
  const [previews, setPreviews] = useState<Map<string, AlbumMergePreview>>(() => new Map());

  useEffect(() => {
    if (groups.length === 0) return;
    let live = true;
    previewAlbumMerges(groups.map((g) => requestFor(g, g.albumIds[0])))
      .then((list) => {
        if (live) setPreviews(new Map(list.map((preview, i) => [groups[i].key, preview])));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [groups]);

  return previews;
}

/** What an export note depends on: the keeper and the albums merged into it, in any order. */
export function exportNoteKey(request: AlbumMergeRequest): string {
  return `${request.keeper_id}|${[...request.twin_ids].sort((a, b) => a - b).join(",")}`;
}

/**
 * True once the element has come into view, and from then on. Without IntersectionObserver it reads as
 * seen at once, so nothing waits on a missing API.
 */
export function useSeen(ref: RefObject<HTMLElement | null>): boolean {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (seen) return;
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setSeen(true);
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setSeen(true);
        observer.disconnect();
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [seen, ref]);
  return seen;
}

/**
 * The export note of one request against every remembered destination. Read only once its card has
 * been seen, and again only when the group's own albums or keeper change: each read builds the export
 * job twice per destination under the index lock. Empty when nothing was exported or the read failed.
 */
export function useExportNote(request: AlbumMergeRequest, seen: boolean): AlbumMergeExportLine[] {
  const key = exportNoteKey(request);
  const latest = useRef(request);
  latest.current = request;
  const [note, setNote] = useState<{ key: string; lines: AlbumMergeExportLine[] } | null>(null);

  useEffect(() => {
    if (!seen) return;
    const raw = usePreferencesStore.getState().getPreference(PREF_KEYS.exportSetups);
    const targets = mergeExportTargets(parseSetups(raw));
    if (targets.length === 0) return;
    let live = true;
    albumMergeExportNotes([latest.current], targets)
      .then((notes) => {
        if (live) setNote({ key, lines: notes[0]?.lines ?? NO_LINES });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [key, seen]);

  return note != null && note.key === key ? note.lines : NO_LINES;
}
