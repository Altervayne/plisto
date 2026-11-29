/*
 * The same-named albums store: the dismissed pairs read from the backend, and the groups derived from them
 * over the organization's albums. Groups are derived only once the albums, the playlists and the dismissals
 * have all loaded; a failed dismissal read stays failed and never reads as "no dismissals", so a count is
 * never a false zero.
 */

// -- Framework Imports --
import { useEffect } from "react";

// -- Library Imports --
import { create } from "zustand";

// -- State Imports --
import { useOrganizeStore } from "../organize/store";
import { useProjectionStatus, type ProjectionState } from "../projectionStatus";

// -- Engine Imports --
import { findAlbumTwins } from "./findAlbumTwins";

// -- IPC Imports --
import { listAlbumTwinDismissals } from "../../lib/ipc";

// -- Type Imports --
import type { TwinResult } from "./findAlbumTwins";
import type { AlbumPair, AlbumRow } from "../../types";

interface AlbumTwinsStore {
  // Null until a read lands; a failed read leaves it null.
  dismissals: AlbumPair[] | null;
  failed: boolean;
  loadDismissals: () => Promise<void>;
}

export const useAlbumTwinsStore = create<AlbumTwinsStore>((set) => ({
  dismissals: null,
  failed: false,

  loadDismissals: async () => {
    try {
      set({ dismissals: await listAlbumTwinDismissals(), failed: false });
    } catch {
      // Pairs already held stay; with none held the read reads as failed, never as empty.
      set({ failed: true });
    }
  },
}));

// Set once a count surface asked for the first read, so several mounting at once read only once.
let firstReadAsked = false;

export interface AlbumTwinsView {
  status: "loading" | "stalled" | "failed" | "ready";
  groups: TwinResult["groups"];
  dismissed: TwinResult["dismissed"];
}

const NO_GROUPS: TwinResult = { groups: [], dismissed: [] };
const WAITING: Record<"loading" | "stalled" | "failed", AlbumTwinsView> = {
  loading: { status: "loading", ...NO_GROUPS },
  stalled: { status: "stalled", ...NO_GROUPS },
  failed: { status: "failed", ...NO_GROUPS },
};

let memo: { albums: AlbumRow[]; dismissals: AlbumPair[]; view: AlbumTwinsView } | null = null;

function readyFor(albums: AlbumRow[], dismissals: AlbumPair[]): AlbumTwinsView {
  if (memo == null || memo.albums !== albums || memo.dismissals !== dismissals) {
    memo = { albums, dismissals, view: { status: "ready", ...findAlbumTwins(albums, dismissals) } };
  }
  return memo.view;
}

/**
 * The twin groups and their load status from the inputs. Groups are empty unless the status is "ready";
 * "failed" means the dismissal read failed with none held. The result is stable while the inputs are.
 */
export function deriveAlbumTwins(
  projection: ProjectionState,
  albums: AlbumRow[],
  dismissals: AlbumPair[] | null,
  failed: boolean,
): AlbumTwinsView {
  if (dismissals == null) return failed ? WAITING.failed : WAITING[projection === "stalled" ? "stalled" : "loading"];
  if (projection !== "ready") return WAITING[projection];
  return readyFor(albums, dismissals);
}

/** The twin groups and their load status. The returned object is stable between unrelated renders. */
export function useAlbumTwins(): AlbumTwinsView {
  const projection = useProjectionStatus();
  const albums = useOrganizeStore((s) => s.org.albums);
  const dismissals = useAlbumTwinsStore((s) => s.dismissals);
  const failed = useAlbumTwinsStore((s) => s.failed);
  return deriveAlbumTwins(projection, albums, dismissals, failed);
}

export const useLoadAlbumTwinDismissals = () => useAlbumTwinsStore((s) => s.loadDismissals);

/**
 * The open group count for the entry points, null until it is known (loading, stalled or failed). Reads
 * the dismissals once when nothing has read them yet.
 */
export function useTwinCount(): number | null {
  const loaded = useAlbumTwinsStore((s) => s.dismissals != null);
  const loadDismissals = useLoadAlbumTwinDismissals();
  useEffect(() => {
    if (!loaded && !firstReadAsked) {
      firstReadAsked = true;
      void loadDismissals();
    }
  }, [loaded, loadDismissals]);
  const view = useAlbumTwins();
  return view.status === "ready" ? view.groups.length : null;
}
