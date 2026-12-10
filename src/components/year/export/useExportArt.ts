/*
 * The pictures the year image draws: album covers decoded from their raw bytes and the Plisto mark. A
 * cover shown through the asset protocol would taint the canvas and block the save, so covers come in as
 * bytes and decode to bitmaps. Reads are held for the sheet's life, so the preview and the save share them.
 */

// -- Framework Imports --
import { useCallback, useEffect, useRef, useState } from "react";

// -- Asset Imports --
import logoPlatinum from "../../../assets/plisto-logo-final.svg";
import logoSteel from "../../../assets/plisto-logo-steel.svg";

// -- IPC Imports --
import { readAlbumCoverBytes } from "../../../lib/ipc";

// -- Type Imports --
import type { ExportLook } from "./exportChoices";
import type { PaintArt } from "./paintExport";

const FALLBACK_FONT = '"Segoe UI Variable", "Segoe UI", system-ui, sans-serif';

/** The app's UI font stack, so the image is set in the same type as the app. */
function uiFont(): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue("--font-ui").trim();
  return value || FALLBACK_FONT;
}

async function decodeCover(albumId: number): Promise<ImageBitmap | null> {
  try {
    const bytes = await readAlbumCoverBytes(albumId, "grid");
    return bytes ? await createImageBitmap(new Blob([bytes])) : null;
  } catch {
    // No cover, or one that does not decode: the tile keeps its recess.
    return null;
  }
}

function decodeLogo(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

/**
 * The art for `albumIds` in `look`, as far as it has loaded; the preview repaints as pieces arrive.
 * `loadArt` waits for every piece, for the save.
 */
export function useExportArt(
  albumIds: readonly number[],
  look: ExportLook,
): { art: PaintArt; loadArt: () => Promise<PaintArt> } {
  const covers = useRef(new Map<number, Promise<ImageBitmap | null>>());
  const logos = useRef(new Map<ExportLook, Promise<HTMLImageElement | null>>());
  const [art, setArt] = useState<PaintArt>(() => ({ covers: new Map(), logo: null, fontFamily: FALLBACK_FONT }));
  const key = albumIds.join(",");

  const loadArt = useCallback(async (): Promise<PaintArt> => {
    const ids = key === "" ? [] : key.split(",").map(Number);
    for (const id of ids) if (!covers.current.has(id)) covers.current.set(id, decodeCover(id));
    if (!logos.current.has(look)) logos.current.set(look, decodeLogo(look === "dark" ? logoPlatinum : logoSteel));
    const decoded = await Promise.all(ids.map(async (id) => [id, (await covers.current.get(id)) ?? null] as const));
    return { covers: new Map(decoded), logo: (await logos.current.get(look)) ?? null, fontFamily: uiFont() };
  }, [key, look]);

  useEffect(() => {
    let alive = true;
    void loadArt().then((loaded) => {
      if (alive) setArt(loaded);
    });
    return () => {
      alive = false;
    };
  }, [loadArt]);

  return { art, loadArt };
}
