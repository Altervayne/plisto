/*
 * When the invitation to look back shows. Pure: the date, the stored records, the year list and what is
 * on screen go in, the card to show (or none) comes out. December's card runs from the 21st to the 31st
 * at every launch until it is dismissed or the year opened; January shows the year just ended once more,
 * then never again. The box and the card read the same season rules from here.
 */

// -- Type Imports --
import type { YearSummary } from "../../types";
import type { YearInvites } from "./yearInvite";

/** A year needs at least this many plays before the card offers it. */
export const MIN_INVITE_PLAYS = 20;

/** The December day the card starts on. */
const CARD_FROM_DAY = 21;

/** Which wording the card carries: the year is ready, or it is complete and waits in History. */
export type InviteCopy = "december" | "january";

/** The card on show: the year it offers and its wording. */
export interface InviteShow {
  year: number;
  copy: InviteCopy;
}

/** Whether the picker offers the Home box: 1 December to 31 January. */
export function boxSeason(now: Date): boolean {
  const month = now.getMonth();
  return month === 11 || month === 0;
}

/** Whether the card can show at all on this date: 21 December to 31 January. */
export function cardSeason(now: Date): boolean {
  return (now.getMonth() === 11 && now.getDate() >= CARD_FROM_DAY) || now.getMonth() === 0;
}

/** The year's play count in the list, 0 for a year it does not hold. */
function playsIn(list: readonly YearSummary[], year: number): number {
  return list.find((entry) => entry.year === year)?.plays ?? 0;
}

/** Whether the person already answered the card for this year: dismissed it, or opened the year. */
function answered(invites: YearInvites, year: number): boolean {
  const entry = invites[String(year)];
  return entry?.dismissed === true || entry?.opened === true;
}

/** What the card decision reads. */
export interface InviteInput {
  now: Date;
  /** The Year in Plisto switch. */
  enabled: boolean;
  invites: YearInvites;
  list: readonly YearSummary[];
  /** The story, a sheet or the full Player is showing. */
  blocked: boolean;
  /** The card this session already put up. It stays until answered, whatever it recorded when it showed. */
  held: InviteShow | null;
}

/** The card to show now, or null. */
export function inviteToShow(input: InviteInput): InviteShow | null {
  const { now, enabled, invites, list, blocked, held } = input;
  if (!enabled || blocked) return null;
  if (held && !answered(invites, held.year)) return held;

  const year = now.getFullYear();
  let target: InviteShow;
  if (now.getMonth() === 11 && now.getDate() >= CARD_FROM_DAY) target = { year, copy: "december" };
  else if (now.getMonth() === 0) target = { year: year - 1, copy: "january" };
  else return null;

  if (answered(invites, target.year)) return null;
  if (target.copy === "january" && invites[String(target.year)]?.januaryShown === true) return null;
  if (playsIn(list, target.year) < MIN_INVITE_PLAYS) return null;
  return target;
}

/** The records with the year's card dismissed. */
export function withDismissed(invites: YearInvites, year: number): YearInvites {
  const key = String(year);
  return { ...invites, [key]: { ...invites[key], dismissed: true } };
}

/** The records with the year's January card marked shown, or null when it already was. */
export function withJanuaryShown(invites: YearInvites, year: number): YearInvites | null {
  const key = String(year);
  if (invites[key]?.januaryShown === true) return null;
  return { ...invites, [key]: { ...invites[key], januaryShown: true } };
}
