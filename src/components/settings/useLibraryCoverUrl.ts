/*
 * An object URL of one library cover drawn at a size, for a small preview. The draw runs in the cover
 * workers; the URL is revoked when the cover or the component goes. Null until drawn, and for a cover that
 * cannot be drawn.
 */

// -- Framework Imports --
import { useEffect, useState } from "react";

// -- Local Imports --
import { renderLibraryCover } from "../covers/library/coverRenderer";

/** `title` and `untitled` only matter to the covers that draw a title. */
export function useLibraryCoverUrl(
  coverId: string,
  size: number,
  seed: string,
  title: string | null,
  untitled: string,
): string | null {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    let made: string | null = null;
    setUrl(null);
    renderLibraryCover({ coverId, size, opts: { seed, title: title ?? undefined, untitled } }, "interactive")
      .then((blob) => {
        if (!live) return;
        made = URL.createObjectURL(blob);
        setUrl(made);
      })
      .catch(() => {});
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [coverId, size, seed, title, untitled]);

  return url;
}
