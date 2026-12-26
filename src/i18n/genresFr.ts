/*
 * The French strings of the Genres page in Settings. Spread into the French dictionary as its `genres`
 * block.
 */

// -- Type Imports --
import type { genresEn } from "./genresEn";

export const genresFr: typeof genresEn = {
  find: "Chercher ou ajouter un genre",
  sortBy: "Trier par",
  byTracks: "Pistes",
  byName: "Nom",
  found: { one: "{{n}} genre", other: "{{n}} genres" },
  noMatch: "Aucun genre trouvé.",
  tracks: { one: "{{n}} piste", other: "{{n}} pistes" },
  albums: { one: "{{n}} album", other: "{{n}} albums" },
  singles: { one: "{{n}} single", other: "{{n}} singles" },
  unused: "Aucune piste ne l'utilise",
  rename: "Renommer le genre",
  onAlbums: "Albums",
  onSingles: "Singles",
  noAlbum: "Hors album et single",
  close: "Noms proches",
  most: "Les plus utilisés",
  mergeInto: "Fusionner dans...",
  mergeTitle: "Fusionner {name} dans",
  target: "Trouver un genre",
  keepName: "Nom à garder",
  change: "Changer",
  confirmMerge: {
    one: "Déplacer {{n}} piste vers {name} et supprimer {old} ?",
    other: "Déplacer {{n}} pistes vers {name} et supprimer {old} ?",
  },
  remove: "Supprimer",
  confirmRemove: {
    one: "Supprimer '{name}' ? Utilisé par {{n}} piste.",
    other: "Supprimer '{name}' ? Utilisé par {{n}} pistes.",
  },
  confirmRemoveUnused: "Supprimer '{name}' ? Aucune piste ne l'utilise.",
  safe: "Un point de restauration est enregistré d'abord.",
  undoWhere: "Pour annuler : Sauvegardes.",
  doneMerge: "Fusionné dans {name}.",
  doneRemove: "1 genre supprimé.",
  doneAdd: "{name} ajouté",
  noPoint: "Rien n'a changé : aucun point de restauration n'a pu être enregistré.",
  failed: "Rien n'a changé. Réessayez.",
};
