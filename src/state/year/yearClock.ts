/*
 * The clock the year features read. A shipped build always reads the system clock; a dev build may
 * simulate a date by setting `window.__plistoYearNow` to an ISO string.
 */

declare global {
  interface Window {
    __plistoYearNow?: string;
  }
}

/** The current moment for every year rule. */
export function yearNow(): Date {
  if (import.meta.env.DEV && typeof window !== "undefined" && window.__plistoYearNow) {
    const simulated = new Date(window.__plistoYearNow);
    if (!Number.isNaN(simulated.getTime())) return simulated;
  }
  return new Date();
}
