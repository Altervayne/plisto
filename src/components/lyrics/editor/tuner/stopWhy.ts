// -- Type Imports --
import type { Dict } from "../../../../i18n/en";
import type { StopWhy } from "../../../../state/lyrics/lineTune";

/** What each stop says, on its strip marker and in a message. */
export const STOP_WHY: Record<StopWhy, (d: Dict) => string> = {
  prevEnd: (d) => d.lyricsEditor.whyPrevEnd,
  prevStart: (d) => d.lyricsEditor.whyPrevStart,
  songStart: (d) => d.lyricsEditor.whySongStart,
  nextStart: (d) => d.lyricsEditor.whyNextStart,
  ownEnd: (d) => d.lyricsEditor.whyOwnEnd,
  ownStart: (d) => d.lyricsEditor.whyOwnStart,
  songEnd: (d) => d.lyricsEditor.whySongEnd,
  prevWordStart: (d) => d.lyricsEditor.whyPrevWordStart,
  prevWordEnd: (d) => d.lyricsEditor.whyPrevWordEnd,
  nextWord: (d) => d.lyricsEditor.whyNextWord,
  ownWordEnd: (d) => d.lyricsEditor.whyOwnWordEnd,
};
