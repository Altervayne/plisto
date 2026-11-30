// -- Hook Imports --
import { useWriteGate } from "../organize/useWriteGate";

// -- State Imports --
import { useScanStatus } from "../../state/store";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Type Imports --
import type { WriteGate } from "../organize/useWriteGate";

/**
 * Whether the merge verbs may run: albums and playlists loaded, and no scan running, since the merge
 * takes the scan lock. The tip names the first reason; reading and deciding controls never use it.
 */
export function useMergeGate(): WriteGate {
  const t = useT();
  const write = useWriteGate("both");
  const scanning = useScanStatus() === "scanning";
  if (write.blocked) return write;
  if (scanning) return { blocked: true, tip: t((d) => d.albumTwins.scanBusy) };
  return write;
}
