// -- Icon Imports --
import { ChevronRight, Heart, Star } from "lucide-react";

// -- Component Imports --
import { RatePanel } from "./RatePanel";

// -- State Imports --
import { heartOne } from "../../state/ratings/actions";
import { loadedTrack } from "../../state/ratings/useTrackRating";

// -- Utils Imports --
import { canRate } from "../../lib/ratings/ratingRows";

// -- Type Imports --
import type { MenuEntry } from "../common/ContextMenu/contextMenuTypes";
import type { Translate } from "../../i18n";

/**
 * The Favourite and Rate rows every track menu carries, acting on that track alone: Favourite flips the
 * heart, Rate opens its stars in a side panel. A track that cannot be rated (gone, or not loaded) greys
 * both out. `lead` adds the divider that parts them from the play rows above; the caller ends the group.
 */
export function ratingMenuEntries(t: Translate, trackId: number, lead: boolean): MenuEntry[] {
  const track = loadedTrack(trackId);
  const rateable = track != null && canRate(track);
  const tooltip = track?.missing_at != null ? t((d) => d.player.fileMissing) : undefined;
  const favourite = track?.favourite ?? false;

  return [
    ...(lead ? [{ separator: true as const }] : []),
    {
      icon: favourite ? (
        <Heart size={16} strokeWidth={1.8} fill="var(--heart)" color="var(--heart)" />
      ) : (
        <Heart size={16} strokeWidth={1.8} />
      ),
      label: favourite ? t((d) => d.ratings.removeFavourite) : t((d) => d.ratings.favourite),
      hint: "L",
      onSelect: () => void heartOne(trackId, !favourite),
      disabled: !rateable,
      tooltip,
    },
    {
      icon: <Star size={16} strokeWidth={1.8} />,
      label: t((d) => d.ratings.rate),
      hint: <ChevronRight size={14} strokeWidth={1.8} />,
      onSelect: () => {},
      disabled: !rateable,
      tooltip,
      panel: (api) => <RatePanel trackId={trackId} close={api.close} />,
    },
  ];
}
