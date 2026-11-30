// -- Framework Imports --
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { RefObject } from "react";

// -- State Imports --
import { PREF_KEYS, usePreferencesStore } from "../../state/preferences/store";
import { mergeExportTargets } from "../../state/albumTwins/exportTargets";

// -- IPC Imports --
import { albumMergeExportNotes, previewAlbumMerges } from "../../lib/ipc";

// -- Utils Imports --
import { parseSetups } from "../export/exportSetup";
import { requestFor } from "./reviewModel";
import { exportNoteKey, NoteBatcher } from "./noteBatcher";

// -- Type Imports --
import type { TwinGroup } from "../../state/albumTwins/findAlbumTwins";
import type {
  AlbumMergeExportLine,
  AlbumMergeExportNote,
  AlbumMergePreview,
  AlbumMergeRequest,
} from "../../types";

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

/** Sends a batch of note requests against every remembered destination; none remembered, no call. */
function sendNotes(requests: AlbumMergeRequest[]): Promise<AlbumMergeExportNote[]> {
  const raw = usePreferencesStore.getState().getPreference(PREF_KEYS.exportSetups);
  const targets = mergeExportTargets(parseSetups(raw));
  if (targets.length === 0) return Promise.resolve([]);
  return albumMergeExportNotes(requests, targets);
}

/** The list's one note batcher, disposed with the list so no timer or late read outlives it. */
export function useNoteBatcher(): NoteBatcher {
  const [batcher] = useState(() => new NoteBatcher(sendNotes));
  useEffect(() => () => batcher.dispose(), [batcher]);
  return batcher;
}

/**
 * One group's export note. Asked for once its card has been seen, and again only when the group's
 * albums or keeper change; the batcher gathers the asks into one call. Empty until it lands.
 */
export function useExportNote(
  batcher: NoteBatcher,
  groupKey: string,
  request: AlbumMergeRequest,
  seen: boolean,
): AlbumMergeExportLine[] {
  const key = exportNoteKey(request);
  const latest = useRef(request);
  latest.current = request;

  useEffect(() => {
    if (seen) batcher.want(groupKey, latest.current);
  }, [batcher, groupKey, key, seen]);

  useEffect(() => () => batcher.release(groupKey), [batcher, groupKey]);

  const read = () => batcher.linesFor(groupKey);
  return useSyncExternalStore(batcher.subscribe, read, read);
}
