/*
 * The full-size render of a composed year image to PNG bytes, on a canvas of its own pixel size.
 */

// -- Local Imports --
import { paintExport } from "./paintExport";

// -- Type Imports --
import type { ExportLook } from "./exportChoices";
import type { ExportContent } from "./exportContent";
import type { Composition } from "./exportLayout";
import type { PaintArt } from "./paintExport";

/** Paints the composition at 1:1 and encodes it as PNG. Rejects when the canvas cannot encode. */
export async function renderPng(
  composition: Composition,
  content: ExportContent,
  look: ExportLook,
  art: PaintArt,
): Promise<Uint8Array> {
  const canvas = document.createElement("canvas");
  canvas.width = composition.width;
  canvas.height = composition.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no 2d context");
  paintExport(ctx, composition, content, look, art);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("png encode failed");
  return new Uint8Array(await blob.arrayBuffer());
}
