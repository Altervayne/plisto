// -- State Imports --
import { useAmbientKaraoke } from "../preferences/store";
import { useLyrics } from "./useLyrics";

/**
 * Karaoke mode for a track: `on` is the remembered switch, `available` is true when the track has synced
 * lyrics (plain lyrics, none and streams have nothing to sweep), and `active` is both.
 */
export function useKaraoke(trackId: number | null): { on: boolean; available: boolean; active: boolean } {
  const on = useAmbientKaraoke();
  const available = useLyrics(trackId).shape === "synced";
  return { on, available, active: on && available };
}
