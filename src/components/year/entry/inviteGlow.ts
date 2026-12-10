/*
 * The colours of the invitation card's glow: the album colours of the year's busiest months, each
 * album once, so the bloom behind the sleeve is the year's own. A year whose albums have no palette yet
 * gives none, and the card keeps its neutral ground.
 */

// -- Type Imports --
import type { Palette } from "../../covers/useCoverPalette";
import type { MonthBar } from "../../../state/year/reviewModel";

/** The most colours the glow takes. */
export const GLOW_COLORS = 3;

/** CSS colours for the glow, busiest month first, one per distinct album, up to three. */
export function glowColors(months: readonly MonthBar[], palettes: ReadonlyMap<number, Palette | null>): string[] {
  const seen = new Set<number>();
  const out: string[] = [];
  const busiestFirst = months
    .filter((m): m is MonthBar & { albumId: number } => m.albumId != null && m.plays > 0)
    .sort((a, b) => b.plays - a.plays);
  for (const month of busiestFirst) {
    if (seen.has(month.albumId)) continue;
    seen.add(month.albumId);
    const base = palettes.get(month.albumId)?.[0];
    if (!base) continue;
    out.push(`rgb(${base[0]}, ${base[1]}, ${base[2]})`);
    if (out.length === GLOW_COLORS) break;
  }
  return out;
}
