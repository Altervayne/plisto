/*
 * The soft tint behind the Player's cover placeholder: a coverless track's seed palette laid as a diagonal
 * gradient over the sunken tile. Keyed on the track id through the same seed as its visualizer and aurora,
 * so a track always gets the same tint. The strength is a CSS variable (--cover-tint-strength, set per
 * theme in PlayerHero.module.css); the angle lives here.
 */

// -- Local Imports --
import { seedPalette } from "./visualizers/coverSeed";

// -- Tunables --
const TINT_ANGLE_DEG = 150;
// Fallback when the variable is unset.
const TINT_STRENGTH_FALLBACK = "24%";

/** The CSS background of `trackId`'s placeholder tint. */
export function coverTint(trackId: number): string {
  const stops = seedPalette(trackId).map(
    ([r, g, b]) => `color-mix(in srgb, rgb(${r} ${g} ${b}) var(--cover-tint-strength, ${TINT_STRENGTH_FALLBACK}), transparent)`,
  );
  return `linear-gradient(${TINT_ANGLE_DEG}deg, ${stops.join(", ")})`;
}
