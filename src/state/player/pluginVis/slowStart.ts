/*
 * How long each plugin kind takes from mount to its first `ready`, kept in local storage per kind under
 * the build that was measured, so a new build starts with no reading. A later mount that has another kind
 * on the stage holds that kind past the slow mark for up to the kind's known cost, rather than showing the
 * fallback for a compile that is known to finish soon after. Only the first `ready` of a kind and build in a
 * session is recorded: later mounts hit the shader cache, and their fast readings would pull the cost below
 * the next cold start. Storage that is unavailable or throws only leaves every mount at the plain slow mark.
 */

// -- State Imports --
import { usePluginsStore } from "../../plugins/store";
import { buildSig } from "./offscreenCrumbs";
import { SLOW_MS } from "./stageMount";

export const SLOW_START_KEY = "plisto.vis.slowStart";

/** How many readings a kind keeps; the cost is their max, so one warm, fast mount never shortens a hold. */
export const READINGS_KEPT = 3;
/** Headroom over the known cost, as one compile of the same build runs a little longer than another. */
export const HOLD_MARGIN_MS = 1000;
/** The longest the outgoing kind stands in for a compiling kind before the fallback shows. */
export const HOLD_CAP_MS = 8000;

/** One kind's readings, in milliseconds and oldest first, under the build they were taken on. */
export interface SlowStartEntry {
  sig: string;
  ms: number[];
}

/** Readings by full kind id. */
export type SlowStartReadings = Readonly<Record<string, SlowStartEntry>>;

/** The readings after a new one: a different build drops the old ones, and only the last few stay. */
export function addReading(readings: SlowStartReadings, kind: string, sig: string, ms: number): SlowStartReadings {
  const prev = readings[kind];
  const kept = prev && prev.sig === sig ? prev.ms : [];
  return { ...readings, [kind]: { sig, ms: [...kept, Math.round(ms)].slice(-READINGS_KEPT) } };
}

/** The kind's known cost under the build: the max of its readings, or null with none under that build. */
export function knownCost(readings: SlowStartReadings, kind: string, sig: string): number | null {
  const entry = readings[kind];
  if (!entry || entry.sig !== sig || entry.ms.length === 0) return null;
  return Math.max(...entry.ms);
}

/**
 * When a mount gives the stage over to the fallback. With a known cost and another kind on the stage to
 * hold, that is the cost plus the margin, capped, and never earlier than the plain slow mark.
 */
export function slowMark(cost: number | null, holdsOutgoing: boolean): number {
  if (cost == null || !holdsOutgoing) return SLOW_MS;
  return Math.max(SLOW_MS, Math.min(cost + HOLD_MARGIN_MS, HOLD_CAP_MS));
}

/** Keeps only well-formed entries from what storage held. */
export function parseReadings(raw: string | null): SlowStartReadings {
  try {
    const parsed: unknown = JSON.parse(raw ?? "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, SlowStartEntry> = {};
    for (const [kind, value] of Object.entries(parsed as Record<string, unknown>)) {
      const entry = value as Partial<SlowStartEntry> | null;
      if (!entry || typeof entry.sig !== "string" || !Array.isArray(entry.ms)) continue;
      const ms = entry.ms.filter((n): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0);
      if (ms.length > 0) out[kind] = { sig: entry.sig, ms: ms.slice(-READINGS_KEPT) };
    }
    return out;
  } catch {
    return {};
  }
}

// The storage, or null where reading it throws.
function storage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function read(store: Storage): SlowStartReadings {
  try {
    return parseReadings(store.getItem(SLOW_START_KEY));
  } catch {
    return {};
  }
}

// The signature of the plugin's installed build, or null when it is not listed.
function sigOf(pluginId: string): string | null {
  const row = usePluginsStore.getState().rows.find((r) => r.id === pluginId);
  return row ? buildSig(row) : null;
}

/** Where the readings live and how a plugin's build is named; injectable for tests. */
export interface SlowStartDeps {
  store: () => Storage | null;
  sig: (pluginId: string) => string | null;
}

const liveDeps: SlowStartDeps = { store: storage, sig: sigOf };

// The `kind|sig` pairs already recorded this session.
const noted = new Set<string>();

/** The slow mark for a mount of the kind starting now. */
export function mountSlowMark(
  pluginId: string,
  kind: string,
  holdsOutgoing: boolean,
  deps: SlowStartDeps = liveDeps,
): number {
  const store = deps.store();
  const sig = deps.sig(pluginId);
  if (!store || sig == null) return SLOW_MS;
  return slowMark(knownCost(read(store), kind, sig), holdsOutgoing);
}

/** Records how long a mount of the kind took to its first `ready`, once per kind and build a session. */
export function noteSlowStart(pluginId: string, kind: string, ms: number, deps: SlowStartDeps = liveDeps): void {
  const store = deps.store();
  const sig = deps.sig(pluginId);
  if (!store || sig == null || noted.has(`${kind}|${sig}`)) return;
  noted.add(`${kind}|${sig}`);
  try {
    store.setItem(SLOW_START_KEY, JSON.stringify(addReading(read(store), kind, sig, ms)));
  } catch {
    // A reading that cannot be written only leaves the next mount at the plain slow mark.
  }
}
