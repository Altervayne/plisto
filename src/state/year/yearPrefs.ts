/*
 * The Year in Plisto preferences: the off switch, the per-year invitation records, the years whose
 * story has run and the year image's last choices. Hooks over the preferences store, like the other pref-backed switches.
 */

// -- State Imports --
import { PREF_KEYS, usePreference, usePreferencesStore, useSetPreference } from "../preferences/store";

// -- Local Imports --
import { withDismissed, withJanuaryShown } from "./inviteMachine";
import { parseInvites, withOpened } from "./yearInvite";
import { parseSeen, tellsStory, withSeen } from "./storySeen";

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

/** Dismisses a year's invitation card; the History door then carries its dot until the year is opened. */
export const useDismissYearInvite = (): ((year: number) => void) => {
  const setPreference = useSetPreference();
  return (year) => {
    const raw = usePreferencesStore.getState().getPreference(PREF_KEYS.yearInvite);
    setPreference(PREF_KEYS.yearInvite, JSON.stringify(withDismissed(parseInvites(raw), year)));
  };
};

/** Records that a year's January card showed, once. */
export const useMarkJanuaryShown = (): ((year: number) => void) => {
  const setPreference = useSetPreference();
  return (year) => {
    const raw = usePreferencesStore.getState().getPreference(PREF_KEYS.yearInvite);
    const next = withJanuaryShown(parseInvites(raw), year);
    if (next) setPreference(PREF_KEYS.yearInvite, JSON.stringify(next));
  };
};

/** The year image's remembered choices as stored; the export sheet parses them. */
export const useYearExportPref = (): string | undefined => usePreference(PREF_KEYS.yearExport);

/** Persists the year image's choices. */
export const useSetYearExportPref = (): ((raw: string) => void) => {
  const setPreference = useSetPreference();
  return (raw) => setPreference(PREF_KEYS.yearExport, raw);
};

/** Whether entering a year tells its story first. Reads the store fresh, for use inside a handler. */
export const storyDueFor = (year: number): boolean =>
  tellsStory(parseSeen(usePreferencesStore.getState().getPreference(PREF_KEYS.yearStorySeen)), year);

/** Records that a year's story has run, once. */
export const useMarkStorySeen = (): ((year: number) => void) => {
  const setPreference = useSetPreference();
  return (year) => {
    const raw = usePreferencesStore.getState().getPreference(PREF_KEYS.yearStorySeen);
    const next = withSeen(parseSeen(raw), year);
    if (next) setPreference(PREF_KEYS.yearStorySeen, JSON.stringify(next));
  };
};
