/*
 * The selection bar's modal panels: the extractor, the bulk tag editor and the title cleaner. Each opens over
 * a snapshot of the selection, so it holds its content through the apply that clears the selection out from
 * under the bar.
 */

// -- Framework Imports --
import { useState } from "react";

// -- State Imports --
import { useTracks } from "../../state/store";

// -- Type Imports --
import type { ExtractTrack } from "../extract/ExtractPanel";

export function useSelectionPanels(selection: ReadonlySet<number>) {
  const tracks = useTracks();
  const [extractTracks, setExtractTracks] = useState<ExtractTrack[] | null>(null);
  const [bulkEditIds, setBulkEditIds] = useState<number[] | null>(null);
  const [cleanTracks, setCleanTracks] = useState<{ id: number; title: string }[] | null>(null);

  const selected = () => tracks.filter((track) => selection.has(track.id));

  // The display path is preferred over the source path for the hover.
  const openExtract = () => {
    setExtractTracks(
      selected().map((track) => ({
        id: track.id,
        filename: track.filename,
        path: track.display_path ?? track.source_path,
      })),
    );
  };

  const openBulkEdit = () => {
    setBulkEditIds([...selection]);
  };

  // The cleaner diffs the resolved title: the edit over the raw tag.
  const openCleanTitles = () => {
    setCleanTracks(
      selected().map((track) => ({ id: track.id, title: track.title_edit ?? track.raw_title ?? "" })),
    );
  };

  return {
    extractTracks,
    bulkEditIds,
    cleanTracks,
    anyOpen: extractTracks !== null || bulkEditIds !== null || cleanTracks !== null,
    openExtract,
    openBulkEdit,
    openCleanTitles,
    closeExtract: () => setExtractTracks(null),
    closeBulkEdit: () => setBulkEditIds(null),
    closeCleanTitles: () => setCleanTracks(null),
  };
}
