/*
 * Each Home box type's glyph in the picker list.
 */

// -- Icon Imports --
import {
  CalendarClock,
  CalendarRange,
  Disc3,
  Heart,
  History,
  Images,
  Inbox,
  Info,
  Library,
  ListMusic,
  ListStart,
  Mic,
  Pin,
  Plus,
  Repeat,
  Undo2,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

// -- Type Imports --
import type { BoxType } from "../boxCatalog";

/** Each type's glyph. The two unsorted boxes share the inbox. */
export const BOX_ICON: Record<BoxType, LucideIcon> = {
  playNext: ListStart,
  recentlyPlayed: History,
  mostPlayed: Repeat,
  rediscover: Undo2,
  recentlyAdded: Plus,
  spin: Disc3,
  moreFromArtist: Library,
  favourites: Heart,
  lyricsMissing: Mic,
  missingCovers: Images,
  unsortedStat: Inbox,
  unsortedPreview: Inbox,
  missingMetadata: Info,
  pinned: Pin,
  spotlight: ListMusic,
  yearReview: CalendarRange,
  onThisDay: CalendarClock,
};
