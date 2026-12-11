/*
 * The French strings of the default cover library, written for French readers rather than translated
 * line by line. Same keys and slots as the English block.
 */

// -- Type Imports --
import type { coverLibraryEn } from "./coverLibraryEn";

export const coverLibraryFr: typeof coverLibraryEn = {
  styles: {
    session: { name: "Pochettes de session", blurb: "Pochettes de label jazz, gros caractères" },
    quiet: { name: "Éditions discrètes", blurb: "Calme, aéré, presque vide" },
    twelveinch: { name: "Maxi 45 tours", blurb: "Disques de club en pochettes cartonnées" },
    gatefold: { name: "Pochette ouvrante", blurb: "Science-fiction seventies à l'aérographe" },
    mixtape: { name: "Mixtape", blurb: "Cassettes écrites à la main" },
    headline: { name: "À la une", blurb: "Le titre fait l'image" },
    riso: { name: "Club Riso", blurb: "Encres vives en surimpression" },
    workshop: { name: "Atelier", blurb: "Études en aplats de gouache" },
    ink: { name: "L'encrier", blurb: "Pinceau et encre noire" },
    notebook: { name: "Fond de cahier", blurb: "Gribouillis au stylo bille" },
    horizon: { name: "Horizons", blurb: "Paysages sur pellicule" },
    afterhours: { name: "Après minuit", blurb: "Néons et nuits en ville" },
    exposure: { name: "Pose longue", blurb: "Fuites de lumière et flou" },
    tile: { name: "Carreaux et tissus", blurb: "Motifs de carrelage et de tissu" },
    surface: { name: "Matières", blurb: "Bois, métal, pierre, tissu" },
    sprites: { name: "Planche de sprites", blurb: "Pixel art" },
    standins: { name: "Formes simples", blurb: "Formes simples, couleurs douces" },
  },

  settings: {
    autoLabel: "Afficher une pochette Plisto sur les titres, albums et singles qui n'en ont pas",
    autoHelper: "Chaque élément garde la même pochette.",
    drawFrom: "Choisir parmi",
    allStyles: "Tous les styles",
    chosenStyles: "Styles choisis",
    chosenCount: "{n} styles sur {total}, {covers} pochettes",
    nowRow: "Vos éléments aujourd'hui",
    withRow: "Avec les pochettes Plisto",
    withOffRow: "Avec ce réglage activé",
    countAlbums: { one: "{{n}} album", other: "{{n}} albums" },
    countSingles: { one: "{{n}} single", other: "{{n}} singles" },
    countTracks: { one: "{{n}} titre", other: "{{n}} titres" },
    noArt: {
      one: "{list} n'a pas de pochette. Ces pochettes ne sont pas exportées.",
      other: "{list} n'ont pas de pochette. Ces pochettes ne sont pas exportées.",
    },
  },

  settingsIndex: {
    autoCovers: ["pochette", "illustration", "image", "pochette par défaut", "pochette Plisto", "sans pochette", "style"],
  },

  picker: {
    title: {
      album: "Pochette de cet album",
      single: "Pochette de ce single",
      playlist: "Pochette de cette playlist",
      track: "Pochette de ce titre",
      folder: "Pochette de ce dossier",
      tracks: "Pochette de {{n}} titres",
    },
    sub: "Vos fichiers musicaux ne sont pas modifiés.",
    rail: {
      own: "Vos images",
      libraryGap: "Pochettes Plisto",
      all: "Toutes les pochettes",
      fav: "Favoris",
      recent: "Utilisées récemment",
      stylesGap: "Styles",
      bulk: "Pochettes pour plusieurs dossiers",
    },
    search: "Rechercher parmi {n} pochettes Plisto",
    ownBlurbArt: "L'image de vos fichiers, ou toute image de votre ordinateur",
    ownBlurb: "Toute image de votre ordinateur",
    favBlurb: "Ajoutez une pochette aux favoris avec F pour la retrouver ici",
    recentBlurb: "Les dernières pochettes utilisées, les plus récentes d'abord",
    fileChoose: "Choisir un fichier...",
    fileDrop: "ou déposer une image",
    fileLabel: "Depuis vos fichiers",
    yourArt: "Votre pochette",
    yourImage: "Votre image",
    pixels: "{size} px",
    artNote: "L'image de vos fichiers.",
    inUse: "Utilisée actuellement.",
    warnTitle: "Cela recouvre votre pochette",
    compareArt: "Votre pochette",
    compareCover: "Pochette Plisto",
    warnBody: "Votre pochette est conservée, et vous pouvez y revenir à tout moment.",
    use: "Utiliser cette pochette",
    useOver: "Utiliser par-dessus ma pochette",
    cancel: "Annuler",
    clear: "Retirer la pochette",
    showArt: "Afficher ma pochette",
    kind: {
      album: "Album",
      single: "Single",
      playlist: "Playlist",
      track: "Titre",
      folder: "Dossier",
    },
    favourite: "Favori (F)",
    keys: {
      move: "déplacer",
      use: "utiliser",
      fav: "favori",
      close: "fermer",
      moveCap: "Flèches",
      useCap: "Entrée",
      favCap: "F",
      closeCap: "Échap",
    },
    drop: "Déposez pour l'essayer sur {title}",
    noResult: "Aucune pochette nommée « {q} »",
    noResultHint: "Essayez une couleur ou un style, comme « nuit » ou « encre ».",
    clearSearch: "Effacer la recherche",
  },

  licence: {
    line: "Libres d'utilisation, même pour vos propres sorties",
    details: "Détails",
    title: "À propos de ces pochettes",
    p1: "Vous pouvez les utiliser sur n'importe quelle musique, dans Plisto ou ailleurs, y compris la musique que vous publiez vous-même. Vous pouvez aussi les partager, et il n'y a rien à payer.",
    p2: "Ne les présentez simplement pas comme votre propre travail.",
  },

  slot: {
    change: "Changer la pochette",
  },

  menu: {
    setCover: "Définir la pochette...",
    setAlbumCover: "Définir la pochette de l'album...",
  },

  prov: {
    automatic: "Pochette Plisto automatique",
    keep: "La garder",
    picked: "{name}, {style}",
    change: "Changer",
    clear: "Retirer",
    overArt: "{name}, par-dessus votre pochette",
    showArt: "Afficher votre pochette",
    keepTip: {
      album: "La garder en fait la pochette de cet album.",
      single: "La garder en fait la pochette de ce single.",
      track: "La garder en fait la pochette de ce titre.",
    },
  },

  toast: {
    fromFile: "Pochette définie depuis {file}",
    picked: "Nouvelle pochette : {name}",
    cleared: "Pochette retirée",
    artBack: "Votre pochette est de retour",
    kept: {
      album: "{name} est maintenant la pochette de cet album",
      single: "{name} est maintenant la pochette de ce single",
      track: "{name} est maintenant la pochette de ce titre",
    },
  },

  export: {
    label: "Pochettes",
    autoOnly: {
      one: "{title} n'a qu'une pochette automatique : il est exporté sans pochette.",
      other: "{{n}} albums n'ont qu'une pochette automatique : ils sont exportés sans pochette.",
    },
  },
};
