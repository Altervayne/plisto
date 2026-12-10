/*
 * The cover palettes behind the sleeve's bars: one read per distinct album, held across mounts. An album
 * with no cover, or a near-gray one, has none and its bar takes a neutral tint.
 */

// -- Framework Imports --
import { useEffect, useState } from "react";

// -- IPC Imports --
import { albumCoverPalette } from "../../lib/ipc";

// -- Type Imports --
import type { Palette } from "../../components/covers/useCoverPalette";

const held = new Map<number, Palette | null>();

/** The palette of each album asked for, as far as it has been read. */
export function useMonthPalettes(albumIds: readonly (number | null)[]): ReadonlyMap<number, Palette | null> {
  const [, bump] = useState(0);
  const key = [...new Set(albumIds.filter((id): id is number => id != null))].sort((a, b) => a - b).join(",");

  useEffect(() => {
    let alive = true;
    const missing = key === "" ? [] : key.split(",").map(Number).filter((id) => !held.has(id));
    for (const id of missing) {
      albumCoverPalette(id).then(
        (palette) => {
          held.set(id, palette);
          if (alive) bump((n) => n + 1);
        },
        () => {
          held.set(id, null);
          if (alive) bump((n) => n + 1);
        },
      );
    }
    return () => {
      alive = false;
    };
  }, [key]);

  return held;
}
