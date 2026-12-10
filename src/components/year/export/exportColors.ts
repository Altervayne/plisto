/*
 * The album colours on the year image: each month's bar from its album's cover palette, and the record
 * label in the busiest month's colour, read the way the page's sleeve reads them.
 */

// -- Type Imports --
import type { Palette } from "../../covers/useCoverPalette";
import type { MonthBar } from "../../../state/year/reviewModel";

type Rgb = [number, number, number];

const NEUTRAL: Rgb = [150, 150, 164];

const rgb = ([r, g, b]: Rgb): string => `rgb(${r},${g},${b})`;

/** A colour pulled toward white, for the lit top of a bar. */
const lift = ([r, g, b]: Rgb): Rgb => [r, g, b].map((c) => Math.round(c + (255 - c) * 0.4)) as Rgb;

/** Each month's bar foot and tip; a month without an album, or an album without a palette, is neutral. */
export function monthColors(
  months: readonly MonthBar[],
  palettes: ReadonlyMap<number, Palette | null>,
): { foot: string; tip: string }[] {
  return months.map((m) => {
    const palette = m.albumId != null ? palettes.get(m.albumId) : null;
    const base = palette?.[0] ?? NEUTRAL;
    return { foot: rgb(base), tip: rgb(palette?.[1] ?? lift(base)) };
  });
}

/** The record label's colour: the busiest month's album, or null when no month has one with a palette. */
export function labelColor(months: readonly MonthBar[], palettes: ReadonlyMap<number, Palette | null>): string | null {
  const busiest = months.reduce<MonthBar | null>(
    (best, m) => (m.albumId != null && (!best || m.plays > best.plays) ? m : best),
    null,
  );
  const base = busiest?.albumId != null ? palettes.get(busiest.albumId)?.[0] : null;
  return base ? rgb(base) : null;
}
