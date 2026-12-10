/*
 * The Year in Plisto preferences: the off switch and the per-year invitation records. Hooks over the
 * preferences store, like the other pref-backed switches.
 */

// -- State Imports --
import { PREF_KEYS, usePreference, usePreferencesStore, useSetPreference } from "../preferences/store";

// -- Local Imports --
import { parseInvites, withOpened } from "./yearInvite";

// -- Type Imports --
import type { YearInvites } from "./yearInvite";

/** Whether the stored value leaves Year in Plisto on. On by default: only an explicit "0" turns it off. */
export const normalizeYearEnabled = (raw: string | undefined): boolean => raw !== "0";

/** Whether Year in Plisto shows anywhere. Recording the plays it reads never depends on this. */
export const useYearEnabled = (): boolean => normalizeYearEnabled(usePreference(PREF_KEYS.yearInPlisto));

/** Persists the switch. Best-effort like every other pref. */
export const useSetYearEnabled = (): ((on: boolean) => void) => {
  const setPreference = useSetPreference();
  return (on) => setPreference(PREF_KEYS.yearInPlisto, on ? "1" : "0");
};

/** Every year's invitation record. */
export const useYearInvites = (): YearInvites => {
  const raw = usePreference(PREF_KEYS.yearInvite);
  return parseInvites(raw);
};

/** Marks a year opened, once. Reads the stored value fresh so two quick opens never clobber each other. */
export const useMarkYearOpened = (): ((year: number) => void) => {
  const setPreference = useSetPreference();
  return (year) => {
    const raw = usePreferencesStore.getState().getPreference(PREF_KEYS.yearInvite);
    const next = withOpened(parseInvites(raw), year);
    if (next) setPreference(PREF_KEYS.yearInvite, JSON.stringify(next));
  };
};
