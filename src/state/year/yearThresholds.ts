/*
 * The figures below which a year's liner note has too little behind it to show. One place, so the page
 * and the story read the same cut-offs.
 */

/** A year with fewer plays than this reads as thin. */
export const THIN_PLAYS = 100;

/** The most-played album and the on-repeat track need this many plays to be named. */
export const MIN_TOP_ALBUM_PLAYS = 5;
export const MIN_REPEAT_PLAYS = 5;

/** The longest night needs at least this long a session. */
export const MIN_NIGHT_SECS = 45 * 60;

/**
 * A longest night cut from the marathon is told beside it only when it is at most this share of the
 * marathon; any more and the marathon already tells it.
 */
export const MAX_NIGHT_SHARE_OF_MARATHON = 0.5;

/** The most-watched visualizer needs this many plays seen with it, and karaoke this many sung along. */
export const MIN_VISUALIZER_PLAYS = 5;
export const MIN_KARAOKE_PLAYS = 3;
