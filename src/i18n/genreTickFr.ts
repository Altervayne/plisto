/*
 * The French strings of an album's genre tick view. Spread into the French dictionary as its
 * `genreTicks` block.
 */

// -- Type Imports --
import type { genreTickEn } from "./genreTickEn";

export const genreTickFr: typeof genreTickEn = {
  ofTracks: "{k} sur {n} pistes",
  whichTracks: "Quelles pistes ont ce genre ?",
  selectAll: "Tout sélectionner",
  clearAll: "Tout décocher",
  without: { one: "{{n}} piste sans genre", other: "{{n}} pistes sans genre" },
  showAll: "Tout afficher",
  noGenre: "Sans genre",
  changed: { one: "{{n}} piste modifiée", other: "{{n}} pistes modifiées" },
  save: "Enregistrer",
  askSave: {
    one: "Enregistrer les changements de {{n}} piste ?",
    other: "Enregistrer les changements de {{n}} pistes ?",
  },
  keepEditing: "Continuer",
  discard: "Abandonner",
  saved: "Genres enregistrés",
  stale: "L'album a changé. Vérifiez les coches, puis enregistrez à nouveau.",
  failed: "Impossible d'enregistrer les genres.",
};
