// -- Component Imports --
import { LineList } from "./PreviewLines";

// -- Hook Imports --
import { useExportNote } from "./useMergePreview";

// -- Utils Imports --
import { exportLines } from "./mergeLines";

// -- Type Imports --
import type { AlbumMergeRequest } from "../../types";
import type { NoteBatcher } from "./noteBatcher";

// -- i18n Imports --
import { useT } from "../../i18n";

/**
 * What the merge changes at each remembered export destination: folders left behind, the moved tracks
 * and the keeper exporting again, a shifted outside folder. Nothing shows for a group never exported,
 * and nothing is read before the card has been seen.
 */
export function ExportNote({
  notes,
  groupKey,
  request,
  keeperTitle,
  seen,
}: {
  notes: NoteBatcher;
  groupKey: string;
  request: AlbumMergeRequest;
  keeperTitle: string;
  seen: boolean;
}) {
  const t = useT();
  const lines = useExportNote(notes, groupKey, request, seen);
  return <LineList lines={exportLines(lines, keeperTitle, t)} />;
}
