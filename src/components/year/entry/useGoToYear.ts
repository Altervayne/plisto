/*
 * The way into a year's page from outside History: the invitation card and the Home box. It lands on
 * History, then opens the year, which also records that the year was opened.
 */

// -- State Imports --
import { useOpenYear } from "../../../state/year/useOpenYear";

// -- Type Imports --
import type { NavTarget } from "../../shell/navVisibility";

export function useGoToYear(navigate: (target: NavTarget) => void): (year: number) => void {
  const openYear = useOpenYear();
  return (year) => {
    navigate("history");
    // History puts itself back on its lists as it mounts, so the year is set once it stands.
    window.setTimeout(() => openYear(year), 0);
  };
}
