/*
 * The calm scene wind-down drifts to over its last track: the first offered of a fixed Cozy order. With
 * none offered, the pick Off or the flash notice not acknowledged there is no drift, only the dim.
 */

// -- State Imports --
import { isOffered, type Catalog } from "../../../state/player/visualizerCatalog";
import type { VisualizerKind } from "../../../state/player/visualizerKind";

export const CALM_ORDER: readonly VisualizerKind[] = ["lake", "window", "snowfall", "fireflies"];

/** The calm scene for a stage whose pick is `picked`, or null when it keeps its own kind. */
export function calmKind(catalog: Catalog, picked: VisualizerKind, allowed: boolean): VisualizerKind | null {
  if (!allowed || picked === "off") return null;
  return CALM_ORDER.find((kind) => isOffered(catalog, kind)) ?? null;
}
