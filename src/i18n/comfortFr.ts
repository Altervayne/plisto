/*
 * The French strings of the comfort features, written for French readers rather than translated line by
 * line. Same keys and slots as the English block. Accented letters are unicode escapes, so the source stays ASCII.
 */

// -- Type Imports --
import type { comfortEn } from "./comfortEn";

export const comfortFr: typeof comfortEn = {
  sleeve: {
    turnOver: "Retourner",
    turnBack: "Refermer",
    credits: "Cr\u00e9dits",
    history: "Votre historique",
    tracks: "Titres",
    artist: "Artiste",
    composer: "Compositeur",
    genre: "Genre",
    label: "Label",
    released: "Sortie",
    length: "Dur\u00e9e",
    added: "Ajout\u00e9",
    firstPlayed: "Premi\u00e8re \u00e9coute",
    played: "\u00c9cout\u00e9",
    hearts: "Coups de c\u0153ur",
    stars: "\u00c9toiles",
    lastPlayed: "Derni\u00e8re \u00e9coute",
    playedTimes: { one: "{{n}} fois", other: "{{n}} fois" },
    heartsOf: "{{n}} sur {{m}}",
    starsAverage: "{{n}} en moyenne",
    andMore: { one: "{list} et {{n}} autre", other: "{list} et {{n}} autres" },
    notPlayed: "Pas encore \u00e9cout\u00e9",
    notPlayedLine: "Lancez-le pour commencer son histoire.",
  },

  note: {
    addNote: "Ajouter une note",
    save: "Enregistrer",
    cancel: "Annuler",
    edit: "Modifier",
    staysHere: "Reste dans Plisto",
    label: "Note de l'album",
    readFailed: "Impossible de lire la note.",
    tryAgain: "R\u00e9essayer",
    saveFailed: "Impossible d'enregistrer la note.",
  },

  windDown: {
    title: "Finir en douceur",
    line: "Finir cet album, puis se reposer.",
    turnOn: "Activer",
    winding: "En douceur",
    restAfter: "Repos apr\u00e8s celui-ci",
    allDone: "Termin\u00e9",
    playAgain: "Rejouer",
  },

  gallery: {
    idle: "Veille",
    title: "Galerie de pochettes",
    helper: "Affiche vos pochettes quand rien ne joue.",
    startAfter: "D\u00e9marrer apr\u00e8s",
    startAfterHelper: "D\u00e9lai d'inactivit\u00e9.",
    minutes: "{{n}} min",
    words: ["galerie", "veille", "pochettes", "\u00e9conomiseur", "mur"],
    afterWords: ["d\u00e9lai", "minuterie", "minutes", "attente", "veille"],
  },
};
