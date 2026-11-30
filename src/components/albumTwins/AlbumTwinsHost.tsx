// -- Component Imports --
import { AlbumTwinsSheet } from "./AlbumTwinsSheet";

// -- State Imports --
import { useAlbumTwinsSheet, useCloseAlbumTwins } from "../../state/shell/store";

/**
 * Mounts the same-named albums sheet while the shell holds it open, whichever entry opened it. A new
 * request remounts it, so the review and a by-hand merge never share state.
 */
export function AlbumTwinsHost() {
  const view = useAlbumTwinsSheet();
  const close = useCloseAlbumTwins();
  if (view == null) return null;
  const key = view.kind === "manual" ? `manual:${view.albumIds.join(",")}` : "review";
  return <AlbumTwinsSheet key={key} view={view} onClose={close} />;
}
