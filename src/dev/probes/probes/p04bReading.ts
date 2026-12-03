/*
 * The pure parts of P4b: how a compile time reads as a cache answer, how a run's lines become one text
 * block, and the salt the restart run keeps in localStorage.
 */

/** A frame that compiles the same source in under this many ms found it in a cache. */
export const REUSE_LIMIT_MS = 300;

/** The localStorage key of the salt the restart run keeps. */
export const STORED_SALT_KEY = "plisto-probe-p4b-salt";

/** What the cache answer of one compile time is. */
export function reuseReading(ms: number): string {
  if (!Number.isFinite(ms)) return "not a number";
  return ms < REUSE_LIMIT_MS
    ? `under ${REUSE_LIMIT_MS} ms: the compiled shader was reused`
    : `${REUSE_LIMIT_MS} ms or more: no reuse seen`;
}

/** A title and its rows as one block, rows indented under the title. */
export function formatBlock(title: string, rows: readonly string[]): string {
  return [title, ...rows.map((r) => `  ${r}`)].join("\n");
}

export interface StoredSalt {
  salt: string;
  /** Epoch ms when the salt was stored. */
  at: number;
}

export function serializeSalt(value: StoredSalt): string {
  return JSON.stringify(value);
}

/** The stored salt, or null when nothing usable is stored. */
export function parseStoredSalt(raw: string | null): StoredSalt | null {
  if (raw === null) return null;
  try {
    const value = JSON.parse(raw) as Partial<StoredSalt> | null;
    if (value && typeof value.salt === "string" && value.salt.length > 0 && typeof value.at === "number") {
      return { salt: value.salt, at: value.at };
    }
  } catch {
    // Unreadable text is no salt.
  }
  return null;
}

/** How long ago a salt was stored, as whole minutes or hours. */
export function ageLabel(at: number, now: number): string {
  const minutes = Math.max(0, Math.round((now - at) / 60_000));
  return minutes < 120 ? `${minutes} min ago` : `${Math.round(minutes / 60)} h ago`;
}
