// -- State Imports --
import { useSetHistoryYear, useSetYearStory } from "../shell/store";
import { storyDueFor, useMarkYearOpened } from "./yearPrefs";

/**
 * Opens a year's page in History and records that the year was opened, which clears its door dot. The
 * first time a year is entered its story runs over the page.
 */
export function useOpenYear(): (year: number) => void {
  const setHistoryYear = useSetHistoryYear();
  const setYearStory = useSetYearStory();
  const markOpened = useMarkYearOpened();
  return (year) => {
    setHistoryYear(year);
    markOpened(year);
    if (storyDueFor(year)) setYearStory(year);
  };
}
