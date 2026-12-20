/*
 * The English strings of the comfort features: the back of the sleeve, album notes, the needle drop,
 * wind-down and the cover gallery. Spread into the English dictionary as its `comfort` block.
 */

export const comfortEn = {
  sleeve: {
    turnOver: "Turn over",
    turnBack: "Turn back",
    credits: "Credits",
    history: "Your history",
    tracks: "Tracks",
    artist: "Artist",
    composer: "Composer",
    genre: "Genre",
    label: "Label",
    released: "Released",
    length: "Length",
    added: "Added",
    firstPlayed: "First played",
    played: "Played",
    hearts: "Hearts",
    stars: "Stars",
    lastPlayed: "Last played",
    playedTimes: { one: "{{n}} time", other: "{{n}} times" },
    heartsOf: "{{n}} of {{m}}",
    starsAverage: "{{n}} average",
    andMore: { one: "{list} and {{n}} more", other: "{list} and {{n}} more" },
    notPlayed: "Not played yet",
    notPlayedLine: "Press play to start its story.",
  },

  note: {
    addNote: "Add a note",
    save: "Save",
    cancel: "Cancel",
    edit: "Edit",
    staysHere: "Stays in Plisto",
    label: "Album note",
    readFailed: "Couldn't read the note.",
    tryAgain: "Try again",
    saveFailed: "Couldn't save the note.",
  },

  windDown: {
    title: "Wind down",
    line: "Finish this album, then rest.",
    turnOn: "Turn on",
    winding: "Winding down",
    restAfter: "Rest after this",
    allDone: "All done",
    playAgain: "Play again",
  },

  gallery: {
    idle: "Idle",
    title: "Cover gallery",
    helper: "Shows your covers when nothing is playing.",
    startAfter: "Start after",
    startAfterHelper: "How long Plisto sits idle first.",
    minutes: "{{n}} min",
    words: ["gallery", "screensaver", "idle", "covers", "wall"],
    afterWords: ["delay", "timeout", "minutes", "wait", "idle"],
  },
};
