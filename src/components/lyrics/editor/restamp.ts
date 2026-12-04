// -- Type Imports --
import type { TimingRow } from "../../../state/lyrics/timing";

/**
 * The last Enter that moved a stamped line: its draft row, the play time it had before, the file stamp the
 * Enter wrote, and a sequence so a repeat on the same row replays the flash.
 */
export interface Restamp {
  row: number;
  wasMs: number;
  stampMs: number;
  seq: number;
}

/**
 * The restamp while it still describes the list: that row's first stamp is still the one it wrote. An undo,
 * a Text edit that shifts rows or a different track's rows drop it.
 */
export function liveRestamp(restamp: Restamp | null, rows: readonly TimingRow[]): Restamp | null {
  if (restamp == null) return null;
  const hit = rows.find((r) => r.row === restamp.row);
  return hit != null && hit.line.stamps[0] === restamp.stampMs ? restamp : null;
}
