// -- Type Imports --
import type { PlaylistEntryCounts } from "./pinItems";
import type { Translate } from "../../../i18n";

/** What a playlist holds as its list row reads it: "24 tracks, 3 albums", or Empty when it holds nothing. */
export function entriesLine(counts: PlaylistEntryCounts, t: Translate): string {
  if (counts.items === 0) return t((d) => d.home.pinned.playlistEmpty);
  const parts: string[] = [];
  if (counts.tracks > 0) parts.push(t((d) => d.home.item.tracks, { n: counts.tracks }));
  if (counts.albums > 0) parts.push(t((d) => d.home.item.albums, { n: counts.albums }));
  return parts.join(", ");
}
