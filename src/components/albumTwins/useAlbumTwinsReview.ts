// -- Framework Imports --
import { useCallback, useEffect, useMemo, useState } from "react";

// -- State Imports --
import { useAlbumTwins, useLoadAlbumTwinDismissals } from "../../state/albumTwins/store";
import { useMergeAlbums, useOrganizeStore, useUndo } from "../../state/organize/store";
import { usePlaylistsStore } from "../../state/playlists/store";
import { usePinsStore } from "../../state/pins/store";
import { undoThen } from "../../state/organize/undoThen";
import { useProjectionStatus } from "../../state/projectionStatus";

// -- Hook Imports --
import { useMergePreview } from "./useMergePreview";

// -- IPC Imports --
import { dismissAlbumTwins, undismissAlbumTwins } from "../../lib/ipc";

// -- Utils Imports --
import {
  buildItems,
  errorBanner,
  keeperOf,
  manualGroup,
  playlistCount,
  previewFor,
  refusalBanner,
  requestFor,
  retireLanded,
  tickedRequests,
} from "./reviewModel";

// -- Type Imports --
import type { Landed, TwinItem } from "./reviewModel";
import type { TwinGroup } from "../../state/albumTwins/findAlbumTwins";
import type { AlbumTwinsView } from "../../state/shell/store";
import type {
  AlbumMergePreview,
  AlbumMergeReceipt,
  AlbumMergeRequest,
  AlbumRow,
  AlbumTrackRow,
} from "../../types";

// -- i18n Imports --
import { useT } from "../../i18n";

/** A Merge all that landed: its receipts for the one Undo all, and the banner's counts. */
export interface MergeBatch {
  keys: string[];
  receipts: AlbumMergeReceipt[];
  tracks: number;
  playlists: number;
}

/** What the sheet renders and the actions its controls call. */
export interface AlbumTwinsReview {
  status: "loading" | "stalled" | "failed" | "ready";
  manual: boolean;
  groups: TwinGroup[];
  items: TwinItem[];
  dismissed: TwinGroup[];
  albums: Map<number, AlbumRow>;
  members: Map<number, AlbumTrackRow[]>;
  previews: Map<string, AlbumMergePreview>;
  keepers: Map<string, number>;
  ticks: Map<string, boolean>;
  // The group key whose merge runs, ALL for Merge all, or null.
  busy: string | null;
  banner: string | null;
  batch: MergeBatch | null;
  setKeeper: (key: string, albumId: number) => void;
  toggleTick: (group: TwinGroup, on: boolean) => void;
  mergeOne: (group: TwinGroup) => Promise<void>;
  mergeAll: () => Promise<void>;
  dismiss: (group: TwinGroup) => Promise<void>;
  restore: (key: string) => Promise<void>;
  undoOne: (key: string) => Promise<void>;
  undoAll: () => Promise<void>;
  retry: () => void;
}

export const ALL = "*";

const NO_GROUPS: TwinGroup[] = [];

/**
 * The same-named albums sheet's model. Derives the groups from the live library (or the picked albums),
 * holds each merged group's receipt so its line stays after the group drops out, and keeps a refusal
 * banner through the list reload it causes. A group open again retires its receipt.
 */
export function useAlbumTwinsReview(view: NonNullable<AlbumTwinsView>): AlbumTwinsReview {
  const t = useT();
  const twins = useAlbumTwins();
  const projection = useProjectionStatus();
  const loadDismissals = useLoadAlbumTwinDismissals();
  const albumRows = useOrganizeStore((s) => s.org.albums);
  const membership = useOrganizeStore((s) => s.org.membership);
  const merge = useMergeAlbums();
  const undo = useUndo();
  const [keepers, setKeepers] = useState<Map<string, number>>(() => new Map());
  const [ticks, setTicks] = useState<Map<string, boolean>>(() => new Map());
  const [landed, setLanded] = useState<Map<string, Landed>>(() => new Map());
  const [banner, setBanner] = useState<string | null>(null);
  const [batch, setBatch] = useState<MergeBatch | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const manualIds = view.kind === "manual" ? view.albumIds : null;
  const untitled = t((d) => d.albums.untitled);

  useEffect(() => {
    void loadDismissals();
  }, [loadDismissals]);

  const albums = useMemo(() => new Map(albumRows.map((a) => [a.id, a])), [albumRows]);
  const members = useMemo(() => {
    const out = new Map<number, AlbumTrackRow[]>();
    for (const row of membership) {
      const list = out.get(row.album_id);
      if (list) list.push(row);
      else out.set(row.album_id, [row]);
    }
    return out;
  }, [membership]);

  const groups = useMemo(() => {
    if (manualIds == null) return twins.groups;
    const group = manualGroup(manualIds, albums);
    return group ? [group] : [];
  }, [manualIds, albums, twins.groups]);

  const status = manualIds != null ? (projection === "ready" ? "ready" : projection) : twins.status;
  const previews = useMergePreview(status === "ready" ? groups : NO_GROUPS);

  useEffect(() => {
    setLanded((prev) => retireLanded(prev, groups));
  }, [groups]);

  // The banner's batch goes once every group it merged is open again, undone from anywhere.
  useEffect(() => {
    setBatch((prev) => (prev && prev.keys.every((key) => !landed.has(key)) ? null : prev));
  }, [landed]);

  const reloadList = useCallback(async () => {
    await usePlaylistsStore.getState().load();
    await usePinsStore.getState().load();
    await Promise.all([useOrganizeStore.getState().loadOrganization(), loadDismissals()]);
  }, [loadDismissals]);

  const run = useCallback(
    async (requests: AlbumMergeRequest[], byKeeper: Map<number, TwinGroup>, tag: string) => {
      setBusy(tag);
      setBanner(null);
      try {
        const outcome = await merge(requests);
        const entries: Landed[] = [];
        for (const receipt of outcome.receipts) {
          const group = byKeeper.get(receipt.keeper_id);
          if (!group) continue;
          const plan = previewFor(previews.get(group.key), receipt.keeper_id)?.plan;
          const keeperTitle = albums.get(receipt.keeper_id)?.title ?? group.title;
          entries.push({ group, receipt, keeperTitle, playlists: playlistCount(plan, receipt), batch: tag === ALL });
        }
        setLanded((prev) => new Map([...prev, ...entries.map((e): [string, Landed] => [e.group.key, e])]));
        if (tag === ALL && entries.length > 0) {
          setBatch({
            keys: entries.map((e) => e.group.key),
            receipts: outcome.receipts,
            tracks: outcome.receipts.reduce((sum, r) => sum + r.moved_members.length, 0),
            playlists: entries.reduce((sum, e) => sum + e.playlists, 0),
          });
        }
        if (outcome.refused.length > 0) {
          setBanner(refusalBanner(outcome.refused, untitled, t));
          if (outcome.receipts.length === 0) await reloadList();
        }
      } catch (e) {
        setBanner(errorBanner(e, t));
      } finally {
        setBusy(null);
      }
    },
    [merge, previews, albums, untitled, t, reloadList],
  );

  const mergeOne = useCallback(
    (group: TwinGroup) => {
      const keeper = keeperOf(group, keepers);
      return run([requestFor(group, keeper)], new Map([[keeper, group]]), group.key);
    },
    [keepers, run],
  );

  const mergeAll = useCallback(() => {
    const requests = tickedRequests(groups, ticks, keepers);
    const byKeeper = new Map(groups.map((g) => [keeperOf(g, keepers), g]));
    return run(requests, byKeeper, ALL);
  }, [groups, ticks, keepers, run]);

  const dismiss = useCallback(
    async (group: TwinGroup) => {
      setBanner(null);
      try {
        await dismissAlbumTwins(group.albumIds);
        await loadDismissals();
      } catch (e) {
        setBanner(errorBanner(e, t));
      }
    },
    [loadDismissals, t],
  );

  const restore = useCallback(
    async (key: string) => {
      const group = twins.dismissed.find((g) => g.key === key);
      if (!group) return;
      await undismissAlbumTwins(group.albumIds);
      await loadDismissals();
    },
    [twins.dismissed, loadDismissals],
  );

  // A receipt drops only once its undo landed; one the undo kept stays, with the banner saying so.
  const undoKept = useCallback(() => setBanner(t((d) => d.albumTwins.undoKept)), [t]);

  const undoOne = useCallback(
    (key: string) => {
      setBanner(null);
      return undoThen(undo, () => setLanded((prev) => new Map([...prev].filter(([k]) => k !== key))), undoKept);
    },
    [undo, undoKept],
  );

  const undoAll = useCallback(async () => {
    if (!batch) return;
    setBanner(null);
    await undoThen(
      undo,
      () => {
        setLanded((prev) => new Map([...prev].filter(([k]) => !batch.keys.includes(k))));
        setBatch(null);
      },
      undoKept,
    );
  }, [batch, undo, undoKept]);

  const setKeeper = useCallback((key: string, albumId: number) => {
    setKeepers((prev) => new Map(prev).set(key, albumId));
  }, []);

  const toggleTick = useCallback((group: TwinGroup, on: boolean) => {
    setTicks((prev) => new Map(prev).set(group.key, on));
  }, []);

  const retry = useCallback(() => void loadDismissals(), [loadDismissals]);
  const items = useMemo(() => buildItems(groups, landed), [groups, landed]);

  return {
    status,
    manual: manualIds != null,
    groups,
    items,
    dismissed: manualIds != null ? NO_GROUPS : twins.dismissed,
    albums,
    members,
    previews,
    keepers,
    ticks,
    busy,
    banner,
    batch,
    setKeeper,
    toggleTick,
    mergeOne,
    mergeAll,
    dismiss,
    restore,
    undoOne,
    undoAll,
    retry,
  };
}
