/*
 * Whether the playing track can be rated, and why not when it cannot. Surfaces that rate the current
 * track read the reason for a disabled heart's tooltip.
 */

// -- Framework Imports --
import { useMemo } from "react";

// -- State Imports --
import { useAppStore } from "../store";
import { useSeatedStream } from "../player/store";
import { selectPackedRating, selectRateable } from "./useTrackRating";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Type Imports --
import type { TrackRow } from "../../types";

/** Why the playing track cannot be rated. */
export type RatableReason = "nothing" | "notInLibrary" | "gone";

/**
 * The reason the current track cannot be rated, or null when it can. A plugin stream and an opened file
 * (negative id) are outside the library; a track the library has not loaded counts as outside it too.
 */
export function ratableReason(
  currentId: number | null,
  seatedStream: unknown,
  track: Pick<TrackRow, "id" | "missing_at"> | null | undefined,
): RatableReason | null {
  if (currentId == null) return "nothing";
  if (seatedStream != null || currentId <= 0 || track == null) return "notInLibrary";
  return track.missing_at == null ? null : "gone";
}

/** Whether the Ctrl rating keys can act: the player is on and its current track can be rated. */
export function playingRatable(
  playerEnabled: boolean,
  currentId: number | null,
  seatedStream: unknown,
  track: Pick<TrackRow, "id" | "missing_at"> | null | undefined,
): boolean {
  return playerEnabled && ratableReason(currentId, seatedStream, track) == null;
}

/** The tooltip text for a reason; null when the track can be rated. */
export function useReasonText(): (reason: RatableReason | null) => string | undefined {
  const t = useT();
  return (reason) => {
    switch (reason) {
      case "nothing":
        return t((d) => d.ratings.nothingPlaying);
      case "notInLibrary":
        return t((d) => d.ratings.notInLibrary);
      case "gone":
        return t((d) => d.player.fileMissing);
      default:
        return undefined;
    }
  };
}

/** The reason the heart for `trackId` (the playing track, or null for none) is disabled; undefined when it is not. */
export function useRatableReason(trackId: number | null): string | undefined {
  const stream = useSeatedStream();
  const id = trackId ?? 0;
  const loaded = useAppStore(selectPackedRating(id)) >= 0;
  const rateable = useAppStore(selectRateable(id));
  const text = useReasonText();
  const track = useMemo(() => (loaded ? { id, missing_at: rateable ? null : 1 } : null), [loaded, id, rateable]);
  return text(ratableReason(trackId, stream, track));
}
