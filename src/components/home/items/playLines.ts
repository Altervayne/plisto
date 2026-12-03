/*
 * The play lines the listening boxes give their items: a play count for Most played, how long ago for
 * Recently played. Pure over the play-log stat, the clock injected.
 */

// -- Utils Imports --
import { ageText } from "../../../i18n/ageText";

// -- Type Imports --
import type { HistoryStat } from "../../../types";
import type { Translate } from "../../../i18n";

/** "23 plays". */
export function playsLine(stat: HistoryStat, t: Translate): string {
  return t((d) => d.home.item.plays, { n: stat.playCount });
}

/** "12 min ago", from the last play's unix seconds. */
export function playedAgoLine(stat: HistoryStat, t: Translate, nowMs: number): string {
  return ageText(t, stat.lastPlayedAt * 1000, nowMs);
}
