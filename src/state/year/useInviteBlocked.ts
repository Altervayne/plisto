/*
 * Whether something already holds the window's attention, so the invitation card waits: the story, a
 * sheet over the app, or the full Player. The card hides rather than competes and returns when the window is clear.
 */

// -- State Imports --
import { useAlbumTwinsSheet, useDuplicatesOpen, useGoneOpen, useShortcutsOpen, useYearStory } from "../shell/store";

/** `playerShowing` is the full Player destination, which the shell alone knows. */
export function useInviteBlocked(playerShowing: boolean): boolean {
  const duplicates = useDuplicatesOpen();
  const twins = useAlbumTwinsSheet();
  const gone = useGoneOpen();
  const shortcuts = useShortcutsOpen();
  const story = useYearStory();
  return playerShowing || story !== null || duplicates || twins !== null || gone || shortcuts;
}
