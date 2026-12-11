/*
 * The export Covers line: the sentence for the albums an export writes whose only cover is automatic.
 * An automatic cover is never written, so those albums leave without art.
 */

// -- Type Imports --
import type { Translate } from "../../i18n";
import type { AutoOnlyExport } from "../../types";

/** The Covers sentence, or null when no album exports without art. */
export function autoCoverLine(t: Translate, autoOnly: AutoOnlyExport | null): string | null {
  if (!autoOnly || autoOnly.count === 0) return null;
  return t((d) => d.coverLibrary.export.autoOnly, {
    n: autoOnly.count,
    title: autoOnly.title ?? t((d) => d.albums.untitled),
  });
}
