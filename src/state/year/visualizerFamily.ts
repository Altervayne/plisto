// -- State Imports --
import { pluginVisualizer } from "../player/pluginVisualizers";
import { descriptorOf, isVisualizerKind } from "../player/visualizerRegistry";

/**
 * The family a visualizer kind belongs to: a built-in's section, an installed plugin kind's family. Null
 * for Off and for a kind that is no longer installed, so a note names the kind alone.
 */
export function visualizerFamily(kind: string): string | null {
  if (isVisualizerKind(kind)) return kind === "off" ? null : descriptorOf(kind).group;
  return pluginVisualizer(kind)?.family ?? null;
}
