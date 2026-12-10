/*
 * The French strings of Year in Plisto. Every leaf is a stub marked "[TO COMPLETE]" until the copy pass
 * writes it. Same keys and slots as the English block.
 */

// -- Type Imports --
import type { yearEn } from "./yearEn";

export const yearFr: typeof yearEn = {
  sleeve: {
    label: "[TO COMPLETE] Your {year} in Plisto, one bar for each month",
    caption: "[TO COMPLETE] IN PLISTO",
  },

  door: {
    year: "[TO COMPLETE] Your {year}",
    years: "[TO COMPLETE] Your years",
    menuLabel: "[TO COMPLETE] Years in Plisto",
    running: "[TO COMPLETE] {year} so far",
    unopened: "[TO COMPLETE] Not opened yet",
  },

  page: {
    title: "[TO COMPLETE] Your {year} in Plisto",
    back: "[TO COMPLETE] History",
    backLabel: "[TO COMPLETE] Back to History",
    yearSwitch: "[TO COMPLETE] Year",
    play: "[TO COMPLETE] Play the year",
    loadingLabel: "[TO COMPLETE] Reading your year",
    errorTitle: "[TO COMPLETE] Couldn't read your year",
    errorLine: "[TO COMPLETE] Plisto couldn't count this year's plays. Try again in a moment.",
    noPlays: "[TO COMPLETE] No plays in {year}",
    plays: { one: "[TO COMPLETE] {{n}} play", other: "[TO COMPLETE] {{n}} plays" },
    sinceFirst: "[TO COMPLETE] Since {date}, your first play here",
    sinceReset: "[TO COMPLETE] Since {date}, when you reset your play history",
    hoursAbout: { one: "[TO COMPLETE] About {{n}} hour of music", other: "[TO COMPLETE] About {{n}} hours of music" },
    hoursExact: { one: "[TO COMPLETE] {{n}} hour of music", other: "[TO COMPLETE] {{n}} hours of music" },
    minutesAbout: { one: "[TO COMPLETE] About {{n}} minute of music", other: "[TO COMPLETE] About {{n}} minutes of music" },
    minutesExact: { one: "[TO COMPLETE] {{n}} minute of music", other: "[TO COMPLETE] {{n}} minutes of music" },
    albumsPlayed: { one: "[TO COMPLETE] {{n}} album played", other: "[TO COMPLETE] {{n}} albums played at least once" },
    albumsInLibrary: { one: "[TO COMPLETE] {{n}} album in your library", other: "[TO COMPLETE] {{n}} albums in your library" },
    fine: "[TO COMPLETE] Counted from the play log on this PC. Nothing left it.",
    fineSealed: "[TO COMPLETE] This record is still sealed. Play an album and it starts filling in.",
    sideA: "[TO COMPLETE] Side A",
    sideAFirst: "[TO COMPLETE] Side A, your first",
    midnight: "[TO COMPLETE] midnight",
    liner: {
      full: "[TO COMPLETE] The cover is your year: one bar a month, as tall as the month was busy, in the colours of the album you leaned on that month.",
      first: "[TO COMPLETE] Plisto started counting your plays on {date}, so the bars before it are stubs, not silence.",
      thin: "[TO COMPLETE] A quiet {year}. Next December's record has twelve bars to fill.",
      reset:
        "[TO COMPLETE] You reset your play history on {date}, so the count starts there and the months before are stubs. Hearts, stars and added albums are not play history, so they still cover the whole year.",
    },
  },

  notes: {
    firstPlay: "[TO COMPLETE] First play",
    topAlbum: "[TO COMPLETE] Most played album",
    onRepeat: "[TO COMPLETE] On repeat",
    longestNight: "[TO COMPLETE] The longest night",
    firstAdded: "[TO COMPLETE] First album added",
    rediscovered: "[TO COMPLETE] Rediscovered",
    visualizer: "[TO COMPLETE] Most watched visualizer",
    karaoke: "[TO COMPLETE] Sung along",
    lead: "[TO COMPLETE] {who}. {rest}",
    about: "[TO COMPLETE] About {text}",
    firstPlayLine: "[TO COMPLETE] {date} at {time}, the first thing Plisto heard you play",
    topAlbumPlays: { one: "[TO COMPLETE] {{n}} play", other: "[TO COMPLETE] {{n}} plays" },
    topAlbumEach: "[TO COMPLETE] {{plays}} plays, all {{tracks}} tracks at least {{min}} times each",
    topAlbumOnce: "[TO COMPLETE] {{plays}} plays, every one of its {{tracks}} tracks played",
    onRepeatPlays: { one: "[TO COMPLETE] {{n}} play", other: "[TO COMPLETE] {{n}} plays" },
    onRepeatDay: "[TO COMPLETE] {{plays}} plays, {{day}} of them on {date}",
    nightWhat: "[TO COMPLETE] {day}, {from} to {to}",
    nightTracks: { one: "[TO COMPLETE] {{n}} track", other: "[TO COMPLETE] {{n}} tracks" },
    nightLine: "[TO COMPLETE] {span}, {tracks}",
    nightMostly: "[TO COMPLETE] {span}, {tracks}, mostly {album}",
    addedOnly: "[TO COMPLETE] Filed on {date}",
    addedFirst: { one: "[TO COMPLETE] Filed on {date}, the first of {{n}} album new this year", other: "[TO COMPLETE] Filed on {date}, the first of {{n}} albums new this year" },
    addedAllWhat: "[TO COMPLETE] All {{n}} albums came in on {date}",
    addedAllLine: "[TO COMPLETE] {title} was filed first",
    backAfter: {
      one: "[TO COMPLETE] Back on {date} after a month untouched, then {{plays}} plays that month",
      other: "[TO COMPLETE] Back on {date} after {{n}} months untouched, then {{plays}} plays that month",
    },
    backBare: {
      one: "[TO COMPLETE] Back on {date} after a month untouched",
      other: "[TO COMPLETE] Back on {date} after {{n}} months untouched",
    },
    monthsShort: "[TO COMPLETE] {{n}} mo",
    laterMonths: {
      one: "[TO COMPLETE] Next year. Plisto has known your plays for {{n}} month; a comeback needs a longer memory.",
      other: "[TO COMPLETE] Next year. Plisto has known your plays for {{n}} months; a comeback needs a longer memory.",
    },
    laterWeeks: "[TO COMPLETE] Next year. Plisto has known your plays for a few weeks; a comeback needs a longer memory.",
    visualizerLine: "[TO COMPLETE] {family} family. {plays}, {time} in all",
    visualizerBare: "[TO COMPLETE] {plays}, {time} in all",
    visualizerPlays: { one: "[TO COMPLETE] {{n}} play with it on screen", other: "[TO COMPLETE] {{n}} plays with it on screen" },
    karaokeWhat: { one: "[TO COMPLETE] {{n}} song", other: "[TO COMPLETE] {{n}} songs" },
    karaokeLine: {
      one: "[TO COMPLETE] {{n}} play with the lyrics sweeping along, {time} in all",
      other: "[TO COMPLETE] {{n}} plays with the lyrics sweeping along, {time} in all",
    },
  },

  settings: {
    label: "[TO COMPLETE] Your year in Plisto",
    helperOn:
      "[TO COMPLETE] In December, a look back at your year from your play history: a short story, one page and an image you can save. Nothing leaves this PC.",
    helperOff:
      "[TO COMPLETE] Off: no December card, no Your year box in Home, and no Your years button in History. Your play history is kept; turn this back on to see any year again.",
  },

  settingsIndex: {
    yearInPlisto: ["année", "bilan", "rétrospective", "récap", "décembre", "histoire", "annuel"],
  },
};
