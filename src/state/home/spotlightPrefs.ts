/*
 * The Spotlight rewrites an album merge makes, applied to each mode's saved Home layout. A write goes
 * through the preferences store, so an open Home redraws at once and the disk write is best-effort like
 * every other pref.
 */

// -- Unit Imports --
import { retargetSpotlights, revertSpotlights } from "../../components/home/spotlight/spotlightRetarget";

// -- State Imports --
import { PREF_KEYS, usePreferencesStore } from "../preferences/store";

// -- Type Imports --
import type { MergedAlbum, SpotlightRetarget } from "../../components/home/spotlight/spotlightRetarget";

/** The three saved layouts a Spotlight can sit in, read at call time so loading this module reads no store. */
const layoutKeys = (): string[] => [
  PREF_KEYS.homeLayoutPlayer,
  PREF_KEYS.homeLayoutOrganizer,
  PREF_KEYS.homeLayoutBoth,
];

/** The Spotlights one layout had rewritten. */
export interface SpotlightPrefRewrite {
  key: string;
  changes: SpotlightRetarget[];
}

/** Points every saved Spotlight that follows a merged twin at its keeper, and returns what changed. */
export function retargetSpotlightPrefs(merged: readonly MergedAlbum[]): SpotlightPrefRewrite[] {
  if (merged.length === 0) return [];
  const prefs = usePreferencesStore.getState();
  return layoutKeys().flatMap((key) => {
    const next = retargetSpotlights(prefs.getPreference(key), merged);
    if (!next) return [];
    prefs.setPreference(key, next.json);
    return [{ key, changes: next.changes }];
  });
}

/** Puts rewritten Spotlights back on their twins where they still follow the keeper. */
export function revertSpotlightPrefs(rewrites: readonly SpotlightPrefRewrite[]): void {
  const prefs = usePreferencesStore.getState();
  for (const { key, changes } of rewrites) {
    const json = revertSpotlights(prefs.getPreference(key), changes);
    if (json != null) prefs.setPreference(key, json);
  }
}
