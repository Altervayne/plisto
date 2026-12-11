/*
 * The English strings of the default cover library: style names and blurbs, the Settings block,
 * the cover picker, the licence summary, provenance lines, toasts and the export line. A `{name}`
 * token is a raw slot, a `{{n}}` token a locale-formatted number, and a one/other leaf drives count text.
 */

export const coverLibraryEn = {
  styles: {
    session: { name: "Session Sleeves", blurb: "Jazz label sleeves, bold type" },
    quiet: { name: "Quiet Editions", blurb: "Calm, spacious, almost empty" },
    twelveinch: { name: "Twelve-Inch", blurb: "Club records in card sleeves" },
    gatefold: { name: "Gatefold", blurb: "Airbrushed seventies sci-fi" },
    mixtape: { name: "Mixtape", blurb: "Handwritten cassettes" },
    headline: { name: "Headline", blurb: "The title is the picture" },
    riso: { name: "Riso Club", blurb: "Bright overprinted inks" },
    workshop: { name: "Workshop", blurb: "Flat poster-paint studies" },
    ink: { name: "Ink Room", blurb: "Brush and black ink" },
    notebook: { name: "Back of the Notebook", blurb: "Ballpoint doodles" },
    horizon: { name: "Horizons", blurb: "Landscapes on film" },
    afterhours: { name: "After Hours", blurb: "Neon and city nights" },
    exposure: { name: "Long Exposure", blurb: "Light leaks and blur" },
    tile: { name: "Tile & Cloth", blurb: "Tiles and fabric patterns" },
    surface: { name: "Surfaces", blurb: "Wood, metal, stone, cloth" },
    sprites: { name: "Sprite Sheet", blurb: "Pixel art" },
    standins: { name: "Simple Shapes", blurb: "Simple shapes, soft colours" },
  },

  settings: {
    autoLabel: "Show a Plisto cover on tracks, albums and singles that have none",
    autoHelper: "Each item keeps the same cover.",
    drawFrom: "Draw from",
    allStyles: "All styles",
    chosenStyles: "Chosen styles",
    chosenCount: "{n} of {total} styles, {covers} covers",
    nowRow: "Your items now",
    withRow: "With Plisto covers",
    withOffRow: "With this on",
    countAlbums: { one: "{{n}} album", other: "{{n}} albums" },
    countSingles: { one: "{{n}} single", other: "{{n}} singles" },
    countTracks: { one: "{{n}} track", other: "{{n}} tracks" },
    noArt: {
      one: "{list} has no art. These covers are not exported.",
      other: "{list} have no art. These covers are not exported.",
    },
  },

  settingsIndex: {
    autoCovers: ["cover", "artwork", "album art", "placeholder", "default cover", "plisto cover", "no cover", "style"],
  },

  picker: {
    title: {
      album: "Cover for this album",
      single: "Cover for this single",
      playlist: "Cover for this playlist",
      track: "Cover for this track",
      folder: "Cover for this folder",
      tracks: "Cover for {{n}} tracks",
    },
    sub: "Your music files are not changed.",
    rail: {
      own: "Your images",
      libraryGap: "Plisto covers",
      all: "All covers",
      fav: "Favourites",
      recent: "Recently used",
      stylesGap: "Styles",
      bulk: "Covers for many folders",
    },
    search: "Search {n} Plisto covers",
    ownBlurbArt: "The art your files carry, or any image on your computer",
    ownBlurb: "Any image on your computer",
    favBlurb: "Star a cover with F to keep it here",
    recentBlurb: "The last covers you used, newest first",
    fileChoose: "Choose a file...",
    fileDrop: "or drop an image",
    fileLabel: "From your files",
    yourArt: "Your art",
    yourImage: "Your image",
    pixels: "{size} px",
    artNote: "The art from your files.",
    inUse: "In use now.",
    warnTitle: "This covers your own art",
    compareArt: "Your art",
    compareCover: "Plisto cover",
    warnBody: "Your art is kept, and you can switch back anytime.",
    use: "Use this cover",
    useOver: "Use over my art",
    cancel: "Cancel",
    clear: "Clear cover",
    showArt: "Show my art",
    kind: {
      album: "Album",
      single: "Single",
      playlist: "Playlist",
      track: "Track",
      folder: "Folder",
    },
    favourite: "Favourite (F)",
    keys: {
      move: "move",
      use: "use",
      fav: "favourite",
      close: "close",
      moveCap: "Arrows",
      useCap: "Enter",
      favCap: "F",
      closeCap: "Esc",
    },
    drop: "Drop to try it on {title}",
    noResult: 'No cover called "{q}"',
    noResultHint: 'Try a colour or a style, like "night" or "paper".',
    clearSearch: "Clear search",
  },

  licence: {
    line: "Free to use, even on your own releases",
    details: "Details",
    title: "About these covers",
    p1: "You can use them on any music, in Plisto or elsewhere, including music you release yourself. You can share them too, and there's nothing to pay.",
    p2: "Just don't present them as your own work.",
  },

  slot: {
    change: "Change cover",
  },

  menu: {
    setCover: "Set cover...",
    setAlbumCover: "Set album cover...",
  },

  prov: {
    automatic: "Automatic Plisto cover",
    keep: "Keep it",
    picked: "{name}, {style}",
    change: "Change",
    clear: "Clear",
    overArt: "{name}, over your art",
    showArt: "Show your art",
    keepTip: {
      album: "Keep it makes this the album's own cover.",
      single: "Keep it makes this the single's own cover.",
      track: "Keep it makes this the track's own cover.",
    },
  },

  toast: {
    fromFile: "Cover set from {file}",
    picked: "Cover set to {name}",
    cleared: "Cover cleared",
    artBack: "Your art is back",
    kept: {
      album: "{name} is now this album's cover",
      single: "{name} is now this single's cover",
      track: "{name} is now this track's cover",
    },
  },

  export: {
    label: "Covers",
    autoOnly: {
      one: "{title} has only an automatic cover, so it is exported without one.",
      other: "{{n}} albums have only an automatic cover, so they are exported without one.",
    },
  },
};
