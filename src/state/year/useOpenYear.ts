// -- State Imports --
import { useSetHistoryYear } from "../shell/store";
import { useMarkYearOpened } from "./yearPrefs";

/** Opens a year's page in History and records that the year was opened, which clears its door dot. */
export function useOpenYear(): (year: number) => void {
  const setHistoryYear = useSetHistoryYear();
  const markOpened = useMarkYearOpened();
  return (year) => {
    setHistoryYear(year);
    markOpened(year);
  };
}
