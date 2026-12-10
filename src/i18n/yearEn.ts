/*
 * The English strings of Year in Plisto: the History door and menu, the year page and its liner notes,
 * and the Settings switch. Spread into the English dictionary as its `year` block.
 */

export const yearEn = {
  sleeve: {
    label: "Your {year} in Plisto, one bar for each month",
    caption: "IN PLISTO",
  },

  door: {
    year: "Your {year}",
    years: "Your years",
    menuLabel: "Years in Plisto",
    running: "{year} so far",
    unopened: "Not opened yet",
  },

  page: {
    title: "Your {year} in Plisto",
    back: "History",
    backLabel: "Back to History",
    yearSwitch: "Year",
    play: "Play the year",
    loadingLabel: "Reading your year",
    errorTitle: "Couldn't read your year",
    errorLine: "Plisto couldn't count this year's plays. Try again in a moment.",
    noPlays: "No plays in {year}",
    plays: { one: "{{n}} play", other: "{{n}} plays" },
    sinceFirst: "Since {date}, your first play here",
    sinceReset: "Since {date}, when you reset your play history",
    hoursAbout: { one: "About {{n}} hour of music", other: "About {{n}} hours of music" },
    hoursExact: { one: "{{n}} hour of music", other: "{{n}} hours of music" },
    minutesAbout: { one: "About {{n}} minute of music", other: "About {{n}} minutes of music" },
    minutesExact: { one: "{{n}} minute of music", other: "{{n}} minutes of music" },
    albumsPlayed: { one: "{{n}} album played", other: "{{n}} albums played at least once" },
    albumsInLibrary: { one: "{{n}} album in your library", other: "{{n}} albums in your library" },
    fine: "Counted from the play log on this PC. Nothing left it.",
    fineSealed: "This record is still sealed. Play an album and it starts filling in.",
    sideA: "Side A",
    sideAFirst: "Side A, your first",
    midnight: "midnight",
    liner: {
      full: "The cover is your year: one bar a month, as tall as the month was busy, in the colours of the album you leaned on that month.",
      first: "Plisto started counting your plays on {date}, so the bars before it are stubs, not silence.",
      thin: "A quiet {year}. Next December's record has twelve bars to fill.",
      reset:
        "You reset your play history on {date}, so the count starts there and the months before are stubs. Hearts, stars and added albums are not play history, so they still cover the whole year.",
    },
  },

  notes: {
    firstPlay: "First play",
    topAlbum: "Most played album",
    onRepeat: "On repeat",
    longestNight: "The longest night",
    firstAdded: "First album added",
    rediscovered: "Rediscovered",
    visualizer: "Most watched visualizer",
    karaoke: "Sung along",
    lead: "{who}. {rest}",
    about: "About {text}",
    firstPlayLine: "{date} at {time}, the first thing Plisto heard you play",
    topAlbumPlays: { one: "{{n}} play", other: "{{n}} plays" },
    topAlbumEach: "{{plays}} plays, all {{tracks}} tracks at least {{min}} times each",
    topAlbumOnce: "{{plays}} plays, every one of its {{tracks}} tracks played",
    onRepeatPlays: { one: "{{n}} play", other: "{{n}} plays" },
    onRepeatDay: "{{plays}} plays, {{day}} of them on {date}",
    nightWhat: "{day}, {from} to {to}",
    nightTracks: { one: "{{n}} track", other: "{{n}} tracks" },
    nightLine: "{span}, {tracks}",
    nightMostly: "{span}, {tracks}, mostly {album}",
    addedOnly: "Filed on {date}",
    addedFirst: { one: "Filed on {date}, the first of {{n}} album new this year", other: "Filed on {date}, the first of {{n}} albums new this year" },
    addedAllWhat: "All {{n}} albums came in on {date}",
    addedAllLine: "{title} was filed first",
    backAfter: {
      one: "Back on {date} after a month untouched, then {{plays}} plays that month",
      other: "Back on {date} after {{n}} months untouched, then {{plays}} plays that month",
    },
    backBare: {
      one: "Back on {date} after a month untouched",
      other: "Back on {date} after {{n}} months untouched",
    },
    monthsShort: "{{n}} mo",
    laterMonths: {
      one: "Next year. Plisto has known your plays for {{n}} month; a comeback needs a longer memory.",
      other: "Next year. Plisto has known your plays for {{n}} months; a comeback needs a longer memory.",
    },
    laterWeeks: "Next year. Plisto has known your plays for a few weeks; a comeback needs a longer memory.",
    visualizerLine: "{family} family. {plays}, {time} in all",
    visualizerBare: "{plays}, {time} in all",
    visualizerPlays: { one: "{{n}} play with it on screen", other: "{{n}} plays with it on screen" },
    karaokeWhat: { one: "{{n}} song", other: "{{n}} songs" },
    karaokeLine: {
      one: "{{n}} play with the lyrics sweeping along, {time} in all",
      other: "{{n}} plays with the lyrics sweeping along, {time} in all",
    },
  },

  settings: {
    label: "Your year in Plisto",
    helperOn:
      "In December, a look back at your year from your play history: a short story, one page and an image you can save. Nothing leaves this PC.",
    helperOff:
      "Off: no December card, no Your year box in Home, and no Your years button in History. Your play history is kept; turn this back on to see any year again.",
  },

  settingsIndex: {
    yearInPlisto: ["year", "review", "wrapped", "recap", "look back", "december", "annual", "story"],
  },
};
