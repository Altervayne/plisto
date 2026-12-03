/*
 * The kinds that take part in a Spin box, as saved in its layout config. A stored field is kept only when
 * it is a boolean; a kind with no field reads as on, so an absent or invalid config means every kind.
 */

// -- Type Imports --
import type { BoxConfig } from "../boxCatalog";

/** What a spin can land on. */
export type SpinKind = "album" | "single" | "playlist";

/** Every kind, in the order the toggles show them. */
export const SPIN_KINDS: readonly SpinKind[] = ["album", "single", "playlist"];

/** Which kinds take part. */
export type SpinKinds = Record<SpinKind, boolean>;

/** The kinds for which `test` holds. */
export function kindsWhere(test: (kind: SpinKind) => boolean): SpinKinds {
  return { album: test("album"), single: test("single"), playlist: test("playlist") };
}

/** The stored config's kind fields that are booleans; undefined when none is, so the box keeps no config. */
export function parseSpinConfig(raw: unknown): BoxConfig | undefined {
  if (raw == null || typeof raw !== "object") return undefined;
  const fields = raw as Record<string, unknown>;
  const kept: Record<string, boolean> = {};
  for (const kind of SPIN_KINDS) {
    if (typeof fields[kind] === "boolean") kept[kind] = fields[kind] as boolean;
  }
  return Object.keys(kept).length > 0 ? kept : undefined;
}

/** The kinds a config turns on; a kind it does not name is on. */
export function spinKinds(config: BoxConfig | undefined): SpinKinds {
  const kept = parseSpinConfig(config) ?? {};
  return kindsWhere((kind) => kept[kind] !== false);
}

/** The config after one kind is flipped. Only that kind is written, so a kind the user never touched
 *  stays unnamed and keeps reading as on. */
export function toggledConfig(config: BoxConfig | undefined, kind: SpinKind): BoxConfig {
  return { ...(parseSpinConfig(config) ?? {}), [kind]: !spinKinds(config)[kind] };
}
