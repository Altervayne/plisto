// -- State Imports --
import { playlistWriteFailed } from "../../state/player/queueToast";

/** The one reply to a rejected playlist write: a short pill. Doubles as a `.catch` handler. */
export function reportPlaylistFailure(): void {
  playlistWriteFailed();
}
