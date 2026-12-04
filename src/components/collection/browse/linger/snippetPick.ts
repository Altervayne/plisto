/*
 * Which track of an album a snippet plays, and from where: a random playable track other than the
 * album's last pick, hooked in a third of the way, 12 to 15 seconds long and never past the end.
 */

// -- Unit Imports --
import { LINGER } from "./lingerTiming";

// -- Type Imports --
import type { AlbumTrackRow } from "../../../../types";

export type SnippetTrack = Pick<AlbumTrackRow, "track_id" | "source_path" | "duration_secs" | "missing_at">;

export interface SnippetPick {
  trackId: number;
  /** Position in the tracks passed in, which is the album's play order. */
  index: number;
  path: string;
  startSecs: number;
  lengthSecs: number;
}

const playable = (t: SnippetTrack) => t.missing_at == null && t.source_path !== "";

/**
 * A pick, or null when no track can play. `lastTrackId` is the album's previous pick, skipped while
 * another playable track exists. `rand` returns [0, 1).
 */
export function pickSnippet(
  tracks: readonly SnippetTrack[],
  lastTrackId: number | null,
  rand: () => number,
): SnippetPick | null {
  const ok: number[] = [];
  tracks.forEach((t, i) => {
    if (playable(t)) ok.push(i);
  });
  if (ok.length === 0) return null;
  const fresh = ok.filter((i) => tracks[i].track_id !== lastTrackId);
  // Duplicate ids can empty the filtered pool: fall back to any playable track.
  const pool = ok.length > 1 && fresh.length > 0 ? fresh : ok;
  const index = pool[Math.min(pool.length - 1, Math.floor(rand() * pool.length))];
  const t = tracks[index];
  const known = t.duration_secs != null && t.duration_secs > 0;
  const startSecs = known ? Math.floor(t.duration_secs! * LINGER.hook) : 0;
  const span = LINGER.snippetMinSecs + rand() * (LINGER.snippetMaxSecs - LINGER.snippetMinSecs);
  const lengthSecs = known ? Math.min(span, t.duration_secs! - startSecs) : span;
  return { trackId: t.track_id, index, path: t.source_path, startSecs, lengthSecs };
}
