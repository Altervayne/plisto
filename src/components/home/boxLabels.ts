/*
 * Each Home box type's name and one-line description, as dictionary accessors. The picker lists them and
 * Arrange names each lifted box by them. Two unsorted boxes share the wall label "Unsorted"; their names
 * here tell them apart.
 */

// -- Type Imports --
import type { BoxType } from "./boxCatalog";
import type { Dict } from "../../i18n/en";

/** Each type's name. */
export const BOX_LABEL: Record<BoxType, (d: Dict) => string> = {
  missingCovers: (d) => d.home.missingCoversLabel,
  unsortedStat: (d) => d.home.unsortedLabel,
  unsortedPreview: (d) => d.home.unsortedPreviewLabel,
  recentlyPlayed: (d) => d.home.recentlyPlayedLabel,
  mostPlayed: (d) => d.home.mostPlayedLabel,
  rediscover: (d) => d.home.rediscoverLabel,
  recentlyAdded: (d) => d.home.recentlyAddedLabel,
  missingMetadata: (d) => d.home.missingMetaLabel,
  lyricsMissing: (d) => d.home.lyricsMissingLabel,
  playNext: (d) => d.home.playNextLabel,
  moreFromArtist: (d) => d.home.moreFromArtistLabel,
  favourites: (d) => d.home.favouritesLabel,
  pinned: (d) => d.home.pinnedLabel,
  spin: (d) => d.home.spinLabel,
  spotlight: (d) => d.home.spotlightLabel,
  yearReview: (d) => d.year.box.label,
  onThisDay: (d) => d.year.onThisDay.label,
};

/** Each type's one-line description. */
export const BOX_DESC: Record<BoxType, (d: Dict) => string> = {
  missingCovers: (d) => d.home.boxDesc.missingCovers,
  unsortedStat: (d) => d.home.boxDesc.unsortedStat,
  unsortedPreview: (d) => d.home.boxDesc.unsortedPreview,
  recentlyPlayed: (d) => d.home.boxDesc.recentlyPlayed,
  mostPlayed: (d) => d.home.boxDesc.mostPlayed,
  rediscover: (d) => d.home.boxDesc.rediscover,
  recentlyAdded: (d) => d.home.boxDesc.recentlyAdded,
  missingMetadata: (d) => d.home.boxDesc.missingMetadata,
  lyricsMissing: (d) => d.home.boxDesc.lyricsMissing,
  playNext: (d) => d.home.boxDesc.playNext,
  moreFromArtist: (d) => d.home.boxDesc.moreFromArtist,
  favourites: (d) => d.home.boxDesc.favourites,
  pinned: (d) => d.home.boxDesc.pinned,
  spin: (d) => d.home.boxDesc.spin,
  spotlight: (d) => d.home.boxDesc.spotlight,
  yearReview: (d) => d.year.box.desc,
  onThisDay: (d) => d.year.onThisDay.desc,
};
