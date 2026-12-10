/*
 * Dust for the Collection's Browse shelf: every album's latest play with the play log's floors, read
 * when Browse opens and again after each recorded play, plus this visit's wipes. The read is held across
 * visits, so a return to Browse shows its dust at once. Off by the Settings switch, or while the read
 * has not landed, the shelf gets no dust at all.
 */

// -- Framework Imports --
import { useEffect, useMemo, useState } from "react";

// -- State Imports --
import { usePlayerStore, usePlaysVersion } from "../player/store";
import { useOrganizeStore } from "../organize/store";
import { useBrowseDust } from "../preferences/store";
import { useDustSweepStore } from "./dustSweep";
import { yearNow } from "../year/yearClock";

// -- IPC Imports --
import { getAlbumLastPlayed } from "../../lib/ipc";
import { withRetry } from "../../lib/withRetry";

// -- Utils Imports --
import { dustLevel, dustSince } from "../../components/collection/browse/dust/dustLevel";

// -- Type Imports --
import type { DustFloors, ShelfDust } from "../../components/collection/browse/dust/dustLevel";
import type { AlbumRow } from "../../types";

interface Recency {
  lastPlayed: Map<number, number>;
  floors: DustFloors;
}

let held: Recency | null = null;

/** The album the player has loaded, or null. */
function loadedAlbumId(): number | null {
  const trackId = usePlayerStore.getState().status.track_id;
  if (trackId == null) return null;
  const row = useOrganizeStore.getState().org.membership.find((r) => r.track_id === trackId);
  return row?.album_id ?? null;
}

/** The shelf's dust and, for the focused record, when its dust started counting. */
export interface AlbumDust {
  dust: ShelfDust | undefined;
  /** The moment a dusty record's dust counts from, or null when it is clean or wiped. */
  dustySince: (album: AlbumRow) => number | null;
  /** Now, unix seconds, as the levels were read. */
  now: number;
}

export function useAlbumDust(): AlbumDust {
  const on = useBrowseDust();
  const playsVersion = usePlaysVersion();
  const [recency, setRecency] = useState<Recency | null>(held);
  const swept = useDustSweepStore((s) => s.swept);
  const wipe = useDustSweepStore((s) => s.wipe);

  // Each mount is a new visit to Browse.
  useEffect(() => {
    useDustSweepStore.getState().settle(loadedAlbumId());
  }, []);

  useEffect(() => {
    if (!on) return;
    let alive = true;
    withRetry(() => getAlbumLastPlayed(), 3).then(
      (read) => {
        held = {
          lastPlayed: new Map(read.albums.map((a) => [a.album_id, a.last_played_at])),
          floors: { logStart: read.log_start, lastReset: read.last_reset },
        };
        if (alive) setRecency(held);
      },
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [on, playsVersion]);

  return useMemo(() => {
    const now = Math.floor(yearNow().getTime() / 1000);
    if (!on || !recency) return { dust: undefined, dustySince: () => null, now };
    const since = (album: AlbumRow) =>
      dustSince(recency.lastPlayed.get(album.id) ?? null, album.created_at, recency.floors);
    const level = (album: AlbumRow) => dustLevel(since(album), now);
    return {
      dust: { level, wiped: (id) => swept.has(id), wipe },
      dustySince: (album) => (!swept.has(album.id) && level(album) > 0 ? since(album) : null),
      now,
    };
  }, [on, recency, swept, wipe]);
}
