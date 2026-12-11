/*
 * The light behind Fault Line's wall. It shows through gaps the beat widens, so a cover colour near red is turned
 * toward amber before it is used: a red cover never lights a widening area red.
 */

// -- Local Imports --
import { clamp, mixRgb } from "../shared/concrete";

// The red zone: hues this close to red never come out with a saturation over 0.6.
const RED_ZONE = 20;

/**
 * A cover colour made fit for light that widens on a beat. A saturated hue within 20 degrees of red turns fully to
 * amber (35 degrees); the turn fades out by 32 degrees and with saturation (none under 0.45, full from 0.75). A hue
 * past the zone on the magenta side turns further toward magenta instead, so it never crosses red. Value and chroma
 * are kept, and every other colour comes back as it went in.
 */
export function awayFromRed(c: readonly number[]): number[] {
  const mx = Math.max(c[0], c[1], c[2]);
  const mn = Math.min(c[0], c[1], c[2]);
  const d = mx - mn;
  if (d < 1) return c.slice(0, 3);
  let h = mx === c[0] ? ((c[1] - c[2]) / d) * 60 : mx === c[1] ? 120 + ((c[2] - c[0]) / d) * 60 : 240 + ((c[0] - c[1]) / d) * 60;
  if (h > 180) h -= 360;
  const s = d / mx;
  const near = clamp((32 - Math.abs(h)) / 12, 0, 1);
  const k = near * clamp((s - 0.45) / 0.3, 0, 1);
  if (k <= 0) return c.slice(0, 3);
  let hue: number;
  if (h <= -RED_ZONE) hue = h + (-35 - h) * k;
  else {
    // A partly turned hue is held at the zone's warm edge, fully from a saturation of 0.6.
    hue = Math.max(h + (35 - h) * k, RED_ZONE * clamp((s - 0.45) / 0.15, 0, 1));
  }
  const x = d * (1 - Math.abs((((hue / 60) % 2) + 2) % 2 - 1));
  return hue < 0 ? [mx, mn, mn + x] : hue < 60 ? [mx, mn + x, mn] : [mn + x, mx, mn];
}

/** A backlight colour at strength `k`: a touch of warm white, then dimmed. */
export const hot = (c: readonly number[], k: number) => mixRgb(c, [255, 240, 214], 0.1).map((v) => v * k * 0.92);

/** How strong the backlight is: the eased loudness, dimmed by a cut. */
export const backlight = (loud: number, cut: number) => clamp(0.3 + 0.8 * loud - 0.5 * cut, 0.12, 1);
