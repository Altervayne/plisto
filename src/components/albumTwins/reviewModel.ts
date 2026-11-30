/*
 * The same-named albums sheet's model as pure functions: the list of open and merged groups, ticks and
 * keepers with their defaults, the requests a merge sends, and the sheet's own words (summary, reason
 * chip, refusal banner). The hook holds the state; everything it derives lives here so it reads alone.
 */

// -- Utils Imports --
import { busyKind } from "../../lib/busyError";
import { refusalText } from "../duplicates/refusalText";
import { andList } from "./mergeLines";

// -- Type Imports --
import type { Translate } from "../../i18n";
import type { TwinGroup } from "../../state/albumTwins/findAlbumTwins";
import type {
  AlbumMergeKeeperPreview,
  AlbumMergePlanView,
  AlbumMergePreview,
  AlbumMergeReceipt,
  AlbumMergeRefusal,
  AlbumMergeRequest,
  AlbumRow,
} from "../../types";

/** A group just merged: the group as it stood, its receipt, and what its receipt line names. */
export interface Landed {
  group: TwinGroup;
  receipt: AlbumMergeReceipt;
  keeperTitle: string;
  playlists: number;
  // Landed by Merge all, whose one Undo all sits in the banner instead of on the card.
  batch: boolean;
}

/** One card in the list: an open group, or a group just merged and collapsed to its receipt. */
export type TwinItem = { kind: "open"; group: TwinGroup } | { kind: "merged"; landed: Landed };

const byKey = (a: TwinItem, b: TwinItem): number => {
  const ka = a.kind === "open" ? a.group.sortKey : a.landed.group.sortKey;
  const kb = b.kind === "open" ? b.group.sortKey : b.landed.group.sortKey;
  return ka < kb ? -1 : ka > kb ? 1 : 0;
};

/** The open groups and the merged ones no longer open, in list order. */
export function buildItems(groups: TwinGroup[], landed: Map<string, Landed>): TwinItem[] {
  const open = new Set(groups.map((g) => g.key));
  const merged: TwinItem[] = [...landed.values()]
    .filter((entry) => !open.has(entry.group.key))
    .map((entry) => ({ kind: "merged", landed: entry }));
  return [...groups.map((group): TwinItem => ({ kind: "open", group })), ...merged].sort(byKey);
}

/** The items split into the sure twins and the possible ones, each in list order. */
export function splitSections(items: TwinItem[]): { twins: TwinItem[]; possible: TwinItem[] } {
  const tier = (item: TwinItem) => (item.kind === "open" ? item.group.tier : item.landed.group.tier);
  return { twins: items.filter((i) => tier(i) === "twin"), possible: items.filter((i) => tier(i) === "possible") };
}

/** A receipt retires once its group is open again, so a later collapse never revives a stale line. */
export function retireLanded(landed: Map<string, Landed>, groups: TwinGroup[]): Map<string, Landed> {
  const open = new Set(groups.map((g) => g.key));
  if (![...landed.keys()].some((key) => open.has(key))) return landed;
  return new Map([...landed].filter(([key]) => !open.has(key)));
}

/** Twins start ticked, possible groups do not. */
export function isTicked(group: TwinGroup, ticks: Map<string, boolean>): boolean {
  return ticks.get(group.key) ?? group.tier === "twin";
}

/** The picked keeper while it is still in the group, else the lowest id: the older album. */
export function keeperOf(group: TwinGroup, keepers: Map<string, number>): number {
  const picked = keepers.get(group.key);
  return picked != null && group.albumIds.includes(picked) ? picked : group.albumIds[0];
}

export function requestFor(group: TwinGroup, keeperId: number): AlbumMergeRequest {
  return { keeper_id: keeperId, twin_ids: group.albumIds.filter((id) => id !== keeperId) };
}

/** One request per ticked group, each with its keeper. */
export function tickedRequests(
  groups: TwinGroup[],
  ticks: Map<string, boolean>,
  keepers: Map<string, number>,
): AlbumMergeRequest[] {
  return groups.filter((g) => isTicked(g, ticks)).map((g) => requestFor(g, keeperOf(g, keepers)));
}

/** Merge all shows while a sure twin is open or any group is ticked. */
export function showMergeAll(groups: TwinGroup[], ticks: Map<string, boolean>): boolean {
  return groups.some((g) => g.tier === "twin" || isTicked(g, ticks));
}

/** The preview for one keeper of a group, or null before the preview has landed. */
export function previewFor(
  preview: AlbumMergePreview | undefined,
  keeperId: number,
): AlbumMergeKeeperPreview | null {
  if (!preview) return null;
  return (
    preview.by_keeper.find((p) => (p.plan?.keeper_id ?? p.refusal?.keeper_id) === keeperId) ?? null
  );
}

/** The playlists a merge changed: those holding the keeper or a twin, from the plan, else the receipt. */
export function playlistCount(plan: AlbumMergePlanView | null | undefined, receipt: AlbumMergeReceipt): number {
  const ids = plan
    ? [...plan.keeper_playlists, ...plan.entries.map((e) => e.playlist_id)]
    : receipt.moved_entries.map((e) => e.playlist_id);
  return new Set(ids).size;
}

/** The picked albums as one group, or null once fewer than two plain albums of them remain. */
export function manualGroup(albumIds: number[], albums: Map<number, AlbumRow>): TwinGroup | null {
  const rows = [...new Set(albumIds)]
    .map((id) => albums.get(id))
    .filter((a): a is AlbumRow => a != null && a.kind === "album")
    .sort((a, b) => a.id - b.id);
  if (rows.length < 2) return null;
  const years = [...new Set(rows.flatMap((a) => (a.year == null ? [] : [a.year])))].sort((a, b) => a - b);
  const artist = rows.find((a) => a.album_artist != null && a.album_artist.trim() !== "")?.album_artist ?? null;
  return {
    key: rows.map((a) => a.id).join(","),
    tier: "twin",
    reason: "same",
    albumIds: rows.map((a) => a.id),
    title: rows[0].title ?? "",
    artist,
    years,
    sortKey: "",
  };
}

/** The reason chip: why the group is offered, and for a possible one, what to check. */
export function reasonText(group: TwinGroup, albums: Map<number, AlbumRow>, t: Translate): string {
  const n = group.albumIds.length;
  switch (group.reason) {
    case "same":
      return n > 2 ? t((d) => d.albumTwins.reasonSameCount, { n }) : t((d) => d.albumTwins.reasonSame);
    case "yearsDiffer":
      return t((d) => d.albumTwins.reasonYears, { years: andList(group.years.map(String), t) });
    case "noArtist":
      return n > 2 ? t((d) => d.albumTwins.reasonNoArtistMany, { n }) : t((d) => d.albumTwins.reasonNoArtist);
    case "oneNoArtist": {
      const blanks = group.albumIds.filter((id) => {
        const artist = albums.get(id)?.album_artist;
        return artist == null || artist.trim() === "";
      }).length;
      return t((d) => d.albumTwins.reasonOneNoArtist, { n: Math.max(1, blanks) });
    }
  }
}

/**
 * The header summary, or the picked count by hand. Open sets lead; merged ones are named only once no
 * set is left open, then the possible ones follow.
 */
export function summaryText(
  counts: { twins: number; possible: number; merged: number },
  picked: number | null,
  t: Translate,
): string {
  if (picked != null) return t((d) => d.albumTwins.summary.picked, { n: picked });
  const parts: string[] = [];
  if (counts.twins > 0) parts.push(t((d) => d.albumTwins.summary.sets, { n: counts.twins }));
  else if (counts.merged > 0) parts.push(t((d) => d.albumTwins.summary.merged, { n: counts.merged }));
  if (counts.possible > 0) parts.push(t((d) => d.albumTwins.summary.possible, { n: counts.possible }));
  return parts.join(", ");
}

/** Why one merge was refused, as a sentence. */
export function refusalReason(refusal: AlbumMergeRefusal, untitled: string, t: Translate): string {
  switch (refusal.reason) {
    case "keeper_gone":
      return t((d) => d.albumTwins.refused.keeperGone);
    case "keeper_single":
    case "twin_single":
      return t((d) => d.albumTwins.refused.single, { title: refusal.album_title ?? untitled });
    case "twin_gone":
      return t((d) => d.albumTwins.refused.twinGone);
    default:
      return t((d) => d.albumTwins.refused.other);
  }
}

/** What follows "Nothing changed." for refused groups; the list reloads behind it. */
export function refusalBanner(refused: AlbumMergeRefusal[], untitled: string, t: Translate): string | null {
  if (refused.length === 0) return null;
  const reasons = [...new Set(refused.map((r) => refusalReason(r, untitled, t)))];
  return [...reasons, t((d) => d.albumTwins.listRefreshed)].join(" ");
}

/** What follows "Nothing changed." for a merge the backend rejected whole. */
export function errorBanner(error: unknown, t: Translate): string {
  return busyKind(error) === "scan" ? t((d) => d.albumTwins.refused.scan) : refusalText(error);
}
