/*
 * Every timing and level of the Browse linger, in one place: the staged record and sound delays, the
 * snippet's length and hook, its fades and gain, and the first-run card's hold.
 */

export const LINGER = {
  recordMs: 600, // at rest this long, the record slides out (a silent cue)
  soundLagMs: 400, // the sound starts this long after the record
  snippetMinSecs: 12,
  snippetMaxSecs: 15,
  hook: 0.35, // the snippet starts this share into the track
  fadeInMs: 1000,
  tailMs: 1200, // the fade-out before the snippet's end
  leaveFadeMs: 300, // the fade when the shelf moves on or Esc is pressed
  level: 0.35, // the snippet's gain, as a share of the user's volume
  continueRampMs: 800, // Play over an audible snippet swells to full volume over this
  decodeFailMs: 1500, // a snippet that has not sounded by then is dropped silently
  cardConfirmMs: 2600, // the first-run card's confirmation stays this long
  cardFadeMs: 450, // then fades out over this (0 under reduced motion)
};

/** The sound's delay from the start of a linger. */
export const SOUND_AT_MS = LINGER.recordMs + LINGER.soundLagMs;
