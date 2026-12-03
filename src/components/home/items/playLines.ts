/*
 * The play lines the listening boxes give their items: a play count for Most played, how long ago for
 * Recently played, count and last month for Rediscover. Pure over the play-log stat, the clock injected.
 */

// -- Utils Imports --
import { ageText } from "../../../i18n/ageText";
import { lastPlayedText } from "../../../i18n/playedText";
import { DOT } from "./homeItem";

// -- Type Imports --
import type { HistoryStat } from "../../../types";
import type { Translate } from "../../../i18n";
import type { Locale } from "../../../i18n/types";

/** "23 plays". */
export function playsLine(stat: HistoryStat, t: Translate): string {
  return t((d) => d.home.item.plays, { n: stat.playCount });
}

/** "12 min ago", from the last play's unix seconds. */
export function playedAgoLine(stat: HistoryStat, t: Translate, nowMs: number): string {
  return ageText(t, stat.lastPlayedAt * 1000, nowMs);
}

/** "17 plays - last played in June": a Rediscover item's full line. */
export function rediscoverLine(stat: HistoryStat, t: Translate, locale: Locale, nowMs: number): string {
  return `${playsLine(stat, t)}${DOT}${lastPlayedText(t, locale, stat.lastPlayedAt, nowMs)}`;
}
