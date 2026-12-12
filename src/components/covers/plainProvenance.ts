// -- Type Imports --
import type { Translate } from "../../i18n";
import type { ProvenanceKind } from "./provenanceModel";

/** The line for a cover that comes from a file, which carries no action. */
export function plainProvenance(kind: ProvenanceKind, t: Translate): string {
  switch (kind) {
    case "embedded":
      return t((d) => d.cover.embedded);
    case "adjacent":
      return t((d) => d.cover.inFolderPlain);
    default:
      return t((d) => d.cover.imported);
  }
}
