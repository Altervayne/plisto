/*
 * The closed capability set in the order a review sheet lists it: what the plugin reads, what it
 * controls, what it reaches, then what it shows. Keyed so a capability added to the union fails the
 * build until it is placed here.
 */

// -- Type Imports --
import type { PluginCapability } from "../../types";

const ORDER: Record<PluginCapability, number> = {
  "playback.read": 0,
  "library.read": 1,
  visualizer: 2,
  "visualizer.waveform": 3,
  "visualizer.words": 4,
  "audio.events": 5,
  "audio.tap": 6,
  "audio.device": 7,
  "audio.output_takeover": 8,
  "playback.control": 9,
  "playback.stream": 10,
  "ui.sidebar": 11,
  "ui.chips": 12,
  "ui.toast": 13,
  "ui.confirm": 14,
  storage: 15,
  background: 16,
  network: 17,
};

const ORDER_END = 1000;

export const ALL_CAPABILITIES = Object.keys(ORDER) as PluginCapability[];

const rank = (cap: PluginCapability): number => (isKnown(cap) ? ORDER[cap] : ORDER_END);
const isKnown = (cap: string): cap is PluginCapability => Object.prototype.hasOwnProperty.call(ORDER, cap);

/** The capabilities this Plisto has a label for. A newer manifest's extra values are left out of lists. */
export const knownCapabilities = (caps: PluginCapability[]): PluginCapability[] => caps.filter(isKnown);

/** The capabilities in sheet order, without changing the input. */
export function sortCapabilities(caps: PluginCapability[]): PluginCapability[] {
  return [...caps].sort((a, b) => rank(a) - rank(b));
}
