/*
 * What is remembered per year about the invitation to look back: whether it was dismissed, whether the
 * year was ever opened, whether the January reminder showed. Pure parse, update and the door-dot rule.
 */

/** One year's record. An absent field is false. */
export interface YearInviteState {
  dismissed?: boolean;
  opened?: boolean;
  januaryShown?: boolean;
}

/** Every year's record, keyed by the year as text. */
export type YearInvites = Record<string, YearInviteState>;

/** Reads the stored JSON. Anything malformed reads as no records, never an error. */
export function parseInvites(raw: string | undefined): YearInvites {
  if (!raw) return {};
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
    const out: YearInvites = {};
    for (const [key, entry] of Object.entries(value)) {
      if (typeof entry !== "object" || entry === null) continue;
      const record = entry as Record<string, unknown>;
      out[key] = {
        dismissed: record.dismissed === true,
        opened: record.opened === true,
        januaryShown: record.januaryShown === true,
      };
    }
    return out;
  } catch {
    return {};
  }
}

/** Whether the History door carries its dot: the invitation was dismissed and the year not yet opened. */
export function doorDot(invites: YearInvites, year: number): boolean {
  const entry = invites[String(year)];
  return entry?.dismissed === true && entry.opened !== true;
}

/** The records with `year` marked opened, or null when it already was. */
export function withOpened(invites: YearInvites, year: number): YearInvites | null {
  const key = String(year);
  if (invites[key]?.opened === true) return null;
  return { ...invites, [key]: { ...invites[key], opened: true } };
}
